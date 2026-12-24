use base64::prelude::*;
use serde_json::{json, Value};
use std::sync::{Arc, Mutex, Weak};
use std::time::Instant;
use tauri::{ipc::Response, Manager, State, WebviewWindow};
use tidelight_renderer::{Renderer, Scene, COVER};

type Slot = Arc<Mutex<Option<Renderer>>>;

// A driver call can keep a slot locked after the WebView has fallen back.
// Never wait on that lock to disconnect the device. Outstanding workers
// retain their original slot, so their late results cannot change its successor.
#[derive(Default)]
struct Devices {
    active: Option<Slot>,
    retired: Vec<Weak<Mutex<Option<Renderer>>>>,
}

#[derive(Default)]
pub struct RenderState(Mutex<Devices>);

impl RenderState {
    fn start(&self) -> Result<Slot, String> {
        let mut devices = self.0.lock().unwrap();
        if let Some(slot) = &devices.active {
            return Ok(slot.clone());
        }
        devices.retired.retain(|slot| slot.strong_count() != 0);
        // Allow one retry after a stall, but do not keep creating blocked
        // workers and devices if the driver cannot make progress.
        if devices.retired.len() >= 2 {
            return Err("Предыдущие задачи GPU ещё не завершены".into());
        }
        let slot = Slot::default();
        devices.active = Some(slot.clone());
        Ok(slot)
    }

    fn current(&self) -> Result<Slot, String> {
        self.0
            .lock()
            .unwrap()
            .active
            .clone()
            .ok_or_else(|| "Выберите wgpu".into())
    }

    fn retire(&self) -> Option<Slot> {
        let mut devices = self.0.lock().unwrap();
        let slot = devices.active.take()?;
        devices.retired.push(Arc::downgrade(&slot));
        Some(slot)
    }
}

fn main_view(window: &WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        Err("Недоступно в этом окне".into())
    } else {
        Ok(())
    }
}

#[tauri::command]
pub async fn renderer_start(
    window: WebviewWindow,
    state: State<'_, RenderState>,
) -> Result<Value, String> {
    main_view(&window)?;
    let slot = state.start()?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut current = slot.lock().map_err(|_| "GPU unavailable")?;
        let cached = current.is_some();
        if !cached {
            let renderer = match window.path().app_cache_dir() {
                // SAFETY: Tauri derives this directory from the current app ID
                // and OS user. Neither the WebView nor presets supply a path.
                Ok(root) => unsafe { Renderer::with_cache(&root) }.or_else(|_| Renderer::new()),
                Err(_) => Renderer::new(),
            };
            *current = Some(renderer?);
        }
        let renderer = current.as_mut().unwrap();
        renderer.shader(None)?;
        let adapter = &renderer.adapter;
        Ok(
            json!({"name":adapter.name,"api":format!("{:?}",adapter.backend),"cached":cached,
            "pipelineCache":format!("{:?}",renderer.cache_status),
            "device":format!("{:?}",adapter.device_type)}),
        )
    })
    .await
    .map_err(|_| "Не удалось запустить wgpu")?
}

#[tauri::command]
pub async fn renderer_frame(
    window: WebviewWindow,
    state: State<'_, RenderState>,
    uniforms: Vec<f32>,
    cover: Option<String>,
    profile: Option<bool>,
) -> Result<Response, String> {
    let started = profile.unwrap_or(false).then(Instant::now);
    main_view(&window)?;
    if uniforms.len() != 40
        || cover
            .as_ref()
            .is_some_and(|s| s.len() != COVER.div_ceil(3) * 4)
    {
        return Err("Invalid frame packet".into());
    }
    let slot = state.current()?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut packet = uniforms
            .into_iter()
            .flat_map(f32::to_le_bytes)
            .collect::<Vec<_>>();
        if let Some(image) = cover {
            BASE64_STANDARD
                .decode_vec(image, &mut packet)
                .map_err(|e| e.to_string())?;
        }
        let scene = Scene::parse(&packet)?;
        let mut current = slot.lock().map_err(|_| "GPU unavailable")?;
        let renderer = current.as_mut().ok_or("GPU unavailable")?;
        frame_bytes(renderer, scene, started).map(Response::new)
    })
    .await
    .map_err(|_| "Сбой отрисовки wgpu")?
}

// The optional 12-byte trailer shares the pixel allocation. Durations are
// monotonic deltas, so the WebView needs no access to the host clock.
fn frame_bytes(
    renderer: &mut Renderer,
    scene: Scene<'_>,
    started: Option<Instant>,
) -> Result<Vec<u8>, String> {
    let Some(started) = started else {
        return renderer.render(scene);
    };
    let rendering = Instant::now();
    let mut bytes = renderer.render_with_tailroom(scene, 12)?;
    let elapsed = rendering.elapsed();
    bytes.extend_from_slice(b"TLF1");
    for duration in [rendering.duration_since(started), elapsed] {
        let us = duration.as_micros().min(u32::MAX as u128) as u32;
        bytes.extend_from_slice(&us.to_le_bytes());
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn renderer_stop(
    window: WebviewWindow,
    state: State<'_, RenderState>,
) -> Result<(), String> {
    main_view(&window)?;
    if let Some(slot) = state.retire() {
        // Dropping an idle GPU can also block. Keep it off the IPC thread.
        drop(tauri::async_runtime::spawn_blocking(move || drop(slot)));
    }
    Ok(())
}

#[tauri::command]
pub async fn renderer_shader(
    window: WebviewWindow,
    state: State<'_, RenderState>,
    body: Option<String>,
) -> Result<bool, String> {
    main_view(&window)?;
    let slot = state.current()?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = slot.lock().map_err(|_| "GPU unavailable")?;
        guard
            .as_mut()
            .ok_or("Выберите wgpu")?
            .shader(body.as_deref())
    })
    .await
    .map_err(|_| "Ошибка компилятора WGSL")?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retirement_does_not_wait_on_the_driver_or_reuse_a_busy_device() {
        let state = RenderState::default();
        let first = state.start().unwrap();
        assert!(Arc::ptr_eq(&state.current().unwrap(), &first));
        let lock = first.lock().unwrap();
        drop(state.retire());
        assert!(state.current().is_err());
        let second = state.start().unwrap();
        assert!(!Arc::ptr_eq(&first, &second));
        assert!(second.try_lock().is_ok());
        assert!(Arc::ptr_eq(&state.start().unwrap(), &second));
        drop(state.retire());
        assert!(state.retire().is_none());
        assert!(state.start().is_err());
        drop(lock);
        drop(first);
        let next = state.start().unwrap();
        assert!(!Arc::ptr_eq(&second, &next));
        drop(second);
        assert!(Arc::ptr_eq(&state.current().unwrap(), &next));
    }

    #[test]
    #[ignore = "requires a headless Vulkan, DX12 or Metal adapter"]
    fn timed_frames_preserve_pixels() {
        let mut renderer = Renderer::new().unwrap();
        for width in [575, 576] {
            let mut frame = [0f32; 40];
            frame[..3].copy_from_slice(&[width as f32, 324., 4.]);
            frame[22] = width as f32 / 324.;
            frame[23] = 1.;
            frame[24..26].fill(5.);
            let bytes: Vec<_> = frame.into_iter().flat_map(f32::to_le_bytes).collect();
            let scene = || Scene::parse(&bytes).unwrap();
            let raw = frame_bytes(&mut renderer, scene(), None).unwrap();
            let timed = frame_bytes(&mut renderer, scene(), Some(Instant::now())).unwrap();
            assert_eq!(raw.len(), width * 324 * 4);
            assert_eq!(timed.len(), raw.len() + 12);
            assert_eq!(&timed[..raw.len()], raw);
            assert_eq!(&timed[raw.len()..raw.len() + 4], b"TLF1");
            assert!(u32::from_le_bytes(timed[timed.len() - 4..].try_into().unwrap()) > 0);
            if let Some(dir) = std::env::var_os("TIDELIGHT_FRAME_FIXTURES") {
                std::fs::write(
                    std::path::Path::new(&dir).join(format!("{width}.bin")),
                    timed,
                )
                .unwrap();
            }
        }
    }

    #[test]
    #[ignore = "requires a headless Vulkan, DX12 or Metal adapter"]
    fn late_shader_cannot_overwrite_a_replacement_device() {
        fn draw(renderer: &mut Renderer) -> Vec<u8> {
            let mut frame = [0f32; 40];
            frame[..2].copy_from_slice(&[33., 17.]);
            frame[22] = 33. / 17.;
            frame[23] = 1.;
            let bytes: Vec<_> = frame.into_iter().flat_map(f32::to_le_bytes).collect();
            renderer.render(Scene::parse(&bytes).unwrap()).unwrap()
        }
        let state = RenderState::default();
        let old = state.start().unwrap();
        let mut delayed = old.lock().unwrap();
        let old_gpu = delayed.insert(Renderer::new().unwrap());
        eprintln!("Old device: {:?}", old_gpu.adapter);
        let red = "return vec3f(1., 0., 0.);";
        let blue = "return vec3f(0., 0., 1.);";
        old_gpu.shader(Some(red)).unwrap();
        let expected = draw(old_gpu);
        assert_eq!(expected, [255, 0, 0, 255].repeat(33 * 17));
        drop(state.retire());
        let next = state.start().unwrap();
        let mut current = next.lock().unwrap();
        let new_gpu = current.insert(Renderer::new().unwrap());
        eprintln!("New device: {:?}", new_gpu.adapter);
        new_gpu.shader(Some(red)).unwrap();
        assert_eq!(expected, draw(new_gpu));
        old_gpu.shader(Some(blue)).unwrap();
        let late = draw(old_gpu);
        assert_eq!(late, [0, 0, 255, 255].repeat(33 * 17));
        drop(delayed);
        drop(old);
        assert_eq!(expected, draw(new_gpu));
        assert!(Arc::ptr_eq(&state.current().unwrap(), &next));
    }
}
