use crate::{dashboard, HostResult};
use keyring::{Entry, Error};
use std::sync::Mutex;
use tauri::WebviewWindow;

// Windows Credential Manager limits a single binary credential to 2560 bytes.
// Flip the manifest only after all new pieces have reached the OS credential store.
const PART: usize = 2048;
const LIMIT: usize = 32;
static ACCESS: Mutex<()> = Mutex::new(());

fn entry(key: &str, suffix: &str) -> HostResult<Entry> {
    if !key.starts_with("sb-")
        || !key.contains("-auth-token")
        || key.len() > 140
        || !key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err("Unsupported session key");
    }
    Entry::new("app.olivepace.desktop", &format!("{key}:{suffix}"))
        .map_err(|_| "Key store unavailable")
}

fn manifest(key: &str) -> HostResult<Option<(u8, usize)>> {
    match entry(key, "index")?.get_secret() {
        Err(Error::NoEntry) => Ok(None),
        Ok(bytes) if bytes.len() == 2 && bytes[0] <= 1 && (1..=LIMIT as u8).contains(&bytes[1]) => {
            Ok(Some((bytes[0], bytes[1] as usize)))
        }
        _ => Err("Unlock the key store"),
    }
}

fn erase(key: &str, slot: u8, count: usize) -> HostResult<()> {
    for index in 0..count {
        match entry(key, &format!("{slot}-{index}"))?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => (),
            Err(_) => return Err("Could not clear credential"),
        }
    }
    Ok(())
}

#[tauri::command]
pub fn read_session(window: WebviewWindow, key: String) -> HostResult<Option<String>> {
    dashboard(&window)?;
    let _lock = ACCESS.lock().map_err(|_| "Key store busy")?;
    let Some((slot, count)) = manifest(&key)? else {
        return Ok(None);
    };
    let mut record = Vec::new();
    for index in 0..count {
        record.extend(
            entry(&key, &format!("{slot}-{index}"))?
                .get_secret()
                .map_err(|_| "Cannot read credential")?,
        );
    }
    String::from_utf8(record)
        .map(Some)
        .map_err(|_| "Invalid session")
}

#[tauri::command]
pub fn write_session(window: WebviewWindow, key: String, value: Option<String>) -> HostResult<()> {
    dashboard(&window)?;
    let _lock = ACCESS.lock().map_err(|_| "Key store busy")?;
    let previous = manifest(&key)?;
    let marker = entry(&key, "index")?;
    if let Some(text) = value {
        if text.is_empty() || text.len() > PART * LIMIT {
            return Err("Unsupported credential size");
        }
        let slot = previous.map_or(0, |(old, _)| 1 - old);
        let pieces = text.as_bytes().chunks(PART);
        let count = pieces.len();
        for (index, bytes) in pieces.enumerate() {
            if entry(&key, &format!("{slot}-{index}"))?
                .set_secret(bytes)
                .is_err()
            {
                let _ = erase(&key, slot, index);
                return Err("Cannot store credential");
            }
        }
        if marker.set_secret(&[slot, count as u8]).is_err() {
            let _ = erase(&key, slot, count);
            return Err("Cannot persist session");
        }
    } else if previous.is_some() {
        marker
            .delete_credential()
            .map_err(|_| "Cannot clear session")?;
    }
    if let Some((slot, count)) = previous {
        erase(&key, slot, count)?;
    }
    Ok(())
}
