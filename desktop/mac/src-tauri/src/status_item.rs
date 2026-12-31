use crate::{mac::MacHost, panel, HostResult};
use serde::Deserialize;
use std::sync::{Condvar, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{
    image::Image,
    include_image,
    menu::MenuBuilder,
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager,
};

const LEAF: Image<'_> = include_image!("../dist/icons/menu.png");
const PAUSED: Image<'_> = include_image!("../dist/icons/menu-paused.png");
const ID: &str = "olivepace";

// One reading of the page's timer. The time after it is worked out here, so the
// menu bar keeps counting without hearing from the page every second.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reading {
    pub active: bool,
    pub running: bool,
    pub countdown: bool,
    pub ms: f64,
    pub at: f64,
    pub label: String,
}

impl Reading {
    pub fn check(&self) -> HostResult<()> {
        let sane = |value: f64| value.is_finite() && value >= 0.0;
        if !sane(self.ms) || self.ms > 1e12 || !sane(self.at) || self.label.chars().count() > 240 {
            return Err("Invalid timer");
        }
        Ok(())
    }

    fn shown(&self, now: f64) -> f64 {
        let passed = if self.running {
            (now - self.at).max(0.0)
        } else {
            0.0
        };
        if self.countdown {
            (self.ms - passed).max(0.0)
        } else {
            self.ms + passed
        }
    }

    // The same rounding as digits() in clock.ts.
    fn seconds(&self, now: f64) -> f64 {
        let seconds = self.shown(now) / 1000.0;
        if self.countdown {
            seconds.ceil()
        } else {
            seconds.floor()
        }
    }

    fn text(&self, now: f64) -> String {
        let seconds = self.seconds(now) as u64;
        let (hours, minutes, rest) = (seconds / 3600, seconds / 60 % 60, seconds % 60);
        if hours > 0 {
            format!("{hours:02}:{minutes:02}:{rest:02}")
        } else {
            format!("{minutes:02}:{rest:02}")
        }
    }

    // How long the text above stays right.
    fn holds(&self, now: f64) -> Option<Duration> {
        if !self.active || !self.running || (self.countdown && self.shown(now) <= 0.0) {
            return None;
        }
        let shown = self.shown(now);
        let ms = if self.countdown {
            shown - (self.seconds(now) - 1.0) * 1000.0
        } else {
            (self.seconds(now) + 1.0) * 1000.0 - shown
        };
        Some(Duration::from_millis(ms.max(0.0) as u64 + 1))
    }
}

#[derive(Default)]
struct Current {
    reading: Reading,
    // The page's corrected time ahead of this Mac's clock.
    offset: f64,
    // Settings changed, or a new reading arrived.
    changed: bool,
}

#[derive(Default)]
pub struct Status {
    current: Mutex<Current>,
    woken: Condvar,
}

fn clock() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0.0, |time| time.as_secs_f64() * 1000.0)
}

impl Status {
    fn lock(&self) -> MutexGuard<'_, Current> {
        self.current
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    }

    pub fn set(&self, reading: Reading) {
        let mut current = self.lock();
        current.offset = reading.at - clock();
        current.reading = reading;
        current.changed = true;
        self.woken.notify_all();
    }

    pub fn redraw(&self) {
        self.lock().changed = true;
        self.woken.notify_all();
    }
}

// Room for the pause mark and the digits, so the item stays put while it counts and
// when it is paused. AppKit sizes the idle leaf itself (NSVariableStatusItemLength).
fn item_length(title: Option<&str>) -> f64 {
    match title {
        None => -1.0,
        Some(time) if time.len() > "00:00".len() => 118.0,
        Some(_) => 92.0,
    }
}

// What the item shows at the moment.
#[derive(Default)]
struct Shown {
    title: Option<String>,
    paused: bool,
    label: String,
    hidden: bool,
}

fn draw(app: &AppHandle, reading: &Reading, now: f64, last: &mut Shown) {
    let Some(tray) = app.tray_by_id(ID) else {
        return;
    };
    let (time, hidden) = app
        .state::<MacHost>()
        .settings
        .lock()
        .map_or((true, false), |settings| {
            (settings.menu_time, !settings.item)
        });
    if last.hidden != hidden {
        let _ = tray.set_visible(!hidden);
        last.hidden = hidden;
        if !hidden {
            // It comes back as a new item with the same picture, name and menu.
            appkit::fixed_digits(&tray);
            last.title = None;
            let _ = tray.set_title(None::<&str>);
        }
    }
    if hidden {
        return;
    }
    let title = (reading.active && time).then(|| reading.text(now));
    let ended = reading.countdown && reading.shown(now) <= 0.0;
    let paused = reading.active && !reading.running && !ended;
    let label = if reading.active && !reading.label.is_empty() {
        reading.label.clone()
    } else {
        "OlivePace".into()
    };
    if last.paused != paused {
        let _ = tray.set_icon_templated(Some(if paused { PAUSED } else { LEAF }));
    }
    let length = item_length(title.as_deref());
    if item_length(last.title.as_deref()) != length {
        let _ = tray.with_inner_tray_icon(move |inner| {
            if let Some(item) = inner.ns_status_item() {
                item.setLength(length);
            }
        });
    }
    if last.title != title {
        // An empty title still takes its gap beside the icon, so it is removed instead.
        let _ = tray.set_title(title.as_deref());
    }
    if last.label != label {
        let _ = tray.set_tooltip(Some(&label));
    }
    *last = Shown {
        title,
        paused,
        label,
        hidden,
    };
}

pub fn open(app: &AppHandle) -> tauri::Result<()> {
    let tray = TrayIconBuilder::with_id(ID)
        .icon_templated(LEAF)
        .tooltip("OlivePace")
        .show_menu_on_left_click(false)
        .on_tray_icon_event(clicked)
        .build(app)?;
    appkit::fixed_digits(&tray);
    menu(app, false)?;
    let app = app.clone();
    thread::spawn(move || {
        let status = &app.state::<MacHost>().status;
        let mut last = Shown {
            label: "OlivePace".into(),
            ..Shown::default()
        };
        let mut current = status.lock();
        loop {
            current.changed = false;
            let (reading, now) = (current.reading.clone(), clock() + current.offset);
            // Drawing waits for the main thread, which may be handing in a new reading.
            drop(current);
            draw(&app, &reading, now, &mut last);
            current = status.lock();
            // Never longer than a second, so waking the Mac corrects the time at once.
            let wait = reading
                .holds(clock() + current.offset)
                .map(|holds| holds.min(Duration::from_secs(1)));
            while !current.changed {
                let Some(wait) = wait else {
                    current = status
                        .woken
                        .wait(current)
                        .unwrap_or_else(|error| error.into_inner());
                    continue;
                };
                let (next, reply) = status
                    .woken
                    .wait_timeout(current, wait)
                    .unwrap_or_else(|error| error.into_inner());
                current = next;
                if reply.timed_out() {
                    break;
                }
            }
        }
    });
    Ok(())
}

// Shown on a right click. The panel answers a left click.
pub fn menu(app: &AppHandle, arabic: bool) -> tauri::Result<()> {
    let t = |en, ar| if arabic { ar } else { en };
    let Some(tray) = app.tray_by_id(ID) else {
        return Ok(());
    };
    let menu = MenuBuilder::new(app)
        .text("open", t("Open OlivePace", "افتح أوليف بيس"))
        .text("float", t("Floating timer", "المؤقت العايم"))
        .separator()
        .text("quit", t("Quit OlivePace", "إنهاء أوليف بيس"))
        .build()?;
    tray.set_menu(Some(menu))
}

pub fn highlight(app: &AppHandle, on: bool) {
    if let Some(tray) = app.tray_by_id(ID) {
        appkit::highlight(&tray, on);
    }
}

pub fn rect(app: &AppHandle) -> Option<tauri::Rect> {
    app.tray_by_id(ID)?.rect().ok()?
}

fn clicked(tray: &TrayIcon, event: TrayIconEvent) {
    if let TrayIconEvent::Click {
        button: MouseButton::Left,
        button_state,
        rect,
        ..
    } = event
    {
        let app = tray.app_handle();
        match button_state {
            MouseButtonState::Down => panel::pressed(app),
            MouseButtonState::Up => panel::released(app, rect),
        }
    }
}

// Tauri has no setting for the font of the item or for keeping it highlighted. Both are
// public AppKit methods of NSStatusBarButton.
mod appkit {
    use crate::objc::{class, message, sel, Id};
    use tauri::tray::TrayIcon;

    // Runs on the main thread, where with_inner_tray_icon calls it.
    fn with_button(tray: &TrayIcon, act: impl FnOnce(Id) + Send + 'static) {
        let _ = tray.with_inner_tray_icon(move |inner| {
            let Some(item) = inner.ns_status_item() else {
                return;
            };
            let item = &**item as *const _ as Id;
            let get: unsafe extern "C" fn(Id, Id) -> Id = unsafe { message() };
            let button = unsafe { get(item, sel(c"button")) };
            if !button.is_null() {
                act(button);
            }
        });
    }

    // All digits get one width, so the item does not move as the time counts.
    pub fn fixed_digits(tray: &TrayIcon) {
        with_button(tray, |button| unsafe {
            let make: unsafe extern "C" fn(Id, Id, f64, f64) -> Id = message();
            let set: unsafe extern "C" fn(Id, Id, Id) = message();
            let regular = 0.0;
            let font = make(
                class(c"NSFont"),
                sel(c"monospacedDigitSystemFontOfSize:weight:"),
                13.0,
                regular,
            );
            if !font.is_null() {
                set(button, sel(c"setFont:"), font);
            }
        });
    }

    pub fn highlight(tray: &TrayIcon, on: bool) {
        with_button(tray, move |button| unsafe {
            let set: unsafe extern "C" fn(Id, Id, i8) = message();
            set(button, sel(c"highlight:"), i8::from(on));
        });
    }
}

#[cfg(test)]
mod tests {
    use super::{item_length, Reading};
    use std::time::Duration;

    fn reading(countdown: bool, ms: f64) -> Reading {
        Reading {
            active: true,
            running: true,
            countdown,
            ms,
            at: 1_000_000.0,
            label: String::new(),
        }
    }

    #[test]
    fn rounds_like_the_page() {
        let down = reading(true, 1_290_000.0);
        assert_eq!(down.text(1_000_000.0), "21:30");
        assert_eq!(down.text(1_000_001.0), "21:30");
        assert_eq!(down.text(1_001_000.0), "21:29");
        assert_eq!(down.text(1_600_000.0), "11:30");
        let up = reading(false, 0.0);
        assert_eq!(up.text(1_000_999.0), "00:00");
        assert_eq!(up.text(1_001_000.0), "00:01");
        assert_eq!(reading(false, 35_998_000.0).text(1_001_000.0), "09:59:59");
    }

    #[test]
    fn the_item_moves_only_when_hours_come_or_go() {
        let length = |ms| item_length(Some(&reading(true, ms).text(1_000_000.0)));
        let minutes = length(1_290_000.0);
        assert_eq!(length(600_000.0), minutes);
        assert_eq!(length(599_000.0), minutes);
        assert_eq!(length(0.0), minutes);
        assert_eq!(length(3_599_000.0), minutes);
        assert!(length(3_600_000.0) > minutes);
        // The idle leaf is sized by AppKit.
        assert_eq!(item_length(None), -1.0);
    }

    #[test]
    fn stops_at_the_end_and_while_paused() {
        let down = reading(true, 1500.0);
        assert_eq!(down.text(9_000_000.0), "00:00");
        assert_eq!(down.holds(9_000_000.0), None);
        let paused = Reading {
            running: false,
            ..reading(true, 1_290_000.0)
        };
        assert_eq!(paused.text(9_000_000.0), "21:30");
        assert_eq!(paused.holds(9_000_000.0), None);
    }

    #[test]
    fn sleeps_exactly_until_the_text_changes() {
        for base in [
            reading(true, 1_290_250.0),
            reading(false, 250.0),
            reading(true, 60_000.0),
        ] {
            let mut now = base.at + 130.0;
            for _ in 0..50 {
                let before = base.seconds(now);
                let holds = base.holds(now).unwrap();
                assert!(holds <= Duration::from_millis(1001));
                let next = now + holds.as_millis() as f64;
                assert_eq!((base.seconds(next) - before).abs(), 1.0);
                assert_eq!(base.seconds(next - 2.0), before);
                now = next;
            }
        }
    }

    #[test]
    fn follows_a_jump_of_the_clock_after_sleep() {
        let down = reading(true, 1_500_000.0);
        assert_eq!(down.text(down.at + 600_000.0), "15:00");
        assert_eq!(down.text(down.at - 5_000.0), "25:00");
    }

    #[test]
    fn refuses_unreal_readings() {
        assert!(reading(true, 1.0).check().is_ok());
        assert!(reading(true, -1.0).check().is_err());
        assert!(reading(true, f64::NAN).check().is_err());
        assert!(reading(true, 1e13).check().is_err());
        let named = |label: String| Reading {
            label,
            ..reading(true, 1.0)
        };
        assert!(named("ا".repeat(240)).check().is_ok());
        assert!(named("a".repeat(241)).check().is_err());
    }
}
