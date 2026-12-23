//! Which command starts the service: `shell.json`, or a built-in default: the source tree in debug
//! builds, the bundled Python runtime in release builds.

use std::path::{Path, PathBuf};

use serde::Deserialize;

pub const CONFIG_FILE: &str = "shell.json";
pub const CONFIG_ENV: &str = "MEETINGNOTES_SHELL_CONFIG";
/// The installer puts the standalone Python with the service here, under the resource folder.
pub const RUNTIME_DIR: &str = "runtime";
/// Where Python is in the runtime folder: the standalone builds differ by system.
#[cfg(windows)]
const PYTHON: &str = "python.exe";
#[cfg(not(windows))]
const PYTHON: &str = "bin/python3";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ShellFile {
    service_command: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServiceCommand {
    pub program: String,
    pub args: Vec<String>,
    /// Where the command came from, for error messages.
    pub source: String,
}

/// `read` returns `Ok(None)` when the file does not exist.
pub fn resolve(
    env_path: Option<PathBuf>,
    default_path: &Path,
    built_in: Option<(Vec<String>, &str)>,
    read: impl Fn(&Path) -> std::io::Result<Option<String>>,
) -> Result<ServiceCommand, String> {
    if let Some(path) = env_path {
        return match read(&path) {
            Ok(Some(text)) => parse(&text, &path),
            Ok(None) => Err(format!(
                "{CONFIG_ENV} points to {}, which does not exist.",
                path.display()
            )),
            Err(e) => Err(format!("Could not read {}: {e}", path.display())),
        };
    }
    match read(default_path) {
        Ok(Some(text)) => parse(&text, default_path),
        Ok(None) => match built_in {
            Some((command, source)) => from_parts(command, source.into()),
            None => Err(format!(
                "No service command is configured. Create {} with {{\"serviceCommand\": [...]}} (see the README).",
                default_path.display()
            )),
        },
        Err(e) => Err(format!("Could not read {}: {e}", default_path.display())),
    }
}

fn parse(text: &str, path: &Path) -> Result<ServiceCommand, String> {
    let file: ShellFile =
        serde_json::from_str(text).map_err(|e| format!("{} is not valid: {e}", path.display()))?;
    from_parts(file.service_command, path.display().to_string())
}

fn from_parts(mut command: Vec<String>, source: String) -> Result<ServiceCommand, String> {
    if command.is_empty() || command[0].trim().is_empty() {
        return Err(format!("The service command in {source} is empty."));
    }
    let program = command.remove(0);
    Ok(ServiceCommand {
        program,
        args: command,
        source,
    })
}

/// Debug builds run the service from this source tree with uv; release builds run the bundled
/// runtime, without PATH, uv, a venv or the current folder.
pub fn built_in(resource_dir: Option<&Path>) -> Option<(Vec<String>, &'static str)> {
    #[cfg(debug_assertions)]
    {
        let _ = resource_dir;
        Some((dev_command(), "the built-in development default"))
    }
    #[cfg(not(debug_assertions))]
    resource_dir.map(|dir| (bundled_command(dir), "the bundled runtime"))
}

// Debug only, so a release binary holds no path of the PC it was built on.
#[cfg(debug_assertions)]
fn dev_command() -> Vec<String> {
    let service = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../service");
    let service = std::fs::canonicalize(&service).unwrap_or(service);
    [
        "uv",
        "run",
        "--project",
        &plain_path(&service),
        "--all-extras",
        "meetingnotes",
        "serve",
    ]
    .map(String::from)
    .to_vec()
}

/// `-I` keeps PYTHONPATH, PYTHONHOME, the user's site-packages and the current folder out. `-B`
/// uses the .pyc files compiled at build time and never writes into the install folder.
#[cfg_attr(debug_assertions, allow(dead_code))]
pub fn bundled_command(resource_dir: &Path) -> Vec<String> {
    let python = resource_dir.join(RUNTIME_DIR).join(PYTHON);
    vec![
        plain_path(&python),
        "-I".into(),
        "-B".into(),
        "-m".into(),
        "meetingnotes.cli".into(),
        "serve".into(),
    ]
}

fn plain_path(path: &Path) -> String {
    // canonicalize gives a \\?\ path on Windows, which uv and Python do not need.
    let text = path.display().to_string();
    if let Some(share) = text.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{share}");
    }
    text.strip_prefix(r"\\?\").unwrap_or(&text).to_string()
}

pub fn read_if_exists(path: &Path) -> std::io::Result<Option<String>> {
    match std::fs::read_to_string(path) {
        Ok(text) => Ok(Some(text)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn files(
        entries: &[(&str, &str)],
    ) -> impl Fn(&Path) -> std::io::Result<Option<String>> + use<> {
        let map: HashMap<PathBuf, String> = entries
            .iter()
            .map(|(p, t)| (PathBuf::from(p), t.to_string()))
            .collect();
        move |p: &Path| Ok(map.get(p).cloned())
    }

    const DEFAULT: &str = "cfg/shell.json";

    #[test]
    fn reads_the_default_file() {
        let read = files(&[(DEFAULT, r#"{"serviceCommand": ["uv", "run", "serve"]}"#)]);
        let cmd = resolve(None, Path::new(DEFAULT), None, read).unwrap();
        assert_eq!(cmd.program, "uv");
        assert_eq!(cmd.args, ["run", "serve"]);
    }

    #[test]
    fn env_path_wins_over_the_default_file() {
        let read = files(&[
            (DEFAULT, r#"{"serviceCommand": ["a"]}"#),
            ("other.json", r#"{"serviceCommand": ["b"]}"#),
        ]);
        let cmd = resolve(Some("other.json".into()), Path::new(DEFAULT), None, read).unwrap();
        assert_eq!(cmd.program, "b");
    }

    #[test]
    fn missing_env_file_is_an_error_not_a_fallback() {
        let read = files(&[(DEFAULT, r#"{"serviceCommand": ["a"]}"#)]);
        let err = resolve(Some("gone.json".into()), Path::new(DEFAULT), None, read).unwrap_err();
        assert!(err.contains(CONFIG_ENV));
    }

    #[test]
    fn falls_back_to_the_built_in_command_only_without_a_file() {
        let dev = Some((vec!["uv".to_string(), "serve".to_string()], "the default"));
        let cmd = resolve(None, Path::new(DEFAULT), dev.clone(), files(&[])).unwrap();
        assert_eq!(cmd.program, "uv");
        assert_eq!(cmd.source, "the default");
        let read = files(&[(DEFAULT, r#"{"serviceCommand": ["mine"]}"#)]);
        assert_eq!(
            resolve(None, Path::new(DEFAULT), dev, read)
                .unwrap()
                .program,
            "mine"
        );
    }

    #[cfg(windows)]
    #[test]
    fn the_release_command_runs_the_bundled_python_isolated() {
        let dir = Path::new(r"C:\Users\someone\AppData\Local\Meeting notes");
        let built_in = Some((bundled_command(dir), "the bundled runtime"));
        let cmd = resolve(None, Path::new(DEFAULT), built_in, files(&[])).unwrap();
        assert_eq!(
            cmd.program,
            r"C:\Users\someone\AppData\Local\Meeting notes\runtime\python.exe"
        );
        assert_eq!(cmd.args, ["-I", "-B", "-m", "meetingnotes.cli", "serve"]);
        assert_eq!(cmd.source, "the bundled runtime");
    }

    #[cfg(not(windows))]
    #[test]
    fn the_release_command_runs_the_bundled_python_isolated() {
        let cmd = bundled_command(Path::new("/usr/lib/AfterWords"));
        assert_eq!(cmd[0], "/usr/lib/AfterWords/runtime/bin/python3");
        assert_eq!(cmd[1..], ["-I", "-B", "-m", "meetingnotes.cli", "serve"]);
    }

    #[cfg(windows)]
    #[test]
    fn a_unc_path_keeps_its_server_and_share() {
        let cmd = bundled_command(Path::new(r"\\?\UNC\server\share\Meeting notes"));
        assert_eq!(cmd[0], r"\\server\share\Meeting notes\runtime\python.exe");
    }

    #[cfg(windows)]
    #[test]
    fn the_bundled_python_path_has_no_extended_length_prefix() {
        let cmd = bundled_command(Path::new(r"\\?\C:\Apps\Meeting notes"));
        assert_eq!(cmd[0], r"C:\Apps\Meeting notes\runtime\python.exe");
    }

    #[cfg(debug_assertions)]
    #[test]
    fn debug_builds_keep_the_development_command() {
        let (command, source) = built_in(Some(Path::new("ignored"))).unwrap();
        assert_eq!(command[..2], ["uv", "run"]);
        assert_eq!(source, "the built-in development default");
    }

    #[test]
    fn without_file_or_default_says_where_to_put_it() {
        let err = resolve(None, Path::new(DEFAULT), None, files(&[])).unwrap_err();
        assert!(err.contains("shell.json"));
    }

    #[test]
    fn rejects_empty_and_invalid_commands() {
        for text in [
            r#"{"serviceCommand": []}"#,
            r#"{"serviceCommand": [" "]}"#,
            r#"{"serviceCommand": "uv run"}"#,
            r#"{"serviceCommand": ["uv"], "extra": 1}"#,
            "not json",
        ] {
            let read = files(&[(DEFAULT, text)]);
            assert!(
                resolve(None, Path::new(DEFAULT), None, read).is_err(),
                "{text}"
            );
        }
    }
}
