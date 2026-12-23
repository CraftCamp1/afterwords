//! Starts the service so that everything it starts can be ended with it.

#[cfg(unix)]
mod unix;
#[cfg(windows)]
mod windows;

#[cfg(unix)]
pub use unix::{Job, spawn_in_job};
#[cfg(windows)]
pub use windows::{Job, spawn_in_job};
