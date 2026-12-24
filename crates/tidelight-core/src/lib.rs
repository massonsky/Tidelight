//! Shared, platform-independent audio analysis. A hop is 1/60 s of mono PCM.
mod dynamics;
pub use dynamics::{Dynamics, Section};
pub mod analysis;
pub mod capture;
mod tempo;
pub use analysis::Analyzer;
pub use tempo::Tempo;
const N: usize = 2048;
pub const RATE: usize = 48000;
pub const HOP: usize = 800;
/// Sub-bass, bass, midrange, presence, treble, overall energy and kick onset.
pub type Levels = [f32; 7];
pub const BANDS: usize = 32;
/// BPM, phase, confidence, relative energy, contrast, voice, percussion, section.
pub type Features = [f32; 8];
pub type Spectrum = [f32; BANDS];
