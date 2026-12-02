// No console window in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    #[cfg(not(debug_assertions))]
    for name in [
        "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        "WEBVIEW2_BROWSER_EXECUTABLE_FOLDER",
        "WEBVIEW2_USER_DATA_FOLDER",
    ] {
        // These would let anyone who can set our environment open a debugging port into the
        // window or swap its browser. SAFETY: no other thread exists yet.
        unsafe { std::env::remove_var(name) };
    }
    meetingnotes_shell_lib::run();
}
