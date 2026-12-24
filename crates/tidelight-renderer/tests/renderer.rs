use tidelight_renderer::{Renderer, Scene, COVER, FRAME};

fn packet(id: usize) -> [f32; 40] {
    let mut p = [0.; 40];
    p[..4].copy_from_slice(&[97., 65., 0.8, 0.]);
    p[22] = 97. / 65.;
    p[23] = 1.;
    p[24] = id as f32;
    p[25] = id as f32;
    p
}
#[test]
fn bounded_frame_input() {
    let mut p = packet(0);
    assert!(Scene::parse(bytemuck::cast_slice(&p)).is_ok());
    for (i, v) in [
        (0, 0.),
        (1, 3000.),
        (1, 44.25),
        (2, f32::NAN),
        (25, 11.),
        (26, -1.),
    ] {
        p = packet(0);
        p[i] = v;
        assert!(Scene::parse(bytemuck::cast_slice(&p)).is_err());
    }
    assert!(Scene::parse(&[0; FRAME + 1]).is_err());
    assert!(Scene::parse(&[]).is_err());
}

#[test]
#[ignore = "requires a headless Vulkan, Metal or DX12 device"]
fn render_all_scenes_with_padded_rows() {
    let mut gpu = Renderer::new().unwrap();
    eprintln!("Adapter {:?}", gpu.adapter);
    let mut images = Vec::new();
    for id in 0..=10 {
        let p = packet(id);
        let mut draw = |p: &[f32]| {
            gpu.render(Scene::parse(bytemuck::cast_slice(p)).unwrap())
                .unwrap()
        };
        let pixels = draw(&p);
        assert_eq!(pixels.len(), 97 * 65 * 4);
        assert!(pixels.as_chunks::<4>().0.iter().all(|v| v[3] == 255));
        assert!(
            pixels.as_chunks::<4>().0.iter().any(|v| v != &pixels[..4]),
            "blank scene {id}"
        );
        assert!(!images.contains(&pixels), "duplicate scene {id}");
        for (index, name) in [
            (8, "sub-bass distortion"),
            (9, "bass pulse"),
            (10, "midrange flow"),
            (12, "vocal shape"),
            (13, "percussion wave"),
            (16, "treble sparks"),
            (18, "kick"),
            (3, "silence"),
        ] {
            let mut isolated = p;
            isolated[index] = 1.;
            if index == 13 {
                isolated[14] = 0.42;
            }
            assert!(
                pixels != draw(&isolated),
                "no {name} response in scene {id}"
            );
        }
        if id == 5 {
            // With fixed travel these three signals affect only light in Ocean.
            // Check every channel, including the solar disc and the horizon.
            let mut driven = p;
            driven[8] = 0.8;
            driven[12] = 0.75;
            driven[18] = 0.9;
            let fixed = draw(&driven);
            let gain = 1. + 0.12 * driven[8] + 0.08 * driven[12] + 0.14 * driven[18];
            let deviations = |frame: &[u8]| {
                pixels
                    .iter()
                    .zip(frame)
                    .filter(|(a, b)| {
                        ((f32::from(**a) * gain).min(255.) - f32::from(**b)).abs() > 1.5
                    })
                    .count()
            };
            assert_eq!(deviations(&fixed), 0);
            driven[19] = 1.;
            assert!(deviations(&draw(&driven)) > 100);
        }
        images.push(pixels);
    }
    let mut p = packet(10);
    p[7] = 1.;
    let mut input = bytemuck::cast_slice::<_, u8>(&p).to_vec();
    input.extend([255, 0, 0, 255].into_iter().cycle().take(COVER));
    let vinyl = gpu.render(Scene::parse(&input).unwrap()).unwrap();
    let label = (32 * 97 + 52) * 4;
    assert_eq!(&vinyl[label..label + 4], &[255, 0, 0, 255]);
    assert_eq!(
        vinyl,
        gpu.render(Scene::parse(&input[..FRAME]).unwrap()).unwrap()
    );
    p[0] = 128.;
    p[24] = 1.;
    p[26] = 0.5;
    assert_eq!(
        gpu.render(Scene::parse(bytemuck::cast_slice(&p)).unwrap())
            .unwrap()
            .len(),
        128 * 65 * 4
    );
}

#[test]
fn studio_checks_function_body_before_submission() {
    use tidelight_renderer::studio::compile_body;
    assert!(compile_body("return tint * (energy + beat);").is_ok());
    for code in [
        "",
        "return 1.0;",
        "return missing;",
        "loop {}",
        "discard;",
        "var x: array<f32, 20000000>; return tint;",
        "} @fragment fn other() {",
    ] {
        assert!(compile_body(code).is_err(), "{code}");
    }
    assert!(compile_body(&" ".repeat(8193)).is_err());
}

#[test]
#[ignore = "requires a headless Vulkan, Metal or DX12 device"]
fn studio_swaps_only_valid_shaders() {
    let mut gpu = Renderer::new().unwrap();
    let mut input = packet(2);
    input[33] = 0.7;
    fn render(gpu: &mut Renderer, input: &[f32; 40]) -> Vec<u8> {
        gpu.render(Scene::parse(bytemuck::cast_slice(input)).unwrap())
            .unwrap()
    }
    let original = render(&mut gpu, &input);
    let templates = include_str!("../../../web/shader-studio.js")
        .split("};")
        .next()
        .unwrap();
    let examples = templates.split('`').skip(1).step_by(2).collect::<Vec<_>>();
    assert_eq!(examples.len(), 3);
    for &example in &examples {
        assert!(!gpu.shader(Some(example)).unwrap());
        let pixels = render(&mut gpu, &input);
        assert!(pixels.as_chunks::<4>().0.iter().any(|p| p != &pixels[..4]));
    }
    gpu.shader(Some("return vec3f(beat, bands.y, energy);"))
        .unwrap();
    assert!(render(&mut gpu, &input)
        .as_chunks::<4>()
        .0
        .iter()
        .all(|c| *c == [0, 0, 0, 255]));
    input[18] = 1.;
    input[9] = 0.5;
    let painted = render(&mut gpu, &input);
    assert!(painted
        .as_chunks::<4>()
        .0
        .iter()
        .all(|c| *c == [255, 128, 0, 255]));
    assert!(gpu.shader(Some("return vec3f(not_defined);")).is_err());
    assert_eq!(painted, render(&mut gpu, &input));
    gpu.shader(None).unwrap();
    input[18] = 0.;
    input[9] = 0.;
    assert_eq!(original, render(&mut gpu, &input));
    assert!(gpu.shader(Some(examples[0])).unwrap());
    let saved = render(&mut gpu, &input);
    assert!(!gpu.shader(Some("return vec3f(0.5);")).unwrap());
    assert!(gpu.shader(Some(examples[0])).unwrap());
    assert_eq!(saved, render(&mut gpu, &input));
    // Second example is now the oldest and was evicted by the fifth edit.
    assert!(!gpu.shader(Some(examples[1])).unwrap());
}

#[test]
#[ignore = "requires Vulkan pipeline cache support"]
fn persistent_cache_survives_restart_and_rejects_damage() {
    use std::fs;
    use tidelight_renderer::CacheStatus;
    let root = tempfile::tempdir().unwrap();
    let path = root.path().join("gpu/scenes.bin");
    let frame = packet(4);
    let draw = || {
        // SAFETY: this test exclusively controls the temporary cache directory.
        let mut renderer = unsafe { Renderer::with_cache(root.path()) }.unwrap();
        let image = renderer
            .render(Scene::parse(bytemuck::cast_slice(&frame)).unwrap())
            .unwrap();
        (renderer.cache_status, image)
    };
    let (status, image) = draw();
    assert_eq!(status, CacheStatus::Saved);
    let bytes = fs::read(&path).unwrap();
    eprintln!("Vulkan scene cache: {} bytes", bytes.len());
    assert_eq!(draw(), (CacheStatus::Loaded, image.clone()));
    for index in [0, bytes.len() - 1] {
        let mut corrupt = bytes.clone();
        corrupt[index] ^= 1;
        fs::write(&path, corrupt).unwrap();
        let (status, pixels) = draw();
        assert_eq!(status, CacheStatus::Saved);
        assert_eq!(pixels, image);
    }
    let (status, pixels) = draw();
    assert_eq!(status, CacheStatus::Loaded);
    assert_eq!(pixels, image);
}

#[test]
#[ignore = "requires an offscreen graphics adapter"]
fn portrait_and_panorama() {
    let mut gpu = Renderer::new().unwrap();
    let mut atlas = Vec::new();
    let mut worst = 0.;
    for id in 0..=11 {
        let mut draw = |w: usize, h: usize, x: f32, y: f32| {
            let mut p = packet(id.min(10));
            if id == 11 {
                p[24..27].copy_from_slice(&[3., 6., 0.5]);
            }
            p[0] = w as f32;
            p[1] = h as f32;
            p[2] = 2.75;
            p[8..19].copy_from_slice(&[
                0.2, 0.36, 0.19, 0.1, 0.24, 0.16, 0.32, 0.1, 0.19, 0.23, 0.18,
            ]);
            p[20..24].copy_from_slice(&[x, y, w as f32 / 200., h as f32 / 200.]);
            p[27] = 0.63;
            gpu.render(Scene::parse(bytemuck::cast_slice(&p)).unwrap())
                .unwrap()
        };
        for (w, h) in [(400, 200), (200, 400)] {
            let reference = draw(w, h, 0., 0.);
            atlas.extend_from_slice(&reference);
            // Two 200px monitors with 1.03x overscan, clipped by the viewport.
            for sign in [-1., 1.] {
                let horizontal = w > h;
                let tile = if horizontal {
                    draw(206, 206, sign, 0.)
                } else {
                    draw(206, 206, 0., -sign)
                };
                let offset = if sign > 0. { 200 } else { 0 };
                let mut error = 0u64;
                let mut seam = 0u64;
                for y in 0..200 {
                    let src = ((y + 3) * 206 + 3) * 4;
                    let dst = if horizontal {
                        (y * w + offset) * 4
                    } else {
                        ((y + offset) * w) * 4
                    };
                    for x in 0..200 {
                        let a = src + x * 4;
                        let b = dst + x * 4;
                        let delta: u64 = (0..3)
                            .map(|c| u64::from(tile[a + c].abs_diff(reference[b + c])))
                            .sum();
                        error += delta;
                        let axis = if horizontal { x } else { y };
                        if (sign < 0. && axis >= 196) || (sign > 0. && axis < 4) {
                            seam += delta;
                        }
                    }
                }
                assert!(
                    error < 200 * 200 * 3,
                    "scene {id}, {w}x{h}, tile {sign}: {error}"
                );
                let mean = seam as f64 / (200. * 4. * 3.);
                assert!(mean < 1., "scene {id}, {w}x{h}, tile {sign}, seam: {mean}");
                worst = f64::max(worst, mean);
            }
        }
    }
    eprintln!("Largest mean absolute RGB error at a seam: {worst:.4}/255");
    if let Some(file) = std::env::var_os("TIDELIGHT_SCENE_ATLAS") {
        std::fs::write(file, atlas).unwrap();
    }
}
