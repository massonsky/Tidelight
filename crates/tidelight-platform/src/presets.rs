// The editor validates every slider and route. Both native sinks also reject
// oversized files, unrelated documents and unsupported format versions.
pub fn check_export(data: &str) -> Result<(), String> {
    if data.len() > 65536 {
        return Err("Слишком большой пресет".into());
    }
    let doc: serde_json::Value = serde_json::from_str(data).map_err(|e| e.to_string())?;
    if doc["format"] != "tidelight" || doc["version"] != 1 || !doc["preset"].is_object() {
        return Err("Некорректный пресет".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn export_envelope() {
        let valid = r#"{"format":"tidelight","version":1,"preset":{}}"#;
        assert!(check_export(valid).is_ok());
        assert!(check_export(&valid.replace('1', "2")).is_err());
        assert!(check_export(&valid.replace("{}", "null")).is_err());
        assert!(check_export(&format!("{valid}{}", " ".repeat(65536))).is_err());
    }
}
