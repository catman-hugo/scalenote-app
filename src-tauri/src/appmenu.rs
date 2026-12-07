//! The app menu entry for the AppImage (Linux).
//!
//! An AppImage is one file that is not "installed", so the desktop does not list it. This writes
//! the same small files an installer would, but only in the person's own folders, so no password
//! is needed: a menu entry in `applications/` and the icon in `icons/`. On every start the entry
//! is written again when it exists, so it follows the file when it was moved or renamed.
//!
//! Every other kind of copy answers "none" and nothing is written.

use std::path::{Path, PathBuf};

/// A name of its own, so it never hides the entry of an installed .deb or .rpm.
const ENTRY: &str = "applications/scalenote-appimage.desktop";
const ICON: &str = "icons/hicolor/128x128/apps/scalenote-appimage.png";
const ICON_BYTES: &[u8] = include_bytes!("../icons/128x128.png");

/// The path as one quoted argument of an `Exec=` line (Desktop Entry Specification: quoting,
/// then the general string escape for backslashes, and `%` doubled). None for a path that
/// cannot be written there safely.
fn exec_argument(path: &str) -> Option<String> {
    if path.chars().any(char::is_control) {
        return None;
    }
    let mut quoted = String::from("\"");
    for c in path.chars() {
        if matches!(c, '"' | '`' | '$' | '\\') {
            quoted.push('\\');
        }
        if c == '%' {
            quoted.push('%');
        }
        quoted.push(c);
    }
    quoted.push('"');
    Some(quoted.replace('\\', "\\\\"))
}

fn entry_text(program: &str) -> Option<String> {
    let program = exec_argument(program)?;
    Some(format!(
        "[Desktop Entry]\nType=Application\nName=ScaleNote\nComment=A local-first markdown note app\n\
Exec={program} %F\nIcon=scalenote-appimage\nTerminal=false\nCategories=Office;\nStartupWMClass=scalenote\n\
MimeType=image/png;image/jpeg;image/gif;image/webp;application/pdf;text/markdown;text/x-markdown;\n"
    ))
}

/// Writes a temporary file and renames it, so a half-written entry is never left behind.
fn write(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    if let Some(folder) = path.parent() {
        std::fs::create_dir_all(folder)?;
    }
    let temporary = path.with_extension("tmp");
    std::fs::write(&temporary, bytes)?;
    std::fs::rename(&temporary, path)
}

fn add(data: &Path, program: &str) -> std::io::Result<()> {
    let text = entry_text(program)
        .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidInput, "unusable path"))?;
    write(&data.join(ICON), ICON_BYTES)?;
    write(&data.join(ENTRY), text.as_bytes())
}

fn remove(data: &Path) -> std::io::Result<()> {
    for name in [ENTRY, ICON] {
        match std::fs::remove_file(data.join(name)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error),
            _ => {}
        }
    }
    Ok(())
}

/// The AppImage this program runs from and the person's data folder; None for any other copy.
fn places() -> Option<(String, PathBuf)> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    let program = std::env::var("APPIMAGE").ok().filter(|p| Path::new(p).is_absolute())?;
    let data = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/share")))?;
    Some((program, data))
}

/// At start: an entry that exists is written again with where the file is now.
pub fn refresh() {
    let Some((program, data)) = places() else { return };
    if data.join(ENTRY).exists() {
        if let Err(error) = add(&data, &program) {
            eprintln!("the app menu entry could not be updated: {error}");
        }
    }
}

/// "none" (not an AppImage), "on" or "off".
#[tauri::command]
pub fn appmenu_status() -> &'static str {
    match places() {
        None => "none",
        Some((_, data)) if data.join(ENTRY).exists() => "on",
        Some(_) => "off",
    }
}

/// Adds or removes the entry and answers the new status.
#[tauri::command]
pub fn appmenu_set(enabled: bool) -> Result<&'static str, String> {
    let (program, data) = places().ok_or_else(|| "unsupported".to_string())?;
    let done = if enabled { add(&data, &program) } else { remove(&data) };
    done.map_err(|error| {
        eprintln!("the app menu entry could not be changed: {error}");
        "io".to_string()
    })?;
    Ok(appmenu_status())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_stays_one_argument() {
        assert_eq!(exec_argument("/home/alice/My Apps/S.AppImage").unwrap(), "\"/home/alice/My Apps/S.AppImage\"");
        assert_eq!(exec_argument("/a/$x 100%").unwrap(), "\"/a/\\\\$x 100%%\"");
        assert!(exec_argument("/a\nExec=evil").is_none());
    }

    #[test]
    fn adding_and_removing_leaves_nothing_behind() {
        let data = std::env::temp_dir().join(format!("scalenote-appmenu-{}", std::process::id()));
        add(&data, "/home/alice/ScaleNote.AppImage").unwrap();
        let text = std::fs::read_to_string(data.join(ENTRY)).unwrap();
        assert!(text.contains("Exec=\"/home/alice/ScaleNote.AppImage\" %F\n"));
        assert!(data.join(ICON).exists());
        remove(&data).unwrap();
        remove(&data).unwrap();
        assert!(!data.join(ENTRY).exists() && !data.join(ICON).exists());
        std::fs::remove_dir_all(&data).unwrap();
    }
}
