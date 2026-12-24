// Compile the same WGSL entry points used by Renderer without opening a device.
use crate::{metal_layout, scene, studio};
use naga::{
    back::{hlsl, msl},
    valid::{Capabilities, ValidationFlags, Validator},
    ShaderStage,
};
use std::{fs, process::Command};

#[test]
#[ignore = "requires the platform shader toolchain"]
fn native_shader_compilers() {
    check_stages(true);
}

#[test]
fn translate_all_stages_for_metal_and_directx() {
    check_stages(false);
}

fn check_stages(native: bool) {
    let templates = include_str!("../../../web/shader-studio.js")
        .split("};")
        .next()
        .unwrap();
    let examples = templates.split('`').skip(1).step_by(2).collect::<Vec<_>>();
    assert_eq!(examples.len(), 3);
    compile(native, "fullscreen", scene::VERTEX, ShaderStage::Vertex);
    compile(native, "scenes", scene::SHADER, ShaderStage::Fragment);
    for (i, body) in examples.into_iter().enumerate() {
        compile(
            native,
            &format!("studio-{i}"),
            &studio::compile_body(body).unwrap(),
            ShaderStage::Fragment,
        );
    }
}

fn compile(native: bool, label: &str, source: &str, stage: ShaderStage) {
    let module = naga::front::wgsl::parse_str(source).unwrap();
    assert_eq!(module.entry_points.len(), 1);
    let entry = &module.entry_points[0];
    assert_eq!(entry.stage, stage);
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap();
    let (metal, names) = msl::write_string(
        &module,
        &info,
        &metal_layout::options(&entry.name),
        &Default::default(),
    )
    .unwrap();
    assert!(metal.contains(names.entry_point_names[0].as_ref().unwrap()));
    let mut code = String::new();
    let names = hlsl::Writer::new(&mut code, &Default::default())
        .write(&module, &info, None)
        .unwrap();
    let name = names.entry_point_names[0].as_ref().unwrap();
    assert!(code.contains(name));
    if !native {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    let vertex = stage == ShaderStage::Vertex;
    let mut cmd = if cfg!(target_os = "macos") {
        fs::write(dir.path().join("stage.metal"), metal).unwrap();
        let mut cmd = Command::new("xcrun");
        cmd.args([
            "-sdk",
            "macosx",
            "metal",
            "-std=macos-metal2.3",
            "-c",
            "stage.metal",
            "-o",
            "stage.air",
        ]);
        cmd
    } else {
        fs::write(dir.path().join("stage.hlsl"), code).unwrap();
        if cfg!(windows) {
            let mut cmd = Command::new("fxc.exe");
            cmd.args([
                "/nologo",
                "/T",
                if vertex { "vs_5_1" } else { "ps_5_1" },
                "/E",
                name,
                "/Fo",
                "stage.bin",
                "stage.hlsl",
            ]);
            cmd
        } else {
            let mut cmd = Command::new("glslangValidator");
            cmd.args([
                "-D",
                "-V",
                "-S",
                if vertex { "vert" } else { "frag" },
                "-e",
                name,
                "-o",
                "stage.bin",
                "stage.hlsl",
            ]);
            cmd
        }
    };
    run(label, cmd.current_dir(dir.path()));
    let magic = if cfg!(target_os = "macos") {
        run(
            label,
            Command::new("xcrun").current_dir(dir.path()).args([
                "-sdk",
                "macosx",
                "metallib",
                "stage.air",
                "-o",
                "stage.bin",
            ]),
        );
        b"MTLB"
    } else if cfg!(windows) {
        b"DXBC"
    } else {
        b"\x03\x02\x23\x07" // SPIR-V, little endian
    };
    let binary = fs::read(dir.path().join("stage.bin")).unwrap();
    assert!(
        binary.starts_with(magic),
        "{label}: unexpected binary format"
    );
    eprintln!("{label}: {} bytes", binary.len());
}

fn run(label: &str, cmd: &mut Command) {
    let result = cmd
        .output()
        .unwrap_or_else(|error| panic!("{label} {cmd:?}: {error}"));
    assert!(
        result.status.success(),
        "{label} {cmd:?}\n{}{}",
        String::from_utf8_lossy(&result.stdout),
        String::from_utf8_lossy(&result.stderr)
    );
}
