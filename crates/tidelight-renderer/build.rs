// Reuse the same scene functions in the WebGL fallback and native pipeline.
// Only bindings, fragment origin, and the texture sampling API differ.
use naga::{
    back::wgsl,
    front::glsl,
    valid::{Capabilities, ValidationFlags, Validator},
};
use std::{env, fs, path::PathBuf};

fn template(file: &str, marker: &str) -> String {
    let path = format!("../../web/{file}.js");
    println!("cargo:rerun-if-changed={path}");
    fs::read_to_string(path)
        .unwrap()
        .split_once(marker)
        .unwrap()
        .1
        .split_once('`')
        .unwrap()
        .0
        .to_owned()
}

fn main() {
    let scene = template("scene-shaders", "const sceneShaders=`");
    let web = template("shader", "const fragment = `").replace("${sceneShaders}", &scene);
    let mut source = String::from("#version 450\n");
    if env::var("CARGO_CFG_TARGET_OS").unwrap() == "android" {
        source.push_str("#define MOBILE\n");
    }
    source.push_str(
        r#"
layout(set=0,binding=0,std140) uniform Frame {
    vec4 dims;
    vec4 gradeAndCover;
    vec4 bands;
    vec4 dynamics;
    vec4 highs;
    vec4 tile;
    vec4 sceneMix;
    vec4 stops[3];
};
layout(set=0,binding=1) uniform texture2D cover;
layout(set=0,binding=2) uniform sampler linearSample;
layout(location=0) out vec4 colorOut;
#define size dims.xy
#define time dims.z
#define idle dims.w
#define palette gradeAndCover.xyz
#define hasSleeve gradeAndCover.w
#define accents highs
"#,
    );
    for line in web
        .lines()
        .filter(|s| !s.starts_with("uniform ") && !s.starts_with("precision "))
    {
        source.push_str(line);
        source.push('\n');
    }
    for i in 0..3 {
        source = source.replace(&format!("artwork[{i}]"), &format!("stops[{i}].xyz"));
    }
    source = source
        .replace("gl_FragColor", "colorOut")
        .replace(
            "gl_FragCoord.xy",
            "vec2(gl_FragCoord.x,dims.y-gl_FragCoord.y)",
        )
        .replace(
            "texture2D(sleeve,uv)",
            "textureLod(sampler2D(cover,linearSample),uv,0.)",
        );
    let module = glsl::Frontend::default()
        .parse(&glsl::Options::from(naga::ShaderStage::Fragment), &source)
        .unwrap_or_else(|e| panic!("{}", e.emit_to_string(&source)));
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap_or_else(|e| panic!("{}", e.emit_to_string(&source)));
    let compiled = wgsl::write_string(&module, &info, wgsl::WriterFlags::EXPLICIT_TYPES).unwrap();
    fs::write(
        PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("scenes.wgsl"),
        compiled,
    )
    .unwrap();
}
