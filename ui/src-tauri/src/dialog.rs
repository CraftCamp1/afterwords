//! Native Yes/No and message boxes, used only by the shell itself (the page gets no dialog API).

use tauri::{AppHandle, Manager};
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    IDYES, MB_DEFBUTTON2, MB_ICONERROR, MB_ICONWARNING, MB_OK, MB_SETFOREGROUND, MB_YESNO,
    MessageBoxW,
};

const CAPTION: &str = "Meeting notes";

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn owner(app: &AppHandle) -> HWND {
    app.get_webview_window("main")
        .and_then(|w| w.hwnd().ok())
        .map_or(std::ptr::null_mut(), |h| h.0)
}

fn show(app: &AppHandle, text: &str, style: u32) -> i32 {
    show_owned(owner(app), text, style)
}

fn show_owned(owner: HWND, text: &str, style: u32) -> i32 {
    let (text, caption) = (wide(text), wide(CAPTION));
    // SAFETY: both strings are NUL-terminated and outlive the call; a null owner is allowed.
    unsafe { MessageBoxW(owner, text.as_ptr(), caption.as_ptr(), style) }
}

/// "No" is the default, so Enter does not quit by accident.
pub fn ask(app: &AppHandle, question: &str) -> bool {
    show(
        app,
        question,
        MB_YESNO | MB_ICONWARNING | MB_DEFBUTTON2 | MB_SETFOREGROUND,
    ) == IDYES
}

pub fn error(app: &AppHandle, text: &str) {
    show(app, text, MB_OK | MB_ICONERROR | MB_SETFOREGROUND);
}

/// For errors before the app has a window.
pub fn fatal(text: &str) {
    show_owned(
        std::ptr::null_mut(),
        text,
        MB_OK | MB_ICONERROR | MB_SETFOREGROUND,
    );
}
