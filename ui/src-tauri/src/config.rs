//! Which command starts the service: `shell.json`, or a built-in default in debug builds.

use std::path::{Path, PathBuf};

use serde::Deserialize;

pub const CONFIG_FILE: &str = "shell.json";
pub const CONFIG_ENV: &str = "MEETINGNOTES_SHELL_CONFIG";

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
    dev_default: Option<Vec<String>>,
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
        Ok(None) => match dev_default {
            Some(command) => from_parts(command, "the built-in development default".into()),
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

/// Debug builds run the service from this source tree; release builds have no default.
pub fn dev_default() -> Option<Vec<String>> {
    #[cfg(debug_assertions)]
    {
        let service = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../service");
        let service = std::fs::canonicalize(&service).unwrap_or(service);
        Some(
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
            .to_vec(),
        )
    }
    #[cfg(not(debug_assertions))]
    None
}

#[cfg(debug_assertions)]
fn plain_path(path: &Path) -> String {
    // canonicalize gives a \\?\ path on Windows, which uv does not need.
    let text = path.display().to_string();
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
    fn falls_back_to_the_dev_default_only_without_a_file() {
        let dev = Some(vec!["uv".to_string(), "serve".to_string()]);
        let cmd = resolve(None, Path::new(DEFAULT), dev.clone(), files(&[])).unwrap();
        assert_eq!(cmd.program, "uv");
        let read = files(&[(DEFAULT, r#"{"serviceCommand": ["mine"]}"#)]);
        assert_eq!(
            resolve(None, Path::new(DEFAULT), dev, read)
                .unwrap()
                .program,
            "mine"
        );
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
