// Ten std140 vec4 slots, including padding for the three palette stops.
// Frame packets contain only visual values and an optional RGBA cover.
pub const COVER: usize = 256 * 256 * 4;
pub const FRAME: usize = 160;
pub const SHADER: &str = include_str!(concat!(env!("OUT_DIR"), "/scenes.wgsl"));
pub const VERTEX: &str = r#"
@vertex fn fullscreen(@builtin(vertex_index) i:u32) -> @builtin(position) vec4<f32> {
    let xy=vec2<f32>(f32((i<<1u)&2u),f32(i&2u));
    return vec4<f32>(xy*2.0-1.0,0.0,1.0);
}"#;

pub struct Scene<'a> {
    pub(crate) uniforms: &'a [u8],
    pub(crate) cover: Option<&'a [u8]>,
    pub(crate) size: (u32, u32),
}
impl<'a> Scene<'a> {
    pub fn parse(bytes: &'a [u8]) -> Result<Self, String> {
        if bytes.len() != FRAME && bytes.len() != FRAME + COVER {
            return Err("Invalid frame size".into());
        }
        let (uniforms, cover) = bytes.split_at(FRAME);
        let values: [f32; 40] = std::array::from_fn(|i| {
            f32::from_le_bytes(uniforms[4 * i..4 * i + 4].try_into().unwrap())
        });
        if !values.iter().all(|v| v.is_finite() && v.abs() < 1e8) {
            return Err("Invalid scene uniform".into());
        }
        let integer = |v: f32, min: f32, max: f32| v.fract() == 0. && (min..=max).contains(&v);
        if !integer(values[0], 1., 2048.)
            || !integer(values[1], 1., 2048.)
            || values[0] * values[1] > 2_097_152.
            || !integer(values[4], 0., 6.)
            || !integer(values[24], 0., 10.)
            || !integer(values[25], 0., 10.)
            || !(0.0..=1.0).contains(&values[26])
        {
            return Err("Unsupported scene parameters".into());
        }
        Ok(Self {
            uniforms,
            cover: (!cover.is_empty()).then_some(cover),
            size: (values[0] as u32, values[1] as u32),
        })
    }
}
