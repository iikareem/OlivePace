use crate::{dashboard, HostResult};
use std::path::PathBuf;
use std::sync::mpsc::channel;
use tauri::{Manager, WebviewWindow};

// What a backup may weigh when it is read back in, see use-restore.ts.
const LARGEST: usize = 20 * 1024 * 1024;

fn check(name: &str, contents: &str) -> HostResult<()> {
    let plain = name
        .bytes()
        .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || b"-.".contains(&byte));
    let known = name.ends_with(".json") || name.ends_with(".csv");
    if !plain || !known || name.starts_with('.') || name.len() > 120 {
        return Err("Invalid export");
    }
    if contents.len() > LARGEST {
        return Err("Export too large");
    }
    Ok(())
}

// Shows the save panel and writes only the file the person chose. False means they
// changed their mind. Async, because the panel needs the main thread while this waits.
#[tauri::command(async)]
pub fn mac_save(window: WebviewWindow, name: String, contents: String) -> HostResult<bool> {
    dashboard(&window)?;
    check(&name, &contents)?;
    let (send, chosen) = channel();
    window
        .app_handle()
        .run_on_main_thread(move || {
            let _ = send.send(panel::ask(&name));
        })
        .map_err(|_| "Save panel unavailable")?;
    let Some(path) = chosen.recv().map_err(|_| "Save panel unavailable")? else {
        return Ok(false);
    };
    write(path, &contents)
}

fn write(path: PathBuf, contents: &str) -> HostResult<bool> {
    std::fs::write(path, contents)
        .map(|()| true)
        .map_err(|_| "Not saved")
}

mod panel {
    use crate::objc::{class, message, sel, Id};
    use std::ffi::{c_char, CStr, CString, OsStr};
    use std::os::unix::ffi::OsStrExt;
    use std::path::PathBuf;
    use std::ptr::null_mut;

    const CHOSEN: isize = 1;

    unsafe fn string(text: &str) -> Id {
        let make: unsafe extern "C" fn(Id, Id, *const c_char) -> Id = message();
        CString::new(text).map_or(null_mut(), |text| {
            make(
                class(c"NSString"),
                sel(c"stringWithUTF8String:"),
                text.as_ptr(),
            )
        })
    }

    // Only from the main thread. The panel itself asks before replacing a file.
    pub fn ask(name: &str) -> Option<PathBuf> {
        unsafe {
            let get: unsafe extern "C" fn(Id, Id) -> Id = message();
            let set: unsafe extern "C" fn(Id, Id, Id) = message();
            let with: unsafe extern "C" fn(Id, Id, Id) -> Id = message();
            let run: unsafe extern "C" fn(Id, Id) -> isize = message();
            let panel = get(class(c"NSSavePanel"), sel(c"savePanel"));
            if panel.is_null() {
                return None;
            }
            // Keeps the ending, so that the file can be chosen again when restoring.
            let ending = string(name.rsplit('.').next().unwrap_or_default());
            let endings = with(class(c"NSArray"), sel(c"arrayWithObject:"), ending);
            set(panel, sel(c"setAllowedFileTypes:"), endings);
            set(panel, sel(c"setNameFieldStringValue:"), string(name));
            if run(panel, sel(c"runModal")) != CHOSEN {
                return None;
            }
            let url = get(panel, sel(c"URL"));
            if url.is_null() {
                return None;
            }
            let path: unsafe extern "C" fn(Id, Id) -> *const c_char = message();
            let path = path(url, sel(c"fileSystemRepresentation"));
            if path.is_null() {
                return None;
            }
            Some(OsStr::from_bytes(CStr::from_ptr(path).to_bytes()).into())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{check, write, LARGEST};

    #[test]
    fn exports_only_named_backups_and_histories() {
        for name in [
            "olivepace-2026-12-31.json",
            "olivepace-2026-12-31.csv",
            "olivepace-2026-12-31-before-restore.json",
        ] {
            assert_eq!(check(name, "{}"), Ok(()));
        }
        for name in [
            "../olivepace.json",
            "/tmp/olivepace.json",
            ".json",
            "olivepace.sh",
            "olivepace",
            "",
        ] {
            assert!(check(name, "{}").is_err(), "{name}");
        }
        assert!(check(&format!("{}.json", "a".repeat(120)), "").is_err());
        assert_eq!(check("a.json", &"a".repeat(LARGEST)), Ok(()));
        assert!(check("a.json", &"a".repeat(LARGEST + 1)).is_err());
    }

    #[test]
    fn says_when_the_file_was_not_written() {
        let dir = std::env::temp_dir().join(format!("olivepace-save-{}", uuid::Uuid::new_v4()));
        assert_eq!(write(dir.join("a.json"), "{}"), Err("Not saved"));
        std::fs::create_dir(&dir).unwrap();
        assert_eq!(write(dir.join("a.json"), "{}"), Ok(true));
        assert_eq!(std::fs::read_to_string(dir.join("a.json")).unwrap(), "{}");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
