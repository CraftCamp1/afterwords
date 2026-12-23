//! The recording widget: a small window on top of other apps while a recording runs and the main
//! window's own recording bar is not on screen. The decisions are pure; lib.rs carries them out.

pub const LABEL: &str = "widget";
// Wide enough for a clock with hours; the pill in it is as wide as what it holds.
pub const WIDTH: f64 = 320.0;
pub const HEIGHT: f64 = 46.0;
/// How far above the main window's bottom edge the middle of its own recording bar is.
#[cfg(windows)]
pub const BAR_FROM_BOTTOM: f64 = 49.0;
const MARGIN: f64 = 24.0;

/// Shown only while it is the one way to see and stop the recording.
pub fn wanted(recording: bool, main_in_use: bool) -> bool {
    recording && !main_in_use
}

/// The bottom right corner of the screen's work area, in logical pixels. `work` is that area in
/// physical pixels: x, y, width, height.
pub fn corner(work: (f64, f64, f64, f64), scale: f64) -> (f64, f64) {
    let (x, y, width, height) = work;
    (
        (x + width) / scale - WIDTH - MARGIN,
        (y + height) / scale - HEIGHT - MARGIN,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shows_only_while_recording_with_the_main_window_away() {
        assert!(wanted(true, false));
        assert!(!wanted(true, true));
        assert!(!wanted(false, false));
        assert!(!wanted(false, true));
    }

    #[test]
    fn sits_in_the_bottom_right_corner_above_the_taskbar() {
        assert_eq!(corner((0.0, 0.0, 1920.0, 1032.0), 1.0), (1576.0, 962.0));
        // A screen scaled to 150 %: the same corner in logical pixels.
        assert_eq!(corner((0.0, 0.0, 2880.0, 1548.0), 1.5), (1576.0, 962.0));
    }
}
