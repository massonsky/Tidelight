use serde_json::{json, Value};

pub const STALE: &str = "Трек или медиасессия изменились";
pub const DENIED: &str = "Плеер не поддерживает эту команду";

// Reading a cover or another player can take much longer than a word.
// Measure each position independently, after the entire scan has finished.
#[cfg(any(target_os = "linux", windows, test))]
pub fn timestamped(rows: Vec<(Value, std::time::Instant)>, now: std::time::Instant) -> Vec<Value> {
    rows.into_iter()
        .map(|(mut row, sampled)| {
            row["positionAgeMs"] =
                json!(now.saturating_duration_since(sampled).as_secs_f64() * 1000.);
            row
        })
        .collect()
}

pub fn key(row: &Value) -> String {
    json!([
        row["id"],
        row["pid"],
        row["title"],
        row["artist"],
        row["album"],
        row["url"],
        row["metadata"]["mpris:trackid"],
        row["metadata"]["persistentID"],
        row["metadata"]["id"],
        row["metadata"]["trackNumber"],
        row["metadata"]["discNumber"],
        row["metadata"]["xesam:trackNumber"],
        row["busOwner"]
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
    if !matches!(
        action,
        "play" | "pause" | "next" | "previous" | "seek" | "favorite"
    ) || row["controls"][action] != true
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
    fn scan_delay_is_per_player_and_does_not_change_the_transport_key() {
        use std::time::{Duration, Instant};
        let start = Instant::now();
        let row = json!({"id":"player","title":"first","position":7.5});
        let second = start + Duration::from_millis(410);
        let end = second + Duration::from_millis(90);
        let rows = timestamped(
            vec![(row.clone(), start), (json!({"position":12}), second)],
            end,
        );
        assert_eq!(rows[0]["positionAgeMs"], 500.);
        assert_eq!(rows[1]["positionAgeMs"], 90.);
        assert_eq!(rows[0]["position"], 7.5);
        assert_eq!(key(&rows[0]), key(&row));
    }

    #[test]
    fn different_recordings_with_the_same_title_reject_old_commands() {
        for name in [
            "id",
            "persistentID",
            "mpris:trackid",
            "trackNumber",
            "discNumber",
            "xesam:trackNumber",
        ] {
            let mut row = json!({"id":"player","title":"a","artist":"b","album":"c",
                "metadata":{},"duration":95,"controls":{"seek":true,"pause":true}});
            row["metadata"][name] = json!(1);
            let previous = key(&row);
            row["metadata"][name] = json!(2);
            assert_eq!(validate(&row, &previous, "pause", None).unwrap_err(), STALE);
            assert_eq!(
                validate(&row, &previous, "seek", Some(12.)).unwrap_err(),
                STALE
            );
        }
    }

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
        assert!(validate(&row, &k, "favorite", None).is_err());
        row["controls"]["favorite"] = json!(true);
        assert!(validate(&row, &k, "favorite", None).is_ok());
        row["title"] = json!("b");
        assert!(validate(&row, &k, "favorite", None).is_err());
        assert!(validate(&row, &k, "seek", Some(30.)).is_err());
    }
}
