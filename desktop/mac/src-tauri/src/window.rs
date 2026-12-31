use std::fs;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::thread;
use std::time::Duration;
use tauri::utils::config::BackgroundThrottlingPolicy;
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    utils::config::WindowEffectsConfig, window::Effect, AppHandle, LogicalPosition, Manager,
    TitleBarStyle, WebviewUrl, WebviewWindowBuilder, Window,
};

const SETTLED: Duration = Duration::from_millis(280);
static MOVES: AtomicU64 = AtomicU64::new(0);
static WAITING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub w: u32,
    pub h: u32,
}

fn overlap(a: Area, b: Area) -> Option<(u32, u32)> {
    let x0 = a.x.max(b.x);
    let y0 = a.y.max(b.y);
    let x1 = (a.x + a.w as i32).min(b.x + b.w as i32);
    let y1 = (a.y + a.h as i32).min(b.y + b.h as i32);
    if x1 <= x0 || y1 <= y0 {
        return None;
    }
    Some(((x1 - x0) as u32, (y1 - y0) as u32))
}

fn title_bar(saved: Area) -> Area {
    Area {
        x: saved.x,
        y: saved.y,
        w: saved.w,
        h: 28.min(saved.h),
    }
}

fn reachable(saved: Area, screen: Area) -> bool {
    overlap(title_bar(saved), screen).is_some_and(|(w, h)| w >= 80 && h >= 28)
}

pub fn place(saved: Area, screens: &[Area]) -> Area {
    if screens
        .iter()
        .copied()
        .any(|screen| reachable(saved, screen))
    {
        return saved;
    }
    let Some(screen) = screens.first().copied() else {
        return saved;
    };
    let w = saved.w.min(screen.w).max(960.min(screen.w));
    let h = saved.h.min(screen.h).max(620.min(screen.h));
    Area {
        x: screen.x + ((screen.w.saturating_sub(w) / 2) as i32),
        y: screen.y + ((screen.h.saturating_sub(h) / 2) as i32),
        w,
        h,
    }
}

fn bounds_path(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join("mac-window"))
}

fn read_bounds(app: &AppHandle) -> Option<Area> {
    let text = fs::read_to_string(bounds_path(app)?).ok()?;
    let mut parts = text.split_whitespace();
    Some(Area {
        x: parts.next()?.parse().ok()?,
        y: parts.next()?.parse().ok()?,
        w: parts.next()?.parse().ok()?,
        h: parts.next()?.parse().ok()?,
    })
}

// One thread waits until no move has arrived for a moment, then saves once.
pub fn schedule_bounds(window: &Window) {
    MOVES.fetch_add(1, Ordering::SeqCst);
    if WAITING.swap(true, Ordering::SeqCst) {
        return;
    }
    let window = window.clone();
    thread::spawn(move || {
        settle(&MOVES, SETTLED);
        WAITING.store(false, Ordering::SeqCst);
        let app = window.app_handle().clone();
        let _ = app.run_on_main_thread(move || save_bounds(&window));
    });
}

fn settle(moves: &AtomicU64, quiet: Duration) {
    loop {
        let seen = moves.load(Ordering::SeqCst);
        thread::sleep(quiet);
        if moves.load(Ordering::SeqCst) == seen {
            return;
        }
    }
}

pub fn save_now(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        save_bounds(&window.as_ref().window());
    }
}

pub fn save_bounds(window: &Window) {
    if window.is_fullscreen().unwrap_or(false) || window.is_minimized().unwrap_or(false) {
        return;
    }
    let Ok(position) = window.outer_position() else {
        return;
    };
    let Ok(size) = window.inner_size() else {
        return;
    };
    let scale = window.scale_factor().unwrap_or(1.0);
    let area = Area {
        x: (position.x as f64 / scale).round() as i32,
        y: (position.y as f64 / scale).round() as i32,
        w: (size.width as f64 / scale).round() as u32,
        h: (size.height as f64 / scale).round() as u32,
    };
    if let Some(path) = bounds_path(window.app_handle()) {
        let _ = fs::create_dir_all(path.parent().unwrap_or(path.as_path()));
        let _ = fs::write(path, format!("{} {} {} {}", area.x, area.y, area.w, area.h));
    }
}

fn screens(app: &AppHandle) -> Vec<Area> {
    app.available_monitors()
        .unwrap_or_default()
        .into_iter()
        .map(|monitor| {
            let scale = monitor.scale_factor();
            let pos = monitor.position();
            let size = monitor.size();
            Area {
                x: (pos.x as f64 / scale).round() as i32,
                y: (pos.y as f64 / scale).round() as i32,
                w: (size.width as f64 / scale).round() as u32,
                h: (size.height as f64 / scale).round() as u32,
            }
        })
        .collect()
}

// "page" is the part after the #, empty for the page a launch begins with.
pub fn open(app: &AppHandle, page: &str, visible: bool) -> tauri::Result<()> {
    let saved = read_bounds(app).unwrap_or(Area {
        x: 80,
        y: 60,
        w: 1180,
        h: 760,
    });
    let placed = place(saved, &screens(app));
    let url = if page.is_empty() {
        "index.html".into()
    } else {
        format!("index.html#{page}")
    };
    WebviewWindowBuilder::new(app, "main", WebviewUrl::App(url.into()))
        .title("OlivePace")
        .visible(visible)
        .focused(visible && crate::sleep::takes_focus())
        .inner_size(placed.w as f64, placed.h as f64)
        .min_inner_size(960., 620.)
        .position(placed.x as f64, placed.y as f64)
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
        // The y inset moves the lights with it; 28pt places their top edge at 19pt.
        .traffic_light_position(LogicalPosition::new(19.0, 28.0))
        .transparent(true)
        .effects(WindowEffectsConfig {
            effects: vec![Effect::Sidebar],
            state: None,
            radius: None,
            color: None,
            interactive: false,
        })
        .devtools(false)
        .disable_drag_drop_handler()
        .background_throttling(BackgroundThrottlingPolicy::Disabled)
        .on_page_load(|window, page| {
            if page.event() == PageLoadEvent::Started {
                crate::stop_recording(window.app_handle());
                crate::sleep::gone(window.app_handle());
            }
        })
        .on_navigation(|url| crate::local_page(url, "/index.html"))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{place, settle, Area};
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Arc;
    use std::thread;
    use std::time::{Duration, Instant};

    #[test]
    fn waits_until_movement_settles() {
        let moves = Arc::new(AtomicU64::new(0));
        let dragging = moves.clone();
        let started = Instant::now();
        let drag = thread::spawn(move || {
            for _ in 0..10 {
                dragging.fetch_add(1, Ordering::SeqCst);
                thread::sleep(Duration::from_millis(10));
            }
        });
        settle(&moves, Duration::from_millis(60));
        assert!(started.elapsed() >= Duration::from_millis(150));
        assert_eq!(moves.load(Ordering::SeqCst), 10);
        drag.join().unwrap();
    }

    fn area(x: i32, y: i32, w: u32, h: u32) -> Area {
        Area { x, y, w, h }
    }

    #[test]
    fn keeps_a_window_that_still_meets_a_screen() {
        let screens = [area(0, 0, 1440, 900)];
        let saved = area(80, 60, 1180, 760);
        assert_eq!(place(saved, &screens), saved);
        let edge = area(1360, 20, 1180, 760);
        assert_eq!(place(edge, &screens), edge);
        let thin = area(1400, 20, 1180, 760);
        assert_ne!(place(thin, &screens), thin);
        let sunk = area(80, 872, 1180, 760);
        assert_eq!(place(sunk, &screens), sunk);
        let sunk = area(80, 873, 1180, 760);
        assert_ne!(place(sunk, &screens), sunk);
    }

    #[test]
    fn brings_a_window_back_when_its_display_is_gone() {
        let screens = [area(0, 0, 1440, 900)];
        let lost = area(2000, 40, 1180, 760);
        let placed = place(lost, &screens);
        assert!(placed.x >= 0 && placed.y >= 0);
        assert!(placed.x + placed.w as i32 <= 1440);
        assert!(placed.y + 32 <= 900);
        assert_eq!(placed.w, 1180);
        assert_eq!(placed.h, 760);
    }
}
