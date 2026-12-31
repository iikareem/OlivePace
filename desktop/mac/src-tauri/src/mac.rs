use crate::{dashboard, menu, panel, popup, sleep, status_item, window, HostResult};
use popup::PopupItem;
use serde::{Deserialize, Serialize};
use std::sync::Mutex;
use tauri::{AppHandle, LogicalPosition, Manager, State, Theme, WebviewWindow};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MacSettings {
    pub save_memory: bool,
    pub menu_time: bool,
    pub add: String,
    // The leaf in the menu bar, with or without the time beside it.
    pub item: bool,
    pub panel: String,
}

impl Default for MacSettings {
    fn default() -> Self {
        Self {
            save_memory: true,
            menu_time: true,
            add: String::new(),
            item: true,
            panel: "day".into(),
        }
    }
}

#[derive(Default)]
pub struct MacHost {
    pub settings: Mutex<MacSettings>,
    pub menu: Mutex<menu::MenuState>,
    pub popups: popup::Popups,
    pub status: status_item::Status,
    pub panel: Mutex<panel::Panel>,
    pub floating: Mutex<Option<LogicalPosition<f64>>>,
    pub sleep: Mutex<sleep::Sleep>,
}

pub fn valid_shortcut(key: &str) -> bool {
    if key.is_empty() {
        return true;
    }
    let Some((modifiers, letter)) = key.rsplit_once('+') else {
        return false;
    };
    if letter.len() != 1 {
        return false;
    }
    let byte = letter.as_bytes()[0];
    if !(byte.is_ascii_uppercase() || byte.is_ascii_digit()) {
        return false;
    }
    let parts: Vec<_> = modifiers.split('+').collect();
    if parts.len() < 2 {
        return false;
    }
    let allowed = ["Control", "Alt", "Shift", "Command"];
    let mut seen = Vec::new();
    for part in parts {
        if !allowed.contains(&part) || seen.contains(&part) {
            return false;
        }
        seen.push(part);
    }
    true
}

fn valid_panel(style: &str) -> bool {
    matches!(style, "day" | "calm" | "scenery" | "dial" | "mini")
}

impl MacSettings {
    fn read(text: &str) -> Self {
        let mut lines = text.lines();
        let mut next = || lines.next();
        let (save_memory, menu_time) = (next() != Some("0"), next() != Some("0"));
        let add = next().filter(|key| valid_shortcut(key)).unwrap_or("");
        let item = next() != Some("0");
        Self {
            save_memory,
            menu_time,
            add: add.into(),
            item,
            panel: next().filter(|s| valid_panel(s)).unwrap_or("day").into(),
        }
    }

    fn write(&self) -> String {
        format!(
            "{}\n{}\n{}\n{}\n{}\n",
            u8::from(self.save_memory),
            u8::from(self.menu_time),
            self.add,
            u8::from(self.item),
            self.panel
        )
    }
}

fn settings_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    let dir = app.path().app_config_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join("mac-settings"))
}

pub fn setup(app: &AppHandle) -> tauri::Result<()> {
    let saved = settings_path(app).and_then(|path| std::fs::read_to_string(path).ok());
    app.manage(MacHost {
        settings: Mutex::new(
            saved.map_or_else(MacSettings::default, |text| MacSettings::read(&text)),
        ),
        ..MacHost::default()
    });
    window::open(app, "", true)?;
    status_item::open(app)?;
    menu::apply(app, &menu::MenuState::default())
}

pub fn on_menu(app: &AppHandle, id: &str) {
    if app.state::<MacHost>().popups.choose(id) {
        return;
    }
    match id {
        "quit" => {
            window::save_now(app);
            crate::request_exit(app);
        }
        "open" => crate::restore(app),
        "close" => close_front(app),
        _ => {
            if menu::shows_window(id) {
                crate::restore(app);
            }
            sleep::send(app, sleep::Action::Menu(id.into()));
        }
    }
}

// ⌘W closes whichever of our windows has the keyboard.
fn close_front(app: &AppHandle) {
    let front = |label| {
        app.get_webview_window(label)
            .filter(|window| window.is_focused().unwrap_or(false))
    };
    if front(panel::LABEL).is_some() {
        panel::close(app, true);
    } else if let Some(timer) = front("timer") {
        let _ = timer.destroy();
    } else if let Some(window) = app.get_webview_window("main") {
        let _ = window.hide();
        crate::closed(app);
    }
}

pub fn add_key(app: &AppHandle) -> HostResult<String> {
    app.state::<MacHost>()
        .settings
        .lock()
        .map(|settings| settings.add.clone())
        .map_err(|_| "Settings busy")
}

// Async, so it runs on a worker: a plain command would hold the main thread, which
// has to deliver the choice this waits for.
#[tauri::command(async)]
pub fn mac_popup(window: WebviewWindow, items: Vec<PopupItem>) -> HostResult<Option<String>> {
    dashboard(&window)?;
    popup::check_items(&items)?;
    popup::show(&window, items)
}

#[tauri::command]
pub fn mac_menu(window: WebviewWindow, state: menu::MenuState) -> HostResult<()> {
    dashboard(&window)?;
    if state.locale.len() > 12 || state.page.len() > 20 || state.clock.len() > 12 {
        return Err("Invalid menu");
    }
    let host = window.state::<MacHost>();
    let mut current = host.menu.lock().map_err(|_| "Menu busy")?;
    if current.locale != state.locale {
        status_item::menu(window.app_handle(), state.locale == "ar-EG")
            .map_err(|_| "Menu unavailable")?;
    }
    if !current.looks_like(&state) {
        menu::apply(window.app_handle(), &state).map_err(|_| "Menu unavailable")?;
    }
    *current = state;
    Ok(())
}

// None follows the system.
fn window_theme(theme: &str) -> HostResult<Option<Theme>> {
    match theme {
        "system" => Ok(None),
        "light" => Ok(Some(Theme::Light)),
        "dark" => Ok(Some(Theme::Dark)),
        _ => Err("Invalid theme"),
    }
}

#[tauri::command]
pub fn mac_theme(window: WebviewWindow, theme: String) -> HostResult<()> {
    dashboard(&window)?;
    window
        .set_theme(window_theme(&theme)?)
        .map_err(|_| "Theme unavailable")
}

#[tauri::command]
pub fn mac_timer(window: WebviewWindow, value: status_item::Reading) -> HostResult<()> {
    dashboard(&window)?;
    value.check()?;
    window.state::<MacHost>().status.set(value);
    Ok(())
}

// Async like every command that registers shortcuts.
#[tauri::command(async)]
pub fn mac_record(window: WebviewWindow, on: bool) -> HostResult<()> {
    dashboard(&window)?;
    crate::record(window.app_handle(), on)
}

#[tauri::command]
pub fn mac_settings(window: WebviewWindow, state: State<MacHost>) -> HostResult<MacSettings> {
    dashboard(&window)?;
    state
        .settings
        .lock()
        .map(|value| value.clone())
        .map_err(|_| "Settings busy")
}

#[tauri::command(async)]
pub fn mac_configure(
    window: WebviewWindow,
    next: MacSettings,
    state: State<MacHost>,
) -> HostResult<MacSettings> {
    dashboard(&window)?;
    if !valid_shortcut(&next.add) || !valid_panel(&next.panel) {
        return Err("Invalid settings");
    }
    let app = window.app_handle();
    let old = add_key(app)?;
    if next.add != old {
        crate::rebind(app, &next.add, &old)?;
    }
    let saved = settings_path(app).and_then(|path| std::fs::write(path, next.write()).ok());
    if saved.is_none() {
        let _ = crate::rebind(app, &old, &next.add);
        return Err("Settings not saved");
    }
    *state.settings.lock().map_err(|_| "Settings busy")? = next.clone();
    state.status.redraw();
    sleep::changed(app);
    Ok(next)
}

// Sample data. The shipped app has neither the command nor the data.
#[cfg(any(debug_assertions, feature = "sample"))]
#[tauri::command]
pub fn mac_fixture(window: WebviewWindow, locale: String) -> HostResult<&'static str> {
    dashboard(&window)?;
    match locale.as_str() {
        "en" => Ok(include_str!("../../dist/fixture-en.json")),
        "ar-EG" => Ok(include_str!("../../dist/fixture-ar.json")),
        _ => Err("Invalid locale"),
    }
}

#[cfg(test)]
mod tests {
    use super::{valid_shortcut, window_theme, MacSettings};
    use tauri::Theme;

    #[test]
    fn panel_style_files() {
        for style in ["day", "calm", "scenery", "dial", "mini"] {
            let settings = MacSettings::read(&format!("0\n1\n\n0\n{style}\n"));
            assert_eq!(settings.panel, style);
            assert_eq!(MacSettings::read(&settings.write()), settings);
        }
        for file in ["0\n1\n\n0\n", "0\n1\n\n0\nunknown\n"] {
            let settings = MacSettings::read(file);
            assert_eq!(settings.panel, "day");
            assert!(!settings.item && !settings.save_memory);
        }
    }

    #[test]
    fn keeps_settings_across_launches() {
        for settings in [
            MacSettings::default(),
            MacSettings {
                save_memory: false,
                menu_time: true,
                add: "Control+Alt+N".into(),
                item: false,
                ..MacSettings::default()
            },
            MacSettings {
                save_memory: true,
                menu_time: false,
                add: String::new(),
                item: true,
                ..MacSettings::default()
            },
        ] {
            assert_eq!(MacSettings::read(&settings.write()), settings);
        }
        assert_eq!(MacSettings::read(""), MacSettings::default());
        assert_eq!(MacSettings::read("1\n1\nnonsense"), MacSettings::default());
        // Written before the menu bar item could be hidden.
        assert_eq!(MacSettings::read("1\n1\n\n"), MacSettings::default());
    }

    #[test]
    fn themes_the_window_like_the_page() {
        assert_eq!(window_theme("light"), Ok(Some(Theme::Light)));
        assert_eq!(window_theme("dark"), Ok(Some(Theme::Dark)));
        assert_eq!(window_theme("system"), Ok(None));
        assert!(window_theme("sepia").is_err());
    }

    #[test]
    fn accepts_two_modifiers_and_a_key() {
        assert!(valid_shortcut("Control+Alt+Command+P"));
        assert!(valid_shortcut("Control+Shift+1"));
        assert!(valid_shortcut("Alt+Command+Z"));
        assert!(valid_shortcut(""));
    }

    #[test]
    fn rejects_a_single_modifier_or_bare_key() {
        assert!(!valid_shortcut("Command+P"));
        assert!(!valid_shortcut("Control+P"));
        assert!(!valid_shortcut("P"));
        assert!(!valid_shortcut("Control+Alt+Command"));
        assert!(!valid_shortcut("Control+Control+P"));
        assert!(!valid_shortcut("Control+Alt+p"));
    }
}
