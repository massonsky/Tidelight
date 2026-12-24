use std::{io::Write, path::Path, time::SystemTime};

pub fn save(dir: &Path, data: &str) -> Result<String, String> {
    tidelight_platform::presets::check_export(data)?;
    let stamp = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    // Publish only after all bytes are durable. Never replace an earlier scene,
    // including two exports within the same clock tick.
    let mut draft = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    draft
        .write_all(data.as_bytes())
        .map_err(|e| e.to_string())?;
    draft.as_file().sync_all().map_err(|e| e.to_string())?;
    for index in 0..100 {
        let name = if index == 0 {
            format!("Tidelight-{stamp}.tidelight")
        } else {
            format!("Tidelight-{stamp}-{index}.tidelight")
        };
        match draft.persist_noclobber(dir.join(&name)) {
            Ok(_) => return Ok(name),
            Err(err) if err.error.kind() == std::io::ErrorKind::AlreadyExists => draft = err.file,
            Err(err) => return Err(err.error.to_string()),
        }
    }
    Err("Не удалось подобрать имя файла".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn concurrent_exports_keep_every_scene() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path().join("Мои загрузки");
        assert!(save(&dir, "{}").is_err());
        assert!(!dir.exists());
        std::thread::scope(|scope| {
            for i in 0..12 {
                let dir = &dir;
                scope.spawn(move || {
                    let data = serde_json::json!({"format":"tidelight","version":1,"preset":{"name":format!("Сцена {i}")}}).to_string();
                    let name = save(dir, &data).unwrap();
                    assert_eq!(std::fs::read_to_string(dir.join(name)).unwrap(), data);
                });
            }
        });
        assert_eq!(dir.read_dir().unwrap().count(), 12);
    }

    #[test]
    #[ignore = "run through .github/scripts/test-scenes.sh"]
    fn exchange() {
        let root = std::path::PathBuf::from(std::env::var_os("TIDELIGHT_SCENE_TEST").unwrap());
        let data = std::fs::read_to_string(root.join("input.json")).unwrap();
        let dir = root.join("Загрузки");
        let name = save(&dir, &data).unwrap();
        assert_eq!(std::fs::read_to_string(dir.join(name)).unwrap(), data);
    }
}
