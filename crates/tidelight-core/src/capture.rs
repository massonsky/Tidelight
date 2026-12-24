//! Platform inputs share a hop boundary and publish one consistent analysis frame.
use crate::{Analyzer, Features, Levels, Spectrum, HOP};

impl Analyzer {
    /// One complete desktop hop of little-endian IEEE 754 samples.
    pub fn update(&mut self, pcm: &[u8; HOP * 4], sensitivity: u8) -> Levels {
        let (samples, _) = pcm.as_chunks::<4>();
        self.analyze(samples.iter().copied().map(f32::from_le_bytes), sensitivity)
    }

    /// One complete hop from Android AudioRecord (ENCODING_PCM_FLOAT).
    pub fn update_mono(&mut self, pcm: &[f32; HOP], sensitivity: u8) -> Levels {
        self.analyze(pcm.iter().copied(), sensitivity)
    }

    pub fn frame(&self) -> (Levels, Spectrum, Features) {
        (self.levels(), self.spectrum(), self.features())
    }
}

use std::time::{Duration, Instant};

// A live capture must drain continuously, but FFT and tempo history are useful
// only while at least one surface is consuming frames. Offline jobs use Analyzer.
#[derive(Default)]
pub struct LiveAnalyzer {
    analyzer: Analyzer,
    last_request: Option<Instant>,
}

impl LiveAnalyzer {
    const GRACE: Duration = Duration::from_millis(500);

    fn expire(&mut self, now: Instant) {
        if self
            .last_request
            .is_some_and(|t| now.saturating_duration_since(t) >= Self::GRACE)
        {
            self.last_request = None;
            self.analyzer.reset_track();
        }
    }

    pub fn request(&mut self, now: Instant) -> (Levels, Spectrum, Features) {
        self.expire(now);
        self.last_request = Some(now);
        self.analyzer.frame()
    }

    pub fn active(&mut self, now: Instant) -> Option<&mut Analyzer> {
        self.expire(now);
        self.last_request.map(|_| &mut self.analyzer)
    }

    pub fn reset_track(&mut self) {
        self.analyzer.reset_track();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_live_consumers_keep_analysis_awake() {
        let mut live = LiveAnalyzer::default();
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        assert!(live.active(start).is_none());
        let empty = live.request(start);
        let mut processed = 0;
        for i in 0..600 {
            let now = at(i * 1000 / 60);
            if i == 24 {
                live.request(now);
            } // another view is still consuming
            if live.active(now).is_some() {
                processed += 1;
            }
        }
        assert_eq!(processed, 54);
        assert_eq!(live.request(at(10000)), empty);
        assert!(live.active(at(10001)).is_some());
    }

    #[test]
    fn a_stalled_capture_cannot_replay_old_peaks_on_wake() {
        let mut live = LiveAnalyzer::default();
        let start = Instant::now();
        let empty = live.request(start);
        let mut impulse = [0.; HOP];
        impulse[0] = 1.;
        live.active(start).unwrap().update_mono(&impulse, 50);
        assert_ne!(live.request(start), empty);
        assert_eq!(live.request(start + Duration::from_secs(5)), empty);
    }
}
