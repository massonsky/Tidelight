//! Single-track queries and audio downloads using a separately installed yt-dlp.
//!
//! ```no_run
//! use ytdlp_bridge::{Client, Error};
//! # fn example(url: &str) -> Result<(), Error> {
//! let client = Client::new("./music")?;
//! let info = client.probe(url).run()?;
//! println!("{:?} — {:?}", info.artist, info.title);
//! let file = client.download(url).run()?;
//! assert!(file.path.is_absolute());
//! # Ok(()) }
//! ```
#![forbid(unsafe_code)]
mod client;
mod command;
mod job;
mod model;
mod output;
mod runner;

pub use client::{Client, ClientBuilder, Request};
pub use job::{CancelHandle, Job, Updates};
pub use model::*;
