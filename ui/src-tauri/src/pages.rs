//! Opens the pages where a person gets a key for a summary engine in their own browser. The page asks
//! for one by address, so only https addresses on these hosts are opened.

use tauri::Url;

/// The hosts of the links in ui/src/lib/services.ts.
const HOSTS: [&str; 9] = [
    "admin.mistral.ai",
    "claude.ai",
    "console.groq.com",
    "console.mistral.ai",
    "lmstudio.ai",
    "ollama.com",
    "openrouter.ai",
    "platform.claude.com",
    "platform.openai.com",
];

pub fn open(page: &str) -> Result<(), String> {
    let Some(url) = known(page) else {
        log::warn!("refused to open a page that is not on the list");
        return Err("This page cannot be opened from here.".to_string());
    };
    if launch(url.as_str()) {
        Ok(())
    } else {
        log::warn!("the browser did not open");
        Err("The browser did not open.".to_string())
    }
}

fn known(page: &str) -> Option<Url> {
    let url = Url::parse(page).ok()?;
    let plain = url.username().is_empty() && url.password().is_none() && url.port().is_none();
    let host = url.host_str()?;
    (url.scheme() == "https" && plain && HOSTS.contains(&host)).then_some(url)
}

#[cfg(windows)]
fn launch(url: &str) -> bool {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    let wide = |text: &str| -> Vec<u16> { text.encode_utf16().chain(Some(0)).collect() };
    let (verb, target) = (wide("open"), wide(url));
    // SAFETY: both strings end in a zero and outlive the call; the other pointers may be null.
    let result = unsafe {
        ShellExecuteW(
            null_mut(),
            verb.as_ptr(),
            target.as_ptr(),
            null(),
            null(),
            SW_SHOWNORMAL,
        )
    };
    // Above 32 means it worked, as the function documents.
    result as isize > 32
}

#[cfg(not(windows))]
fn launch(_url: &str) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_https_pages_of_the_listed_hosts() {
        assert!(known("https://platform.claude.com/keys/api-keys").is_some());
        for page in [
            "http://platform.claude.com/",
            "https://example.com/",
            "https://platform.claude.com.example.com/",
            "https://platform.claude.com@example.com/",
            "https://user@platform.claude.com/",
            "https://platform.claude.com:8443/",
            "file:///C:/Windows/System32/calc.exe",
            "calc.exe",
            "",
        ] {
            assert!(known(page).is_none(), "{page}");
        }
    }

    #[test]
    fn every_link_of_the_page_is_on_the_list() {
        let links: Vec<&str> = include_str!("../../src/lib/services.ts")
            .split('\'')
            .filter(|text| text.starts_with("https://") && !text.ends_with("/v1"))
            .collect();
        assert!(links.len() > 10);
        for link in links {
            assert!(known(link).is_some(), "{link}");
        }
    }
}
