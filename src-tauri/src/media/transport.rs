use serde_json::{json, Value};

pub const STALE: &str = "Трек или медиасессия изменились";
pub const DENIED: &str = "Плеер не поддерживает эту команду";

pub fn key(row: &Value) -> String {
    json!([
        row["id"],
        row["pid"],
        row["title"],
        row["artist"],
        row["album"],
        row["url"],
        row["metadata"]["mpris:trackid"],
        row["metadata"]["persistentID"]
    ])
    .to_string()
}

pub fn validate(
    row: &Value,
    expected: &str,
    action: &str,
    position: Option<f64>,
) -> Result<f64, String> {
    if key(row) != expected {
        return Err(STALE.into());
    }
    if !matches!(action, "play" | "pause" | "next" | "previous" | "seek")
        || row["controls"][action] != true
    {
        return Err(DENIED.into());
    }
    if action != "seek" {
        return Ok(0.);
    }
    let duration = row["duration"].as_f64().filter(|d| *d > 0.).ok_or(DENIED)?;
    position
        .filter(|p| p.is_finite() && *p >= 0. && *p <= duration)
        .ok_or_else(|| "Позиция вне трека".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn guard_transport_requests() {
        let mut row = json!({"id":"player","title":"a","duration":95,"controls":{"seek":true,"pause":true,"next":false}});
        let k = key(&row);
        assert!(validate(&row, &k, "pause", None).is_ok());
        assert!(validate(&row, &k, "next", None).is_err());
        assert!(validate(&row, &k, "seek", Some(0.)).is_ok());
        for p in [None, Some(-1.), Some(96.), Some(f64::NAN)] {
            assert!(validate(&row, &k, "seek", p).is_err());
        }
        row["title"] = json!("b");
        assert!(validate(&row, &k, "seek", Some(30.)).is_err());
    }
}
