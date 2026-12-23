//! Yes/No and message boxes, used only by the shell itself (the page gets no dialog API).

#[cfg(not(windows))]
mod other;
#[cfg(windows)]
mod windows;

#[cfg(not(windows))]
pub use other::{ask, error, fatal};
#[cfg(windows)]
pub use windows::{ask, error, fatal};
