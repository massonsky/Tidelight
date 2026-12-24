// Run only in the release staging directory, after signing. Never reads the secret key.
use base64::prelude::*;
use minisign_verify::{PublicKey, Signature};
use serde_json::json;
use std::{env, fs};

fn decode(encoded: &str) -> String {
    String::from_utf8(
        BASE64_STANDARD
            .decode(encoded.trim())
            .expect("expected base64"),
    )
    .unwrap()
}

fn main() {
    let version = env::var("VERSION").unwrap();
    assert!(
        version.split('.').count() == 3 && version.split('.').all(|s| s.parse::<u64>().is_ok())
    );
    let key =
        PublicKey::decode(&decode(&env::var("TIDELIGHT_UPDATE_PUBLIC_KEY").unwrap())).unwrap();
    let mut platforms = json!({});
    for (platform, asset) in [
        ("linux-x86_64", "linux-x64.deb"),
        ("windows-x86_64", "windows-x64.exe"),
        ("darwin-x86_64", "macos-x64.app.tar.gz"),
        ("darwin-aarch64", "macos-arm64.app.tar.gz"),
    ] {
        let name = format!("Tidelight-{version}-{asset}");
        let bytes = fs::read(&name).unwrap();
        assert!(!bytes.is_empty());
        let encoded = fs::read_to_string(format!("{name}.sig")).unwrap();
        let sig = Signature::decode(&decode(&encoded)).unwrap();
        key.verify(&bytes, &sig, true)
            .expect("update signature does not match the pinned key");
        assert!(sig
            .trusted_comment()
            .split('\t')
            .any(|f| f == format!("file:{name}")));
        let url =
            format!("https://github.com/massonsky/Tidelight/releases/download/v{version}/{name}");
        platforms[platform] = json!({"url":url,"signature":encoded.trim()});
    }
    let manifest = json!({"version":version,"platforms":platforms});
    fs::write("latest.json", serde_json::to_vec_pretty(&manifest).unwrap()).unwrap();
}
