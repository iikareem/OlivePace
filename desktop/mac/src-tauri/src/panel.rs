use crate::{
    mac::MacHost,
    popup::{self, PopupItem},
    sleep, status_item, HostResult,
};
use std::time::{Duration, Instant};
use tauri::{
    utils::config::WindowEffectsConfig,
    webview::NewWindowResponse,
    window::{Effect, EffectState},
    AppHandle, LogicalPosition, LogicalSize, Manager, Rect, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};

pub const LABEL: &str = "panel";
const WIDTH: f64 = 312.0;
const MARGIN: f64 = 8.0;
const GAP: f64 = 6.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Screen {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub scale: f64,
}

// The item's place arrives in the pixels of the display it is on. Displays can differ
// in scale, so each one is tried with its own until the item really lies on it.
pub fn below(item: (f64, f64, f64, f64), screens: &[Screen]) -> (f64, f64) {
    let on = |screen: &&Screen| {
        let (x, y) = (
            (item.0 + item.2 / 2.0) / screen.scale,
            (item.1 + item.3 / 2.0) / screen.scale,
        );
        x >= screen.x && x < screen.x + screen.w && y >= screen.y && y < screen.y + screen.h
    };
    let Some(screen) = screens.iter().find(on) else {
        // An item hidden behind the notch or the edge still has a panel to show.
        return screens.first().map_or((MARGIN, MARGIN), |screen| {
            (
                screen.x + screen.w - WIDTH - MARGIN,
                screen.y + 24.0 + MARGIN,
            )
        });
    };
    let left = (item.0 + item.2 / 2.0) / screen.scale - WIDTH / 2.0;
    let most = screen.x + screen.w - WIDTH - MARGIN;
    (
        left.min(most).max(screen.x + MARGIN).round(),
        ((item.1 + item.3) / screen.scale + GAP).round(),
    )
}

// A click on the item while the panel is open takes the focus from the panel first,
// which closes it. The same click must not open it again.
#[derive(Default)]
pub struct Panel {
    at: (f64, f64),
    closed: Option<Instant>,
    closing: bool,
}

const SAME_CLICK: Duration = Duration::from_millis(250);

impl Panel {
    fn press(&mut self, open: bool, now: Instant) {
        self.closing = open
            || self
                .closed
                .is_some_and(|closed| now.duration_since(closed) < SAME_CLICK);
    }

    fn release(&mut self) -> bool {
        !std::mem::take(&mut self.closing)
    }
}

pub fn pressed(app: &AppHandle) {
    let open = app.get_webview_window(LABEL).is_some();
    if let Ok(mut panel) = app.state::<MacHost>().panel.lock() {
        panel.press(open, Instant::now());
    }
}

pub fn released(app: &AppHandle, rect: Rect) {
    let opens = app
        .state::<MacHost>()
        .panel
        .lock()
        .is_ok_and(|mut panel| panel.release());
    if opens {
        let _ = open(app, Some(rect), false);
    } else {
        close(app, true);
    }
}

pub fn closed(app: &AppHandle) {
    if let Ok(mut panel) = app.state::<MacHost>().panel.lock() {
        panel.closed = Some(Instant::now());
    }
    status_item::highlight(app, false);
}

// "back" hands the keyboard to the app that was in front, unless one of our windows shows.
pub fn close(app: &AppHandle, back: bool) {
    let Some(panel) = app.get_webview_window(LABEL) else {
        return;
    };
    let _ = panel.destroy();
    closed(app);
    let shows = |label| {
        app.get_webview_window(label)
            .is_some_and(|window| window.is_visible().unwrap_or(false))
    };
    if back && !shows("main") && !shows("timer") {
        let _ = app.hide();
    }
}

fn screens(app: &AppHandle) -> Vec<Screen> {
    let primary = app.primary_monitor().ok().flatten();
    let first = primary.as_ref().map(|monitor| *monitor.position());
    let mut monitors = app.available_monitors().unwrap_or_default();
    monitors.sort_by_key(|monitor| Some(*monitor.position()) != first);
    monitors
        .iter()
        .map(|monitor| {
            let scale = monitor.scale_factor();
            Screen {
                x: f64::from(monitor.position().x) / scale,
                y: f64::from(monitor.position().y) / scale,
                w: f64::from(monitor.size().width) / scale,
                h: f64::from(monitor.size().height) / scale,
                scale,
            }
        })
        .collect()
}

pub fn open(app: &AppHandle, rect: Option<Rect>, add: bool) -> tauri::Result<()> {
    if let Some(panel) = app.get_webview_window(LABEL) {
        if add {
            panel.eval("window.panelAdd = true; window.dispatchEvent(new Event('panel-add'))")?;
        }
        return panel.set_focus();
    }
    let item = rect
        .or_else(|| status_item::rect(app))
        .map_or((0.0, 0.0, 0.0, 0.0), |rect| {
            // Tauri passes the pixels on, so the scale has no effect here.
            let position = rect.position.to_physical::<f64>(1.0);
            let size = rect.size.to_physical::<f64>(1.0);
            (position.x, position.y, size.width, size.height)
        });
    let at = below(item, &screens(app));
    if let Ok(mut panel) = app.state::<MacHost>().panel.lock() {
        panel.at = at;
    }
    // Shown by companion_size, once the page knows how tall it is.
    let style = app
        .state::<MacHost>()
        .settings
        .lock()
        .map(|s| s.panel.clone())
        .unwrap_or_else(|_| "day".into());
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("panel.html".into()))
        .title("OlivePace")
        .inner_size(WIDTH, 200.0)
        .position(at.0, at.1)
        .visible(false)
        .decorations(false)
        .resizable(false)
        .transparent(true)
        .shadow(true)
        .effects(glass(14.0))
        .always_on_top(true)
        .visible_on_all_workspaces(true)
        .skip_taskbar(true)
        .accept_first_mouse(true)
        .devtools(false)
        .initialization_script(format!(
            "window.panelStyle = '{style}'; window.panelAdd = {add};"
        ))
        .on_navigation(|url| crate::local_page(url, "/panel.html"))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    sleep::wake(app);
    sleep::changed(app);
    Ok(())
}

pub fn glass(radius: f64) -> WindowEffectsConfig {
    WindowEffectsConfig {
        effects: vec![Effect::Popover],
        state: Some(EffectState::Active),
        radius: Some(radius),
        color: None,
        interactive: false,
    }
}

fn from(window: &WebviewWindow, labels: &[&str]) -> HostResult<()> {
    if labels.contains(&window.label()) {
        Ok(())
    } else {
        Err("Panel or timer only")
    }
}

#[tauri::command]
pub fn companion_size(window: WebviewWindow, height: f64) -> HostResult<()> {
    from(&window, &[LABEL])?;
    if !height.is_finite() || !(54.0..=640.0).contains(&height) {
        return Err("Invalid size");
    }
    let app = window.app_handle();
    let at = app
        .state::<MacHost>()
        .panel
        .lock()
        .map_err(|_| "Panel busy")?
        .at;
    window
        .set_size(LogicalSize::new(WIDTH, height.ceil()))
        .and_then(|()| window.set_position(LogicalPosition::new(at.0, at.1)))
        .map_err(|_| "Cannot resize")?;
    if !window.is_visible().unwrap_or(false) {
        window
            .show()
            .and_then(|()| window.set_focus())
            .map_err(|_| "Cannot open")?;
        status_item::highlight(app, true);
    }
    Ok(())
}

#[tauri::command]
pub fn companion_close(window: WebviewWindow) -> HostResult<()> {
    from(&window, &[LABEL, "timer"])?;
    if window.label() == LABEL {
        close(window.app_handle(), true);
        return Ok(());
    }
    window.destroy().map_err(|_| "Cannot close")
}

#[tauri::command]
pub fn companion_open(window: WebviewWindow) -> HostResult<()> {
    from(&window, &[LABEL, "timer"])?;
    let app = window.app_handle();
    crate::restore(app);
    close(app, false);
    Ok(())
}

#[tauri::command]
pub fn companion_drag(window: WebviewWindow) -> HostResult<()> {
    from(&window, &["timer"])?;
    window.start_dragging().map_err(|_| "Cannot move")
}

// Async for the same reason as mac_popup.
#[tauri::command(async)]
pub fn companion_popup(window: WebviewWindow, items: Vec<PopupItem>) -> HostResult<Option<String>> {
    from(&window, &["timer"])?;
    popup::check_items(&items)?;
    popup::show(&window, items)
}

#[cfg(test)]
mod tests {
    use super::{below, Panel, Screen};
    use std::time::{Duration, Instant};

    const LAPTOP: Screen = Screen {
        x: 0.0,
        y: 0.0,
        w: 1512.0,
        h: 982.0,
        scale: 2.0,
    };
    const BESIDE: Screen = Screen {
        x: 1512.0,
        y: -98.0,
        w: 1920.0,
        h: 1080.0,
        scale: 1.0,
    };

    #[test]
    fn opens_centred_below_the_item() {
        assert_eq!(below((2000.0, 0.0, 140.0, 74.0), &[LAPTOP]), (879.0, 43.0));
    }

    #[test]
    fn stays_on_the_display() {
        assert_eq!(
            below((2960.0, 0.0, 60.0, 74.0), &[LAPTOP]).0,
            1512.0 - 312.0 - 8.0
        );
        assert_eq!(below((0.0, 0.0, 60.0, 74.0), &[LAPTOP]).0, 8.0);
    }

    #[test]
    fn uses_the_scale_of_the_display_that_was_clicked() {
        let item = (3000.0, -98.0, 70.0, 24.0);
        for screens in [[LAPTOP, BESIDE], [BESIDE, LAPTOP]] {
            assert_eq!(below(item, &screens), (2879.0, -68.0));
        }
    }

    #[test]
    fn falls_back_to_the_corner_when_the_item_is_nowhere() {
        assert_eq!(below((-9000.0, 0.0, 60.0, 74.0), &[LAPTOP]), (1192.0, 32.0));
        assert_eq!(below((0.0, 0.0, 0.0, 0.0), &[]), (8.0, 8.0));
    }

    #[test]
    fn a_second_click_closes_and_does_not_reopen() {
        let start = Instant::now();
        let mut panel = Panel::default();
        panel.press(false, start);
        assert!(panel.release());
        panel.press(true, start);
        assert!(!panel.release());
        // The panel lost the focus to this very click and is already gone.
        panel.closed = Some(start);
        panel.press(false, start + Duration::from_millis(20));
        assert!(!panel.release());
        panel.press(false, start + Duration::from_secs(2));
        assert!(panel.release());
    }
}
