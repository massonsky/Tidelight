// Only a straight-line function body is editable. Tidelight owns the entry
// point and resource layout. Invalid edits never replace a working pipeline.
const HEADER: &str = "fn shade(p: vec2f, time: f32, bands: vec4f, beat: f32, energy: f32, hue: f32, tint: vec3f) -> vec3f {";
const FOOTER: &str = r#"}
@group(0) @binding(0) var<uniform> frame: array<vec4f, 10>;
@fragment fn main(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    let uv = pos.xy / frame[0].xy;
    let p = (uv * 2.0 - 1.0) * frame[5].zw * vec2f(1.0, -1.0);
    let rgb = shade(p, frame[0].z, frame[2], frame[4].z, frame[4].y, frame[1].y, frame[8].xyz);
    return vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)) * (1.0 - 0.32 * frame[0].w), 1.0);
}"#;

pub fn compile_body(body: &str) -> Result<String, String> {
    if body.len() > 8192 || body.trim().is_empty() {
        return Err("Введите код WGSL до 8192 байт".into());
    }
    if body.contains(['{', '}', '@'])
        || body
            .split(|c: char| !c.is_alphanumeric() && c != '_')
            .any(|word| word == "array")
    {
        return Err("Допустимы выражения без блоков, атрибутов и массивов".into());
    }
    let source = format!("{HEADER}\n{body}\n{FOOTER}");
    let module = naga::front::wgsl::parse_str(&source).map_err(|e| e.emit_to_string(&source))?;
    let (_, func) = module.functions.iter().next().ok_or("Нет функции shade")?;
    if func.body.iter().any(|s| matches!(s, naga::Statement::Kill)) {
        return Err("Верните цвет vec3f вместо discard".into());
    }
    if func.expressions.len() > 512 || func.body.len() > 128 {
        return Err("Слишком сложный шейдер".into());
    }
    naga::valid::Validator::new(
        naga::valid::ValidationFlags::all(),
        naga::valid::Capabilities::empty(),
    )
    .validate(&module)
    .map_err(|e| e.emit_to_string(&source))?;
    Ok(source)
}
