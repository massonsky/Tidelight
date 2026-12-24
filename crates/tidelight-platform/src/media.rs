// Platform adapters still verify the current session and its capabilities.
pub fn check_request(action: &str, position: Option<f64>) -> Result<(), String> {
    match action {
        "play" | "pause" | "next" | "previous" | "favorite" => Ok(()),
        "seek" if position.is_some_and(|p| p.is_finite() && p >= 0.) => Ok(()),
        "seek" => Err("Позиция вне трека".into()),
        _ => Err("Плеер не поддерживает эту команду".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn transport_contract() {
        assert!(check_request("pause", None).is_ok());
        assert!(check_request("seek", Some(0.)).is_ok());
        for bad in [None, Some(f64::NAN), Some(-1.)] {
            assert!(check_request("seek", bad).is_err());
        }
        assert!(check_request("unknown", None).is_err());
    }
}
