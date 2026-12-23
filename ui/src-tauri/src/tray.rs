//! The tray icon and its menu: Open, Start or Stop recording, Quit.

use std::sync::Mutex;

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

pub const OPEN: &str = "open";
pub const RECORD: &str = "record";
pub const QUIT: &str = "quit";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct View {
    pub recording_icon: bool,
    pub tooltip: &'static str,
    pub record_label: &'static str,
    pub record_enabled: bool,
}

/// `recording` is None while the service has not said.
pub fn view(service_running: bool, recording: Option<bool>) -> View {
    match (service_running, recording) {
        (false, _) => View {
            recording_icon: false,
            tooltip: "AfterWords: the service is not running",
            record_label: "Start recording",
            record_enabled: false,
        },
        (true, Some(true)) => View {
            recording_icon: true,
            tooltip: "AfterWords: recording",
            record_label: "Stop recording",
            record_enabled: true,
        },
        (true, _) => View {
            recording_icon: false,
            tooltip: "AfterWords",
            record_label: "Start recording",
            record_enabled: recording.is_some(),
        },
    }
}

pub struct Tray {
    icon: TrayIcon<Wry>,
    record: MenuItem<Wry>,
    normal: Image<'static>,
    recording: Image<'static>,
    shown: Mutex<Option<View>>,
}

impl Tray {
    /// Hidden before the app ends past Tauri's own exit, so no icon is left in the notification area.
    pub fn set_visible(&self, visible: bool) {
        if let Err(e) = self.icon.set_visible(visible) {
            log::warn!("tray icon not shown or hidden: {e}");
        }
    }

    pub fn apply(&self, next: View) {
        let mut shown = self.shown.lock().unwrap_or_else(|p| p.into_inner());
        if *shown == Some(next) {
            return;
        }
        let icon = if next.recording_icon {
            &self.recording
        } else {
            &self.normal
        };
        let results = [
            self.icon.set_icon(Some(icon.clone())),
            self.icon.set_tooltip(Some(next.tooltip)),
            self.record.set_text(next.record_label),
            self.record.set_enabled(next.record_enabled),
        ];
        for result in results {
            if let Err(e) = result {
                log::warn!("tray update failed: {e}");
            }
        }
        *shown = Some(next);
    }
}

pub fn build(
    app: &AppHandle,
    on_menu: impl Fn(&AppHandle, &str) + Send + Sync + 'static,
    on_click: impl Fn(&AppHandle) + Send + Sync + 'static,
) -> tauri::Result<Tray> {
    let normal = Image::from_bytes(include_bytes!("../icons/tray.png"))?.to_owned();
    let recording = Image::from_bytes(include_bytes!("../icons/tray-recording.png"))?.to_owned();
    let start = view(false, None);
    let open = MenuItem::with_id(app, OPEN, "Open", true, None::<&str>)?;
    let record = MenuItem::with_id(
        app,
        RECORD,
        start.record_label,
        start.record_enabled,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, QUIT, "Quit", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &record, &separator, &quit])?;
    let icon = TrayIconBuilder::with_id("main")
        .icon(normal.clone())
        .tooltip(start.tooltip)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| on_menu(app, event.id().as_ref()))
        .on_tray_icon_event(move |tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                on_click(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(Tray {
        icon,
        record,
        normal,
        recording,
        shown: Mutex::new(Some(start)),
    })
}

/// Whether something on this desktop shows tray icons. GNOME does only with an extension.
#[cfg(target_os = "linux")]
pub fn desktop_shows_icons() -> bool {
    const WATCHER: &str = "org.kde.StatusNotifierWatcher";
    let ask = || -> zbus::Result<bool> {
        let bus = zbus::blocking::connection::Builder::session()?
            .method_timeout(std::time::Duration::from_secs(2))
            .build()?;
        zbus::blocking::Proxy::new(&bus, WATCHER, "/StatusNotifierWatcher", WATCHER)?
            .get_property("IsStatusNotifierHostRegistered")
    };
    ask().unwrap_or_else(|e| {
        log::info!("no tray on this desktop: {e}");
        false
    })
}

/// While quitting: say so in the tooltip; None hands the tray back to `update`.
pub fn set_busy(app: &AppHandle, message: Option<&str>) {
    let Some(tray) = app.try_state::<Tray>() else {
        return;
    };
    let mut shown = tray.shown.lock().unwrap_or_else(|p| p.into_inner());
    *shown = None;
    if let Some(message) = message {
        let tooltip = format!("AfterWords: {message}");
        if let Err(e) = tray.icon.set_tooltip(Some(tooltip.as_str())) {
            log::warn!("tray update failed: {e}");
        }
        let _ = tray.record.set_enabled(false);
    }
}

pub fn update(app: &AppHandle, service_running: bool, recording: Option<bool>) {
    if let Some(tray) = app.try_state::<Tray>() {
        tray.apply(view(service_running, recording));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recording_shows_the_red_icon_and_a_stop_item() {
        let v = view(true, Some(true));
        assert!(v.recording_icon);
        assert_eq!(v.record_label, "Stop recording");
        assert!(v.tooltip.contains("recording"));
    }

    #[test]
    fn record_item_is_disabled_until_the_service_answers() {
        assert!(!view(false, Some(true)).record_enabled);
        assert!(!view(true, None).record_enabled);
        assert!(view(true, Some(false)).record_enabled);
        assert!(!view(false, Some(true)).recording_icon);
    }
}
