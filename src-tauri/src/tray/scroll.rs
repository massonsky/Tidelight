// AppKit delivers fractional deltas even before the first complete wheel step.
// Keep the entire gesture on the same target, including its inertial tail.
use std::time::{Duration, Instant};

#[derive(Default)]
pub(super) struct Gesture {
    last: Option<Instant>,
    owner: Option<String>,
    remainder: f64,
}

impl Gesture {
    pub(super) fn tick(
        &mut self,
        now: Instant,
        target: Option<&str>,
        dy: f64,
        precise: bool,
    ) -> i32 {
        if !dy.is_finite() {
            return 0;
        }
        if self
            .last
            .is_none_or(|t| now.duration_since(t) > Duration::from_millis(250))
        {
            self.owner = target.map(str::to_owned);
            self.remainder = 0.;
        }
        self.last = Some(now);
        if target.is_none() || self.owner.as_deref() != target || dy == 0. {
            return 0;
        }
        if !precise {
            self.remainder = 0.;
            return dy.signum() as i32 * 120;
        }
        if dy * self.remainder < 0. {
            self.remainder = 0.;
        }
        self.remainder += dy;
        let steps = (self.remainder / 20.).trunc();
        self.remainder %= 20.;
        (steps as i32).saturating_mul(120)
    }
}

#[test]
fn fractional_ticks_and_inertia_stay_with_the_original_target() {
    let mut gesture = Gesture::default();
    let start = Instant::now();
    let mut tick =
        |ms, target, dy| gesture.tick(start + Duration::from_millis(ms), target, dy, true);
    assert_eq!(tick(0, Some("a"), 17.), 0);
    assert_eq!(tick(60, Some("b"), 4.), 0);
    assert_eq!(tick(180, Some("b"), 26.), 0);
    assert_eq!(tick(500, Some("b"), 4.), 0);
    assert_eq!(tick(510, Some("b"), -17.), 0);
    assert_eq!(tick(520, Some("b"), -4.), -120);
    assert_eq!(tick(810, None, 37.), 0);
    assert_eq!(tick(830, Some("a"), 21.), 0);
    assert_eq!(
        gesture.tick(start + Duration::from_secs(2), Some("a"), 1., false),
        120
    );
}
