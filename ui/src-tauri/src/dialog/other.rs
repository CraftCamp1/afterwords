//! Through the dialog plugin. `ask` and `error` wait for the answer, so never call them on the main thread.

use tauri::{AppHandle, Manager};
use tauri_plugin_dialog::{
    DialogExt, MessageDialogBuilder, MessageDialogButtons, MessageDialogKind,
};

const TITLE: &str = "AfterWords";

fn message(app: &AppHandle, text: &str) -> MessageDialogBuilder<tauri::Wry> {
    let dialog = app.dialog().message(text).title(TITLE);
    match app.get_webview_window(crate::MAIN) {
        Some(window) => dialog.parent(&window),
        None => dialog,
    }
}

pub fn ask(app: &AppHandle, question: &str) -> bool {
    message(app, question)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::YesNo)
        .blocking_show()
}

pub fn error(app: &AppHandle, text: &str) {
    message(app, text)
        .kind(MessageDialogKind::Error)
        .blocking_show();
}

/// For errors before the app has a window, where the plugin cannot show anything yet.
pub fn fatal(text: &str) {
    eprintln!("{TITLE}: {text}");
}
