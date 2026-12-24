// Generate the native ScreenSaverView shader from the same WGSL as wgpu.
// Keep Metal code generation out of the shipping desktop and Android crates.
#[path = "../src/metal_layout.rs"]
mod metal_layout;
use naga::{
    back::msl,
    valid::{Capabilities, ValidationFlags, Validator},
    ShaderStage,
};

fn main() {
    let source = include_str!(concat!(env!("OUT_DIR"), "/scenes.wgsl"));
    let mut module = naga::front::wgsl::parse_str(source).unwrap();
    let [entry] = module.entry_points.as_mut_slice() else {
        panic!("Expected one fragment shader")
    };
    assert_eq!(entry.stage, ShaderStage::Fragment);
    entry.name = "tidelightFragment".into();
    let options = metal_layout::options(&entry.name);
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap();
    let (metal, result) = msl::write_string(&module, &info, &options, &Default::default()).unwrap();
    assert_eq!(
        result.entry_point_names[0].as_ref().unwrap(),
        "tidelightFragment"
    );
    for slot in ["buffer(0)", "texture(0)", "sampler(0)"] {
        assert!(metal.contains(slot), "Missing {slot}");
    }
    const VERTEX: &str = r#"
vertex metal::float4 tidelightVertex(uint id [[vertex_id]]) {
    metal::float2 xy = metal::float2((id << 1u) & 2u, id & 2u);
    return metal::float4(xy * 2.0f - 1.0f, 0.0f, 1.0f);
}"#;
    println!("{metal}\n{VERTEX}");
}
