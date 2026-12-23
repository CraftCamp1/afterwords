//! What an AppImage's start script sets so the app finds the libraries inside the image. The service is
//! not built with those libraries and must not see them: it uses the system's sound library, graphics
//! driver and git. Neither must the person's browser.

use std::ffi::{OsStr, OsString};
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::os::unix::process::CommandExt;
use std::process::{Command, Stdio};

/// Gives the command the environment the person started the app with. Does nothing outside an AppImage.
pub fn clean_environment(command: &mut Command) {
    let Some(image) = std::env::var_os("APPDIR").filter(|dir| !dir.is_empty()) else {
        return;
    };
    for (name, value) in std::env::vars_os() {
        match without(&value, &image) {
            Some(kept) if kept == value => {}
            Some(kept) => {
                command.env(name, kept);
            }
            None => {
                command.env_remove(name);
            }
        }
    }
}

/// Starts the AppImage again as soon as this process has ended; false when this is not an AppImage.
///
/// Not Tauri's restart: that hands on this environment, so the new app and its service would look for
/// libraries in this image's folder, which is gone by then and which someone else could make again.
pub fn start_after_exit() -> bool {
    let Some(file) = std::env::var_os("APPIMAGE").filter(|file| !file.is_empty()) else {
        return false;
    };
    match start_when_closed(&file) {
        Ok(waiting) => {
            // Closed by the system when this process ends, which is what the script waits for.
            std::mem::forget(waiting);
            true
        }
        Err(e) => {
            log::warn!("could not prepare the restart: {e}");
            false
        }
    }
}

/// Runs the program once the returned pipe closes.
fn start_when_closed(program: &OsStr) -> std::io::Result<std::process::ChildStdin> {
    let mut command = Command::new("/bin/sh");
    command
        .args(["-c", r#"cat >/dev/null; exec "$1" </dev/null"#, "sh"])
        .arg(program)
        .stdin(Stdio::piped())
        .process_group(0);
    clean_environment(&mut command);
    let mut child = command.spawn()?;
    child
        .stdin
        .take()
        .ok_or_else(|| std::io::Error::other("no pipe"))
}

/// The value without the folders inside the image; None when nothing else was in it. An empty entry
/// goes too: the script leaves one when the variable was not set, and it would mean the current folder.
fn without(value: &OsStr, image: &OsStr) -> Option<OsString> {
    let inside = |entry: &[u8]| {
        entry
            .strip_prefix(image.as_bytes())
            .is_some_and(|rest| rest.is_empty() || rest[0] == b'/')
    };
    let entries: Vec<&[u8]> = value.as_bytes().split(|b| *b == b':').collect();
    if !entries.iter().any(|entry| inside(entry)) {
        return Some(value.to_owned());
    }
    let kept: Vec<&[u8]> = entries
        .into_iter()
        .filter(|entry| !entry.is_empty() && !inside(entry))
        .collect();
    (!kept.is_empty()).then(|| OsString::from_vec(kept.join(&b':')))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;
    use std::time::{Duration, Instant};

    fn cleaned(value: &str) -> Option<String> {
        without(value.as_ref(), "/tmp/.mount_AfterW1".as_ref())
            .map(|kept| kept.into_string().unwrap())
    }

    #[test]
    fn the_program_starts_when_the_pipe_closes_and_not_before() {
        let dir = std::env::temp_dir().join(format!("afterwords-restart-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (program, mark) = (dir.join("new app"), dir.join("started"));
        std::fs::write(&program, format!("#!/bin/sh\n: > '{}'\n", mark.display())).unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();

        let waiting = start_when_closed(program.as_os_str()).unwrap();
        std::thread::sleep(Duration::from_millis(300));
        assert!(!mark.exists());
        drop(waiting);
        let end = Instant::now() + Duration::from_secs(10);
        while !mark.exists() && Instant::now() < end {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert!(mark.exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn folders_in_the_image_go_and_the_persons_own_stay() {
        assert_eq!(
            cleaned("/tmp/.mount_AfterW1/usr/bin/:/usr/local/bin:/usr/bin").as_deref(),
            Some("/usr/local/bin:/usr/bin")
        );
    }

    #[test]
    fn a_variable_only_the_image_set_is_removed() {
        for value in [
            "/tmp/.mount_AfterW1",
            "/tmp/.mount_AfterW1/usr/",
            "/tmp/.mount_AfterW1/usr/lib/:/tmp/.mount_AfterW1/lib/:",
        ] {
            assert_eq!(cleaned(value), None, "{value}");
        }
    }

    #[test]
    fn other_values_are_left_as_they_are() {
        for value in ["", ":0", "/usr/bin::/bin", "/tmp/.mount_AfterW12/usr/lib"] {
            assert_eq!(cleaned(value).as_deref(), Some(value));
        }
    }
}
