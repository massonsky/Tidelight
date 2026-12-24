// Real plugin and HTTP, mock Tauri runtime. Never run install or open a window.
use super::*;
use tauri::test::{mock_builder, mock_context, noop_assets};

#[test]
#[ignore = "run through .github/scripts/test-updates.sh"]
fn signed_feed() {
    let port: u16 = std::env::var("TIDELIGHT_TEST_PORT")
        .unwrap()
        .parse()
        .unwrap();
    let server = format!("http://127.0.0.1:{port}");
    let mut context = mock_context(noop_assets());
    context.package_info_mut().version = "0.0.0".parse().unwrap();
    context.config_mut().plugins.0.insert(
        "updater".into(),
        serde_json::json!({
            "pubkey":std::env::var("TIDELIGHT_TEST_PUBLIC").unwrap(),
            "dangerousInsecureTransportProtocol": true
        }),
    );
    let app = mock_builder()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .build(context)
        .unwrap();
    tauri::async_runtime::block_on(async {
        for (target, asset) in [
            ("linux-x86_64", "linux-x64.deb"),
            ("windows-x86_64", "windows-x64.exe"),
            ("darwin-x86_64", "macos-x64.app.tar.gz"),
            ("darwin-aarch64", "macos-arm64.app.tar.gz"),
        ] {
            let builder = || {
                app.updater_builder()
                    .target(target)
                    .no_proxy()
                    .timeout(Duration::from_secs(10))
                    .endpoints(vec![format!("{server}/latest.json").parse().unwrap()])
                    .unwrap()
            };
            let mut item = builder().build().unwrap().check().await.unwrap().unwrap();
            let version = item.version.clone();
            assert!(expected(&version, asset, item.download_url.as_str()));
            // Keep the release feed unmodified. Redirect only the verified URL to the test server.
            item.download_url = format!("{server}/Tidelight-{version}-{asset}")
                .parse()
                .unwrap();
            item.timeout = Some(Duration::from_secs(10));
            let mut bytes = item.download(|_, _| {}, || {}).await.unwrap();
            assert!(signed_name(&item.signature, &version, asset));
            assert!(!signed_name(&item.signature, "0.0.0", asset));
            assert!(!signed_name(&item.signature, &version, "other"));
            bytes[0] ^= 1;
            assert!(item.verify(&bytes).is_err());
            let mut old = item.raw_json.clone();
            old["version"] = serde_json::json!("0.0.0");
            assert!(builder()
                .build()
                .unwrap()
                .restore_update(old)
                .unwrap()
                .is_none());
        }
    });
}
