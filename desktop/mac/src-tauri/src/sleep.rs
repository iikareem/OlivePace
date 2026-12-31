use crate::{dashboard, mac::MacHost, menu, panel, window, HostResult};
use serde::{Deserialize, Serialize};
use std::{sync::MutexGuard, thread, time::Duration};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

// The page is unloaded after two quiet minutes. One that still has something to finish is
// asked again a little later.
const QUIET: Duration = Duration::from_secs(120);
const AGAIN: Duration = Duration::from_secs(10);
// How long an action waits for the page before the person is told.
const PATIENCE: Duration = Duration::from_secs(10);

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Task {
    id: String,
    title: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct DayTask {
    id: String,
    title: String,
    done: bool,
    color: Option<String>,
    detail: String,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Habit {
    id: String,
    title: String,
    icon: u8,
    done: bool,
    linked: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Block {
    title: String,
    from: i64,
    to: i64,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Day {
    date: String,
    done: usize,
    total: usize,
    more: usize,
    tasks: Vec<DayTask>,
    habits: Vec<Habit>,
    next: Option<Block>,
}
impl Day {
    fn valid(&self) -> bool {
        self.date.len() <= 10
            && self.tasks.len() <= 4
            && self.habits.len() <= 7
            && self.tasks.iter().all(|t| {
                t.id.len() <= 100
                    && t.title.chars().count() <= 240
                    && t.detail.len() <= 100
                    && t.color.as_ref().is_none_or(|c| c.len() <= 32)
            })
            && self
                .habits
                .iter()
                .all(|h| h.id.len() <= 100 && h.title.chars().count() <= 240 && h.icon < 3)
            && self
                .next
                .as_ref()
                .is_none_or(|b| b.title.chars().count() <= 240)
    }
}

// What the panel draws while the page loads again. Only ever in memory.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Kept {
    scene: String,
    day: Day,
    locale: String,
    theme: String,
    palette: String,
    selected: Option<String>,
    mode: String,
    minutes: u32,
    tasks: Vec<Task>,
}

impl Kept {
    fn check(&self) -> HostResult<()> {
        let short = |text: &String| text.len() <= 40;
        let words = [&self.locale, &self.theme, &self.palette, &self.mode];
        let ids = self.tasks.iter().map(|task| &task.id).chain(&self.selected);
        if !self.day.valid()
            || !matches!(
                self.scene.as_str(),
                "plain"
                    | "dawn"
                    | "morning"
                    | "sunset"
                    | "evening"
                    | "rain"
                    | "winter"
                    | "nile"
                    | "lavender"
                    | "cove"
                    | "desert"
            )
            || !words.into_iter().all(short)
            || ids.into_iter().any(|id| id.len() > 100)
            || self.minutes > 1440
            || self.tasks.len() > 5
            || self
                .tasks
                .iter()
                .any(|task| task.title.chars().count() > 240)
        {
            return Err("Invalid snapshot");
        }
        Ok(())
    }
}

// Something asked for before the page was there to do it.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "event", content = "value", rename_all = "lowercase")]
pub enum Action {
    Shortcut(String),
    Menu(String),
    // What was pressed in the panel, as the page's own message.
    Companion(String),
}

#[derive(Clone, Copy, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Facts {
    turn: u64,
    hidden: bool,
    companion: bool,
    save_memory: bool,
}

impl Facts {
    fn quiet(&self) -> bool {
        self.hidden && !self.companion && self.save_memory
    }
}

#[derive(Default)]
pub struct Sleep {
    // Closed by the person, not only out of sight.
    closed: bool,
    // The page listens. Until then an action is held.
    ready: bool,
    // The page has nothing to finish, and this is what it would leave behind.
    idle: Option<Kept>,
    // Left behind by a page that was unloaded, until the next one is ready.
    kept: Option<Kept>,
    page: String,
    draft: Option<String>,
    held: Option<(u64, Action)>,
    // The last action was not done and the panel has still to say so.
    failed: bool,
    quiet: bool,
    // Moves on whenever the quiet is broken, so an old answer unloads nothing.
    turn: u64,
    serial: u64,
}

#[derive(Debug, Default, PartialEq, Serialize)]
pub struct Waiting {
    held: Option<Action>,
    draft: Option<String>,
}

#[derive(Serialize)]
pub struct Start {
    kept: Option<Kept>,
    failed: bool,
}

impl Sleep {
    fn touch(&mut self) {
        self.turn += 1;
        self.quiet = false;
    }

    // Gives the turn to wait for when the quiet begins.
    fn watch(&mut self, facts: Facts) -> Option<u64> {
        let quiet = facts.quiet() && self.ready && self.idle.is_some() && self.held.is_none();
        if quiet == self.quiet {
            return None;
        }
        self.touch();
        self.quiet = quiet;
        quiet.then_some(self.turn)
    }

    fn unbroken(&self, turn: u64) -> bool {
        self.quiet && self.turn == turn
    }

    // The page may go. From here on every action is held.
    fn leave(&mut self, turn: u64, facts: Facts, page: &str) -> bool {
        if !self.unbroken(turn) || !facts.quiet() || self.idle.is_none() {
            return false;
        }
        self.kept = self.idle.take();
        self.page = page.into();
        self.ready = false;
        self.touch();
        true
    }

    // Another page starts, or the same one from the beginning.
    fn gone(&mut self) {
        self.ready = false;
        self.idle = None;
        self.touch();
    }

    // Keeps the action when there is no page to take it. A later one takes its place.
    fn hold(&mut self, action: Action) -> Option<u64> {
        self.touch();
        if self.ready {
            return None;
        }
        self.serial += 1;
        self.held = Some((self.serial, action));
        Some(self.serial)
    }

    fn ready(&mut self) -> Waiting {
        self.ready = true;
        self.kept = None;
        Waiting {
            held: self.held.take().map(|(_, action)| action),
            draft: self.draft.take(),
        }
    }

    fn expire(&mut self, id: u64) -> Option<Action> {
        if self.held.as_ref().is_some_and(|(held, _)| *held == id) {
            return self.held.take().map(|(_, action)| action);
        }
        None
    }
}

fn state(app: &AppHandle) -> MutexGuard<'_, Sleep> {
    app.state::<MacHost>()
        .inner()
        .sleep
        .lock()
        .unwrap_or_else(|error| error.into_inner())
}

fn facts(app: &AppHandle) -> Facts {
    let host = app.state::<MacHost>();
    let hidden = app
        .get_webview_window("main")
        .is_some_and(|window| !window.is_visible().unwrap_or(true));
    let sleep = state(app);
    Facts {
        turn: sleep.turn,
        hidden: hidden && sleep.closed,
        companion: [panel::LABEL, crate::floating::LABEL]
            .iter()
            .any(|label| app.get_webview_window(label).is_some()),
        save_memory: host.settings.lock().is_ok_and(|now| now.save_memory),
    }
}

// Seconds to wait instead, only in the build that measures memory: it cannot wait two
// minutes fifty times. It then also leaves the keyboard to whoever is using the Mac.
#[cfg(feature = "sample")]
fn measuring() -> Option<u64> {
    std::env::var("OLIVEPACE_WAIT").ok()?.parse().ok()
}

#[cfg(not(feature = "sample"))]
fn measuring() -> Option<u64> {
    None
}

fn quiet_time() -> Duration {
    measuring().map_or(QUIET, Duration::from_secs)
}

pub fn takes_focus() -> bool {
    measuring().is_none()
}

// To be called after anything that begins or ends the quiet.
pub fn changed(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let now = facts(&handle);
        let turn = state(&handle).watch(now);
        if let Some(turn) = turn {
            thread::spawn(move || wait(&handle, turn));
        }
    });
}

fn wait(app: &AppHandle, turn: u64) {
    let mut pause = quiet_time();
    loop {
        thread::sleep(pause);
        if !state(app).unbroken(turn) {
            return;
        }
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let now = facts(&handle);
            if now.quiet() {
                let _ = handle.emit_to("main", "sleep", now);
            }
        });
        pause = AGAIN;
    }
}

pub fn closed(app: &AppHandle) {
    state(app).closed = true;
    changed(app);
}

// The window is wanted. It comes back on the page it was left on.
pub fn show(app: &AppHandle) {
    {
        let mut sleep = state(app);
        sleep.closed = false;
        sleep.touch();
    }
    if app.get_webview_window("main").is_none() {
        load(app, true);
    }
}

pub fn wake(app: &AppHandle) {
    if app.get_webview_window("main").is_none() {
        load(app, false);
    }
}

fn load(app: &AppHandle, visible: bool) {
    let page = state(app).page.clone();
    let _ = window::open(app, &page, visible);
}

pub fn gone(app: &AppHandle) {
    state(app).gone();
}

// Hands an action to the page, or keeps it until there is one.
pub fn send(app: &AppHandle, action: Action) {
    let held = state(app).hold(action.clone());
    match held {
        None => {
            let _ = match action {
                Action::Shortcut(name) => app.emit_to("main", "shortcut", name),
                Action::Menu(id) => app.emit_to("main", "menu", id),
                Action::Companion(_) => Ok(()),
            };
        }
        Some(id) => {
            wake(app);
            time(app, id);
        }
    }
    changed(app);
}

fn time(app: &AppHandle, id: u64) {
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(PATIENCE);
        let late = state(&app).expire(id);
        if late.is_some() {
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || tell(&handle));
        }
    });
}

// The panel is the one place that can speak while the window is closed.
fn tell(app: &AppHandle) {
    if let Some(panel) = app.get_webview_window(panel::LABEL) {
        let _ = panel.eval("window.dispatchEvent(new Event('panel-failed'))");
        return;
    }
    state(app).failed = true;
    let _ = panel::open(app, None, false);
}

#[tauri::command]
pub fn mac_idle(window: WebviewWindow, keep: Option<Kept>) -> HostResult<()> {
    dashboard(&window)?;
    if let Some(kept) = &keep {
        kept.check()?;
    }
    let app = window.app_handle();
    state(app).idle = keep;
    changed(app);
    Ok(())
}

// Taking the action and marking the page as ready is one step, so nothing runs twice.
#[tauri::command]
pub fn mac_ready(window: WebviewWindow) -> HostResult<Waiting> {
    dashboard(&window)?;
    let app = window.app_handle();
    let waiting = state(app).ready();
    changed(app);
    Ok(waiting)
}

// The page got a held action that no longer fits.
#[tauri::command]
pub fn mac_refused(window: WebviewWindow) -> HostResult<()> {
    dashboard(&window)?;
    tell(window.app_handle());
    Ok(())
}

// The page's answer: it checked again and may go.
#[tauri::command]
pub fn mac_sleep(window: WebviewWindow, turn: u64, page: String) -> HostResult<()> {
    dashboard(&window)?;
    if !menu::is_page(&page) {
        return Err("Invalid page");
    }
    let app = window.app_handle();
    let now = facts(app);
    if state(app).leave(turn, now, &page) {
        window.destroy().map_err(|_| "Cannot unload")?;
    }
    Ok(())
}

fn companion(window: &WebviewWindow, message: &str) -> HostResult<()> {
    if window.label() != panel::LABEL {
        return Err("Panel only");
    }
    if message.len() > 20_000 {
        return Err("Message too long");
    }
    Ok(())
}

#[tauri::command]
pub fn companion_start(window: WebviewWindow) -> HostResult<Start> {
    companion(&window, "")?;
    let mut sleep = state(window.app_handle());
    Ok(Start {
        kept: sleep.kept.clone(),
        failed: std::mem::take(&mut sleep.failed),
    })
}

// False when the page is there after all, so that the panel tells it directly.
#[tauri::command]
pub fn companion_hold(window: WebviewWindow, message: String) -> HostResult<bool> {
    companion(&window, &message)?;
    let app = window.app_handle();
    let held = state(app).hold(Action::Companion(message));
    if let Some(id) = held {
        time(app, id);
    }
    Ok(held.is_some())
}

// Typed text outlives the panel, as it does while the page is there to keep it.
#[tauri::command]
pub fn companion_draft(window: WebviewWindow, message: String) -> HostResult<()> {
    companion(&window, &message)?;
    let mut sleep = state(window.app_handle());
    if !sleep.ready {
        sleep.draft = Some(message);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{Action, Facts, Kept, Sleep, Task};

    const QUIET: Facts = Facts {
        turn: 0,
        hidden: true,
        companion: false,
        save_memory: true,
    };

    fn kept() -> Kept {
        Kept {
            scene: "plain".into(),
            day: Default::default(),
            locale: "en".into(),
            theme: "system".into(),
            palette: "classic".into(),
            selected: Some("intro".into()),
            mode: "pomodoro".into(),
            minutes: 25,
            tasks: vec![Task {
                id: "intro".into(),
                title: "Write the introduction".into(),
            }],
        }
    }

    fn resting() -> (Sleep, u64) {
        let mut sleep = Sleep::default();
        sleep.ready();
        sleep.idle = Some(kept());
        let turn = sleep.watch(QUIET).expect("quiet begins");
        (sleep, turn)
    }

    fn toggle() -> Action {
        Action::Shortcut("toggle".into())
    }

    #[test]
    fn unloads_only_after_unbroken_quiet() {
        let (mut sleep, turn) = resting();
        assert_eq!(sleep.watch(QUIET), None, "one wait at a time");
        assert!(sleep.unbroken(turn));
        assert!(sleep.leave(turn, QUIET, "plan"));
        assert_eq!((sleep.kept, sleep.page.as_str()), (Some(kept()), "plan"));
        assert!(!sleep.ready && sleep.idle.is_none());
    }

    #[test]
    fn stays_when_any_one_thing_is_going_on() {
        let busy = [
            Facts {
                hidden: false,
                ..QUIET
            },
            Facts {
                companion: true,
                ..QUIET
            },
            Facts {
                save_memory: false,
                ..QUIET
            },
        ];
        for facts in busy {
            let (mut sleep, turn) = resting();
            assert!(!sleep.leave(turn, facts, "today"));
            assert_eq!(sleep.watch(facts), None);
            assert!(!sleep.unbroken(turn));
            // The two minutes start again from the beginning.
            assert!(sleep.watch(QUIET).is_some_and(|next| next > turn));
            assert!(!sleep.leave(turn, QUIET, "today"));
        }
        let (mut sleep, turn) = resting();
        sleep.idle = None;
        assert!(!sleep.leave(turn, QUIET, "today"));
        assert_eq!(sleep.watch(QUIET), None);
        assert!(!sleep.unbroken(turn));
    }

    #[test]
    fn an_action_during_the_goodbye_keeps_the_page() {
        let (mut sleep, turn) = resting();
        assert_eq!(sleep.hold(toggle()), None, "the page is there to take it");
        assert!(!sleep.leave(turn, QUIET, "today"));
    }

    #[test]
    fn a_reload_ends_the_quiet() {
        let (mut sleep, turn) = resting();
        sleep.gone();
        assert!(!sleep.leave(turn, QUIET, "today"));
        assert_eq!(sleep.watch(QUIET), None);
        assert!(sleep.hold(toggle()).is_some());
    }

    #[test]
    fn delivers_a_held_action_once() {
        let (mut sleep, turn) = resting();
        assert!(sleep.leave(turn, QUIET, "today"));
        let id = sleep.hold(toggle()).expect("held");
        // The new page starts by itself, which must not lose it.
        sleep.gone();
        assert_eq!(sleep.kept, Some(kept()));
        assert_eq!(sleep.ready().held, Some(toggle()));
        assert_eq!(sleep.ready().held, None);
        assert_eq!(sleep.expire(id), None);
        assert_eq!(sleep.kept, None);
        assert_eq!(sleep.hold(toggle()), None);
    }

    #[test]
    fn a_later_action_replaces_the_held_one() {
        let mut sleep = Sleep::default();
        let first = sleep.hold(toggle()).unwrap();
        let second = sleep.hold(Action::Menu("new".into())).unwrap();
        assert_eq!(sleep.expire(first), None, "its time no longer counts");
        assert_eq!(sleep.ready().held, Some(Action::Menu("new".into())));
        assert_eq!(sleep.expire(second), None);
    }

    #[test]
    fn gives_up_when_the_page_does_not_come() {
        let mut sleep = Sleep::default();
        let id = sleep.hold(toggle()).unwrap();
        assert_eq!(sleep.expire(id), Some(toggle()));
        assert_eq!(sleep.expire(id), None);
        assert_eq!(sleep.ready().held, None, "too late to start anything");
    }

    #[test]
    fn hands_over_what_was_typed_in_the_panel() {
        let mut sleep = Sleep {
            draft: Some("Call the printer".into()),
            ..Sleep::default()
        };
        assert_eq!(sleep.ready().draft.as_deref(), Some("Call the printer"));
        assert_eq!(sleep.ready().draft, None);
    }

    #[test]
    fn keeps_every_focus_picture_in_the_snapshot() {
        for scene in [
            "plain", "dawn", "morning", "sunset", "evening", "rain", "winter", "nile", "lavender",
            "cove", "desert",
        ] {
            assert!(
                Kept {
                    scene: scene.into(),
                    ..kept()
                }
                .check()
                .is_ok(),
                "{scene}"
            );
        }
        assert!(Kept {
            scene: "photo".into(),
            ..kept()
        }
        .check()
        .is_err());
    }

    #[test]
    fn limits_what_the_page_leaves_behind() {
        assert!(kept().check().is_ok());
        let task = kept().tasks.remove(0);
        for wrong in [
            Kept {
                tasks: vec![task.clone(); 6],
                ..kept()
            },
            Kept {
                tasks: vec![Task {
                    title: "x".repeat(241),
                    ..task
                }],
                ..kept()
            },
            Kept {
                palette: "x".repeat(41),
                ..kept()
            },
            Kept {
                minutes: 2000,
                ..kept()
            },
        ] {
            assert!(wrong.check().is_err());
        }
    }
}
