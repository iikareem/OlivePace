mod floating;
mod mac;
mod menu;
mod oauth;
mod objc;
mod panel;
mod popup;
mod save;
mod sleep;
mod status_item;
mod vault;
mod window;

use serde::Deserialize;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};
use tauri::{AppHandle, Emitter, Manager, Url, WebviewWindow, WindowEvent};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_notification::{NotificationExt, PermissionState};

pub(crate) type HostResult<T> = Result<T, &'static str>;

#[derive(Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Options {
    // Sent by the shared settings. The Mac keeps the item in MacSettings.
    #[serde(rename = "tray")]
    _tray: bool,
    startup: bool,
    toggle: String,
    focus: String,
    floating: String,
}

#[derive(Default)]
struct Host {
    options: Mutex<Options>,
    // A new shortcut is being recorded in Settings.
    recording: AtomicBool,
    quitting: AtomicBool,
}

pub(crate) fn local_page(url: &Url, file: &str) -> bool {
    let local = matches!(
        (url.scheme(), url.host_str()),
        ("tauri", Some("localhost")) | ("http" | "https", Some("tauri.localhost"))
    );
    local
        && url.port().is_none()
        && url.query().is_none()
        && (url.path() == file || (file == "/index.html" && url.path() == "/"))
}

pub(crate) fn dashboard(window: &WebviewWindow) -> HostResult<()> {
    if window.label() != "main" {
        return Err("Dashboard only");
    }
    Ok(())
}

pub(crate) fn restore(app: &AppHandle) {
    sleep::show(app);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        if sleep::takes_focus() {
            let _ = window.set_focus();
        }
    }
    sleep::changed(app);
}

pub(crate) fn closed(app: &AppHandle) {
    stop_recording(app);
    sleep::closed(app);
}

pub(crate) fn request_exit(app: &AppHandle) {
    if app.state::<Host>().quitting.swap(true, Ordering::SeqCst) {
        return;
    }
    if app.get_webview_window("main").is_none() {
        // The page was unloaded, so there is nothing left to save.
        return app.exit(0);
    }
    let _ = app.emit_to("main", "prepare-quit", ());
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(3));
        app.exit(0);
    });
}

#[tauri::command]
fn confirm_quit(window: WebviewWindow) -> HostResult<()> {
    dashboard(&window)?;
    if window.state::<Host>().quitting.load(Ordering::SeqCst) {
        window.app_handle().exit(0);
    }
    Ok(())
}

fn unique(options: &Options, add: &str) -> HostResult<()> {
    let keys: Vec<_> = [&options.toggle, &options.focus, &options.floating, add]
        .into_iter()
        .filter(|key| !key.is_empty())
        .collect();
    if keys.iter().any(|key| !mac::valid_shortcut(key)) {
        return Err("Unsupported shortcut");
    }
    if keys
        .iter()
        .enumerate()
        .any(|(index, key)| keys[..index].contains(key))
    {
        return Err("Shortcut used twice");
    }
    Ok(())
}

fn listen(app: &AppHandle, name: &'static str, key: &str) -> HostResult<()> {
    if key.is_empty() {
        return Ok(());
    }
    app.global_shortcut()
        .on_shortcut(key, move |app, _, event| {
            if event.state != ShortcutState::Pressed
                || app.state::<Host>().recording.load(Ordering::SeqCst)
            {
                return;
            }
            if name == "add" {
                let _ = panel::open(app, None, true);
                return;
            }
            if name == "focus" {
                restore(app);
            }
            sleep::send(app, sleep::Action::Shortcut(name.into()));
        })
        .map_err(|_| "Shortcut unavailable")
}

fn bind(app: &AppHandle, options: &Options, add: &str) -> HostResult<()> {
    unique(options, add)?;
    app.global_shortcut()
        .unregister_all()
        .map_err(|_| "Cannot release shortcuts")?;
    for (name, key) in [
        ("toggle", &options.toggle),
        ("focus", &options.focus),
        ("floating", &options.floating),
    ] {
        listen(app, name, key)?;
    }
    // Kept apart, so another app taking this one does not cost the other three.
    let _ = listen(app, "add", add);
    Ok(())
}

// Lets go of every shortcut while a new one is recorded, so its keys reach the page and
// start nothing, and takes them back afterwards.
pub(crate) fn record(app: &AppHandle, on: bool) -> HostResult<()> {
    let state = app.state::<Host>();
    let options = state.options.lock().map_err(|_| "Settings busy")?;
    if state.recording.swap(on, Ordering::SeqCst) == on {
        return Ok(());
    }
    let keys = app.global_shortcut();
    keys.unregister_all()
        .map_err(|_| "Cannot release shortcuts")?;
    if on {
        return Ok(());
    }
    // Each on its own: another app may have taken one of them meanwhile.
    for (name, key) in [
        ("toggle", options.toggle.as_str()),
        ("focus", &options.focus),
        ("floating", &options.floating),
        ("add", &mac::add_key(app)?),
    ] {
        let _ = listen(app, name, key);
    }
    Ok(())
}

// The page that was recording is gone. Off the main thread, which registering waits for.
pub(crate) fn stop_recording(app: &AppHandle) {
    if app.state::<Host>().recording.load(Ordering::SeqCst) {
        let app = app.clone();
        std::thread::spawn(move || record(&app, false));
    }
}

// Gives "Add from anywhere" another key, or keeps the old one when the new one is taken.
pub(crate) fn rebind(app: &AppHandle, add: &str, old: &str) -> HostResult<()> {
    let state = app.state::<Host>();
    let options = state.options.lock().map_err(|_| "Settings busy")?;
    unique(&options, add)?;
    if !old.is_empty() {
        let _ = app.global_shortcut().unregister(old);
    }
    listen(app, "add", add).inspect_err(|_| {
        let _ = listen(app, "add", old);
    })
}

#[tauri::command]
async fn configure(window: WebviewWindow, options: Options, save: bool) -> HostResult<bool> {
    dashboard(&window)?;
    let app = window.app_handle();
    let state = app.state::<Host>();
    let mut old = state.options.lock().map_err(|_| "Settings busy")?;
    let launcher = app.autolaunch();
    let current = launcher.is_enabled().unwrap_or(false);
    let add = mac::add_key(app)?;
    let change = || -> HostResult<()> {
        bind(app, &options, &add)?;
        if save && options.startup != current {
            let result = if options.startup {
                launcher.enable()
            } else {
                launcher.disable()
            };
            result.map_err(|_| "Startup unavailable")?;
        }
        Ok(())
    };
    if let Err(reason) = change() {
        let _ = bind(app, &old, &add);
        return Err(reason);
    }
    *old = options;
    Ok(launcher.is_enabled().unwrap_or(current))
}

#[tauri::command]
fn request_alerts(window: WebviewWindow) -> HostResult<bool> {
    dashboard(&window)?;
    Ok(matches!(
        window.notification().request_permission(),
        Ok(PermissionState::Granted)
    ))
}

#[tauri::command]
fn notify(window: WebviewWindow, message: String) -> HostResult<()> {
    dashboard(&window)?;
    if message.len() > 120 {
        return Err("Invalid alert");
    }
    window
        .notification()
        .builder()
        .title("OlivePace")
        .body(message)
        .show()
        .map_err(|_| "Notification unavailable")
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| restore(app)))
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .manage(Host::default())
        .invoke_handler(tauri::generate_handler![
            configure,
            floating::open_timer,
            floating::close_timer,
            panel::companion_size,
            panel::companion_close,
            panel::companion_open,
            panel::companion_drag,
            panel::companion_popup,
            confirm_quit,
            request_alerts,
            notify,
            vault::read_session,
            vault::write_session,
            oauth::prepare_oauth,
            oauth::authorize,
            mac::mac_popup,
            mac::mac_menu,
            mac::mac_theme,
            mac::mac_timer,
            sleep::mac_idle,
            sleep::mac_ready,
            sleep::mac_refused,
            sleep::mac_sleep,
            sleep::companion_start,
            sleep::companion_hold,
            sleep::companion_draft,
            save::mac_save,
            mac::mac_record,
            mac::mac_settings,
            mac::mac_configure,
            #[cfg(any(debug_assertions, feature = "sample"))]
            mac::mac_fixture
        ])
        .setup(|app| {
            mac::setup(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| match (window.label(), event) {
            ("main", WindowEvent::CloseRequested { api, .. }) => {
                api.prevent_close();
                window::save_bounds(window);
                let _ = window.hide();
                closed(window.app_handle());
            }
            ("main", WindowEvent::Moved(_) | WindowEvent::Resized(_)) => {
                window::schedule_bounds(window)
            }
            // A click anywhere else closes the panel.
            (panel::LABEL, WindowEvent::Focused(false)) => panel::close(window.app_handle(), false),
            (floating::LABEL, WindowEvent::Moved(_)) => floating::moved(window),
            (_, WindowEvent::Destroyed) => sleep::changed(window.app_handle()),
            _ => (),
        })
        .on_menu_event(|app, event| mac::on_menu(app, event.id().as_ref()))
        .build(tauri::generate_context!())
        .expect("OlivePace desktop startup failed")
        .run(|app, event| match event {
            tauri::RunEvent::Reopen { .. } => restore(app),
            // Unloading the page closes the last window. Only quitting ends the app.
            tauri::RunEvent::ExitRequested {
                code: None, api, ..
            } => api.prevent_exit(),
            _ => (),
        });
}

#[cfg(test)]
mod tests {
    use super::{unique, Options};

    #[test]
    fn gives_every_shortcut_its_own_keys() {
        let options = Options {
            toggle: "Control+Alt+Command+P".into(),
            focus: "Control+Alt+F".into(),
            ..Options::default()
        };
        assert!(unique(&options, "").is_ok());
        assert!(unique(&options, "Control+Alt+Command+N").is_ok());
        assert!(unique(&options, "Control+Alt+F").is_err());
        assert!(unique(&options, "Command+N").is_err());
    }
}
