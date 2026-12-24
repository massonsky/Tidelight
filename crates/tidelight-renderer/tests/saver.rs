use tidelight_renderer::{Renderer, Scene, FRAME};

#[test]
#[ignore = "requires native screen saver packets and an offscreen GPU"]
fn draw_native_saver_cycle() {
    let packets = std::fs::read(std::env::var_os("TIDELIGHT_SAVER_PACKETS").unwrap()).unwrap();
    assert_eq!(packets.len(), 11 * 7 * FRAME);
    let mut renderer = Renderer::new().unwrap();
    // Two landscape frames (steady and blending) and five portrait palettes per scene.
    let mut images = Vec::new();
    for (i, bytes) in packets.chunks_exact(FRAME).enumerate() {
        let pixels = renderer.render(Scene::parse(bytes).unwrap()).unwrap();
        assert_eq!(pixels.len(), 97 * 65 * 4);
        assert!(pixels.chunks_exact(4).all(|v| v[3] == 255));
        assert!(
            pixels.chunks_exact(4).any(|v| v != &pixels[..4]),
            "blank {i}"
        );
        assert!(!images.contains(&pixels), "frozen frame {i}");
        images.push(pixels);
    }
}
