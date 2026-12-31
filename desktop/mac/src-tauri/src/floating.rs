use crate::{dashboard, mac::MacHost, panel, sleep, HostResult};
use tauri::{
    webview::NewWindowResponse, AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl,
    WebviewWindow, WebviewWindowBuilder, Window,
};

pub const LABEL: &str = "timer";

fn size(display: &str) -> HostResult<(f64, f64)> {
    match display {
        "minimal" => Ok((190., 60.)),
        "compact" => Ok((284., 92.)),
        "expanded" => Ok((330., 192.)),
        _ => Err("Invalid display"),
    }
}

fn radius(display: &str) -> f64 {
    if display == "minimal" {
        16.
    } else {
        14.
    }
}

// Where it was left, or below the menu bar at the far side of the main display.
fn place(app: &AppHandle, width: f64) -> LogicalPosition<f64> {
    let left = app
        .state::<MacHost>()
        .floating
        .lock()
        .ok()
        .and_then(|at| *at);
    if let Some(at) = left.filter(|at| on_screen(app, *at)) {
        return at;
    }
    let Some(monitor) = app.primary_monitor().ok().flatten() else {
        return LogicalPosition::new(40., 60.);
    };
    let scale = monitor.scale_factor();
    let x = (f64::from(monitor.position().x) + f64::from(monitor.size().width)) / scale;
    LogicalPosition::new(
        x - width - 24.,
        f64::from(monitor.position().y) / scale + 60.,
    )
}

fn on_screen(app: &AppHandle, at: LogicalPosition<f64>) -> bool {
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .any(|monitor| {
            let scale = monitor.scale_factor();
            let (x, y) = (
                f64::from(monitor.position().x) / scale,
                f64::from(monitor.position().y) / scale,
            );
            let (w, h) = (
                f64::from(monitor.size().width) / scale,
                f64::from(monitor.size().height) / scale,
            );
            at.x >= x - 100. && at.x < x + w - 60. && at.y >= y && at.y < y + h - 40.
        })
}

pub fn moved(window: &Window) {
    let Ok(position) = window.outer_position() else {
        return;
    };
    let at = position.to_logical(window.scale_factor().unwrap_or(1.0));
    if let Ok(mut left) = window.state::<MacHost>().floating.lock() {
        *left = Some(at);
    }
}

#[tauri::command]
pub async fn open_timer(
    window: WebviewWindow,
    display: String,
    resize_only: bool,
) -> HostResult<()> {
    dashboard(&window)?;
    let (width, height) = size(&display)?;
    let app = window.app_handle();
    if let Some(timer) = app.get_webview_window(LABEL) {
        timer
            .set_size(LogicalSize::new(width, height))
            .and_then(|()| timer.set_effects(panel::glass(radius(&display))))
            .map_err(|_| "Cannot resize")?;
        if !resize_only {
            let _ = timer.show();
        }
    } else if !resize_only {
        let at = place(app, width);
        // Shown without taking the keyboard from the app in front.
        WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("floating.html".into()))
            .title("OlivePace")
            .inner_size(width, height)
            .position(at.x, at.y)
            .focused(false)
            .decorations(false)
            .resizable(false)
            .transparent(true)
            .shadow(true)
            .effects(panel::glass(radius(&display)))
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .skip_taskbar(true)
            .accept_first_mouse(true)
            .devtools(false)
            .on_navigation(|url| crate::local_page(url, "/floating.html"))
            .on_new_window(|_, _| NewWindowResponse::Deny)
            .build()
            .map_err(|_| "Timer window unavailable")?;
        sleep::changed(app);
    }
    Ok(())
}

#[tauri::command]
pub fn close_timer(window: WebviewWindow) -> HostResult<()> {
    dashboard(&window)?;
    if let Some(timer) = window.get_webview_window(LABEL) {
        let _ = timer.destroy();
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::size;

    #[test]
    fn knows_three_sizes() {
        assert_eq!(size("minimal"), Ok((190., 60.)));
        assert_eq!(size("compact"), Ok((284., 92.)));
        assert_eq!(size("expanded"), Ok((330., 192.)));
        assert!(size("huge").is_err());
    }
}
