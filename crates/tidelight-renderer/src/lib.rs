//! Offscreen renderer shared by desktop and Android. No window or surface is
//! created here. Keep the compiled pipeline alive across scene and size changes.
mod cache;
#[cfg(test)]
mod compiler;
#[cfg(test)]
mod metal_layout;
mod scene;
pub use cache::CacheStatus;
pub mod studio;
pub use scene::{Scene, COVER, FRAME};
use std::sync::mpsc;
use wgpu::*;

const FORMAT: TextureFormat = TextureFormat::Rgba8Unorm;

struct Target {
    size: Extent3d,
    texture: Texture,
    view: TextureView,
    staging: Buffer,
    pitch: u32,
}

fn texture(device: &Device, size: Extent3d, usage: TextureUsages) -> Texture {
    device.create_texture(&TextureDescriptor {
        label: Some("Tidelight RGBA"),
        size,
        mip_level_count: 1,
        sample_count: 1,
        dimension: TextureDimension::D2,
        format: FORMAT,
        usage,
        view_formats: &[],
    })
}
impl Target {
    fn new(device: &Device, width: u32, height: u32) -> Self {
        let size = Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        };
        let texture = texture(
            device,
            size,
            TextureUsages::RENDER_ATTACHMENT | TextureUsages::COPY_SRC,
        );
        let view = texture.create_view(&Default::default());
        let pitch = (width * 4).next_multiple_of(COPY_BYTES_PER_ROW_ALIGNMENT);
        let staging = device.create_buffer(&BufferDescriptor {
            label: Some("Tidelight readback"),
            size: u64::from(pitch * height),
            usage: BufferUsages::COPY_DST | BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        Self {
            size,
            texture,
            view,
            staging,
            pitch,
        }
    }
    fn read(&self, device: &Device, extra: usize) -> Result<Vec<u8>, String> {
        let slice = self.staging.slice(..);
        let (tx, rx) = mpsc::sync_channel(1);
        slice.map_async(MapMode::Read, move |result| {
            let _ = tx.send(result);
        });
        let _ = device.poll(Maintain::Wait);
        rx.recv()
            .map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())?;
        let bytes = slice.get_mapped_range();
        let stride = self.size.width as usize * 4;
        let pitch = self.pitch as usize;
        let mut rgba = Vec::with_capacity(stride * self.size.height as usize + extra);
        if stride == pitch {
            rgba.extend_from_slice(&bytes);
        } else {
            for row in bytes.chunks_exact(pitch) {
                rgba.extend_from_slice(&row[..stride]);
            }
        }
        drop(bytes);
        self.staging.unmap();
        Ok(rgba)
    }
}

// Bind groups refer to this renderer's device and uniform buffer. Keep
// the last four successful edits in memory for instant A/B comparisons.
const STUDIO_CAPACITY: usize = 4;
struct StudioProgram {
    body: String,
    pipeline: RenderPipeline,
    bindings: BindGroup,
}

pub struct Renderer {
    device: Device,
    queue: Queue,
    pipeline: RenderPipeline,
    studio: Vec<StudioProgram>,
    use_studio: bool,
    bindings: BindGroup,
    uniforms: Buffer,
    cover: Texture,
    target: Option<Target>,
    pub adapter: AdapterInfo,
    pub cache_status: CacheStatus,
}
impl Renderer {
    pub fn new() -> Result<Self, String> {
        futures_lite::future::block_on(Self::init(None))
    }
    /// Enable persistence for adapters that expose a compatible driver cache.
    ///
    /// # Safety
    /// The directory must be private to the application. Never point this at
    /// imported, shared or user-selected files. Driver blobs are trusted input.
    pub unsafe fn with_cache(root: &std::path::Path) -> Result<Self, String> {
        futures_lite::future::block_on(Self::init(Some(root)))
    }

    async fn init(root: Option<&std::path::Path>) -> Result<Self, String> {
        let backends = if cfg!(target_os = "macos") {
            Backends::METAL
        } else if cfg!(windows) {
            Backends::DX12 | Backends::VULKAN
        } else {
            Backends::VULKAN
        };
        let instance = Instance::new(&InstanceDescriptor {
            backends,
            ..Default::default()
        });
        let adapter = instance
            .request_adapter(&RequestAdapterOptions {
                power_preference: PowerPreference::LowPower,
                ..Default::default()
            })
            .await
            .ok_or("No compatible GPU adapter")?;
        let info = adapter.get_info();
        let root = root.filter(|_| {
            adapter.features().contains(Features::PIPELINE_CACHE)
                && util::pipeline_cache_key(&info).is_some()
        });
        let (device, queue) = adapter
            .request_device(
                &DeviceDescriptor {
                    label: Some("Tidelight"),
                    required_features: if root.is_some() {
                        Features::PIPELINE_CACHE
                    } else {
                        Features::empty()
                    },
                    required_limits: Limits::downlevel_defaults(),
                    memory_hints: MemoryHints::MemoryUsage,
                },
                None,
            )
            .await
            .map_err(|e| e.to_string())?;
        let cache = match root {
            Some(path) => cache::DriverCache::open(&device, &info, path).await,
            None => None,
        };
        let pipeline =
            Self::pipeline(&device, scene::SHADER, cache.as_ref().map(|c| &c.pipeline)).await?;
        let cache_status = cache.map_or(CacheStatus::Memory, cache::DriverCache::finish);
        let cover = texture(
            &device,
            Extent3d {
                width: 256,
                height: 256,
                depth_or_array_layers: 1,
            },
            TextureUsages::TEXTURE_BINDING | TextureUsages::COPY_DST,
        );
        let sampler = device.create_sampler(&SamplerDescriptor {
            mag_filter: FilterMode::Linear,
            min_filter: FilterMode::Linear,
            ..Default::default()
        });
        let uniforms = device.create_buffer(&BufferDescriptor {
            label: Some("Tidelight frame"),
            size: FRAME as u64,
            usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bindings = device.create_bind_group(&BindGroupDescriptor {
            label: Some("Tidelight bindings"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[
                BindGroupEntry {
                    binding: 0,
                    resource: uniforms.as_entire_binding(),
                },
                BindGroupEntry {
                    binding: 1,
                    resource: BindingResource::TextureView(&cover.create_view(&Default::default())),
                },
                BindGroupEntry {
                    binding: 2,
                    resource: BindingResource::Sampler(&sampler),
                },
            ],
        });
        Ok(Self {
            device,
            queue,
            pipeline,
            studio: Vec::with_capacity(STUDIO_CAPACITY),
            use_studio: false,
            bindings,
            uniforms,
            cover,
            target: None,
            adapter: info,
            cache_status,
        })
    }

    async fn pipeline(
        device: &Device,
        source: &str,
        cache: Option<&PipelineCache>,
    ) -> Result<RenderPipeline, String> {
        device.push_error_scope(ErrorFilter::Validation);
        let vertex = device.create_shader_module(ShaderModuleDescriptor {
            label: Some("Fullscreen triangle"),
            source: ShaderSource::Wgsl(scene::VERTEX.into()),
        });
        let fragment = device.create_shader_module(ShaderModuleDescriptor {
            label: Some("Tidelight scenes"),
            source: ShaderSource::Wgsl(source.into()),
        });
        let pipeline = device.create_render_pipeline(&RenderPipelineDescriptor {
            label: Some("Tidelight scenes"),
            layout: None,
            vertex: VertexState {
                module: &vertex,
                entry_point: Some("fullscreen"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(FragmentState {
                module: &fragment,
                entry_point: Some("main"),
                compilation_options: Default::default(),
                targets: &[Some(FORMAT.into())],
            }),
            primitive: Default::default(),
            multisample: Default::default(),
            depth_stencil: None,
            multiview: None,
            cache,
        });
        if let Some(err) = device.pop_error_scope().await {
            return Err(err.to_string());
        }
        Ok(pipeline)
    }

    /// Returns true when an existing GPU pipeline was reused.
    pub fn shader(&mut self, body: Option<&str>) -> Result<bool, String> {
        let Some(body) = body else {
            self.use_studio = false;
            return Ok(false);
        };
        if let Some(index) = self.studio.iter().position(|program| program.body == body) {
            let hit = self.studio.remove(index);
            self.studio.push(hit);
            self.use_studio = true;
            return Ok(true);
        }
        let source = studio::compile_body(body)?;
        let pipeline = futures_lite::future::block_on(Self::pipeline(&self.device, &source, None))?;
        self.device.push_error_scope(ErrorFilter::Validation);
        let bindings = self.device.create_bind_group(&BindGroupDescriptor {
            label: Some("Shader Studio"),
            layout: &pipeline.get_bind_group_layout(0),
            entries: &[BindGroupEntry {
                binding: 0,
                resource: self.uniforms.as_entire_binding(),
            }],
        });
        if let Some(error) = futures_lite::future::block_on(self.device.pop_error_scope()) {
            return Err(error.to_string());
        }
        if self.studio.len() == STUDIO_CAPACITY {
            self.studio.remove(0);
        }
        self.studio.push(StudioProgram {
            body: body.to_owned(),
            pipeline,
            bindings,
        });
        self.use_studio = true;
        Ok(false)
    }

    pub fn render(&mut self, scene: Scene<'_>) -> Result<Vec<u8>, String> {
        self.render_with_tailroom(scene, 0)
    }

    /// Reserve space for a caller's binary trailer without copying the RGBA frame.
    pub fn render_with_tailroom(&mut self, scene: Scene<'_>, extra: u8) -> Result<Vec<u8>, String> {
        let (width, height) = scene.size;
        if self
            .target
            .as_ref()
            .is_none_or(|t| t.size.width != width || t.size.height != height)
        {
            self.target = Some(Target::new(&self.device, width, height));
        }
        let target = self.target.as_ref().unwrap();
        if let Some(pixels) = scene.cover {
            self.queue.write_texture(
                self.cover.as_image_copy(),
                pixels,
                TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(1024),
                    rows_per_image: None,
                },
                self.cover.size(),
            );
        }
        self.queue.write_buffer(&self.uniforms, 0, scene.uniforms);
        let mut encoder = self.device.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_render_pass(&RenderPassDescriptor {
                label: Some("Tidelight"),
                color_attachments: &[Some(RenderPassColorAttachment {
                    view: &target.view,
                    resolve_target: None,
                    ops: Operations {
                        load: LoadOp::Clear(Color::BLACK),
                        store: StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            let (pipeline, bindings) =
                if let Some(program) = self.studio.last().filter(|_| self.use_studio) {
                    (&program.pipeline, &program.bindings)
                } else {
                    (&self.pipeline, &self.bindings)
                };
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, bindings, &[]);
            pass.draw(0..3, 0..1);
        }
        encoder.copy_texture_to_buffer(
            target.texture.as_image_copy(),
            TexelCopyBufferInfo {
                buffer: &target.staging,
                layout: TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(target.pitch),
                    rows_per_image: None,
                },
            },
            target.size,
        );
        self.queue.submit([encoder.finish()]);
        target.read(&self.device, usize::from(extra))
    }
}
