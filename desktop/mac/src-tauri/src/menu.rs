use serde::Deserialize;
use tauri::{
    menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder},
    AppHandle,
};

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MenuState {
    pub locale: String,
    pub page: String,
    pub clock: String,
    pub sheet: bool,
}

impl MenuState {
    // The menus do not show the page, so moving between pages leaves them alone.
    pub fn looks_like(&self, other: &Self) -> bool {
        self.locale == other.locale && self.clock == other.clock && self.sheet == other.sheet
    }
}

pub fn shows_window(id: &str) -> bool {
    matches!(id, "new" | "idea" | "search") || is_page(id)
}

pub fn is_page(id: &str) -> bool {
    id == "settings" || PAGES.iter().any(|page| page.0 == id)
}

// Until the workspace reports its state there is nothing for the items to act on.
impl Default for MenuState {
    fn default() -> Self {
        Self {
            locale: "en".into(),
            page: "today".into(),
            clock: "idle".into(),
            sheet: true,
        }
    }
}

const PAGES: [(&str, &str, &str, &str); 7] = [
    ("today", "Today", "النهارده", "1"),
    ("focus", "Focus", "التركيز", "2"),
    ("plan", "Plan", "الخطة", "3"),
    ("habits", "Habits", "العادات", "4"),
    ("goals", "Goals", "الأهداف", "5"),
    ("insights", "Insights", "التقارير", "6"),
    ("garden", "Garden", "الجنينة", "7"),
];

fn t<'a>(arabic: bool, en: &'a str, ar: &'a str) -> &'a str {
    if arabic {
        ar
    } else {
        en
    }
}

pub fn apply(app: &AppHandle, state: &MenuState) -> tauri::Result<()> {
    let arabic = state.locale == "ar-EG";
    let idle = state.clock == "idle";
    let session = !state.sheet;
    let app_menu = SubmenuBuilder::new(app, "OlivePace")
        .about_with_text(t(arabic, "About OlivePace", "عن أوليف بيس"), None)
        .separator()
        .item(
            &MenuItemBuilder::with_id("settings", t(arabic, "Settings…", "الإعدادات…"))
                .accelerator("CmdOrCtrl+,")
                .enabled(!state.sheet)
                .build(app)?,
        )
        .separator()
        .hide_with_text(t(arabic, "Hide OlivePace", "إخفاء أوليف بيس"))
        .hide_others_with_text(t(arabic, "Hide Others", "إخفاء الباقي"))
        .show_all_with_text(t(arabic, "Show All", "إظهار الكل"))
        .separator()
        .item(
            &MenuItemBuilder::with_id("quit", t(arabic, "Quit OlivePace", "إنهاء أوليف بيس"))
                .accelerator("CmdOrCtrl+Q")
                .build(app)?,
        )
        .build()?;
    let file = SubmenuBuilder::new(app, t(arabic, "File", "ملف"))
        .item(
            &MenuItemBuilder::with_id("new", t(arabic, "New Task", "مهمة جديدة"))
                .accelerator("CmdOrCtrl+N")
                .enabled(!state.sheet)
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("idea", t(arabic, "New Idea", "فكرة جديدة"))
                .accelerator("Shift+CmdOrCtrl+N")
                .enabled(!state.sheet)
                .build(app)?,
        )
        .separator()
        .item(
            &MenuItemBuilder::with_id("close", t(arabic, "Close", "إغلاق"))
                .accelerator("CmdOrCtrl+W")
                .build(app)?,
        )
        .build()?;
    let edit = SubmenuBuilder::new(app, t(arabic, "Edit", "تحرير"))
        .undo_with_text(t(arabic, "Undo", "تراجع"))
        .redo_with_text(t(arabic, "Redo", "إعادة"))
        .separator()
        .cut_with_text(t(arabic, "Cut", "قص"))
        .copy_with_text(t(arabic, "Copy", "نسخ"))
        .paste_with_text(t(arabic, "Paste", "لصق"))
        .select_all_with_text(t(arabic, "Select All", "تحديد الكل"))
        .build()?;
    let mut view = SubmenuBuilder::new(app, t(arabic, "View", "عرض"));
    for (id, en, ar, key) in PAGES {
        view = view.item(
            &MenuItemBuilder::with_id(id, t(arabic, en, ar))
                .accelerator(format!("CmdOrCtrl+{key}"))
                .enabled(!state.sheet)
                .build(app)?,
        );
    }
    let view = view
        .separator()
        .item(
            &MenuItemBuilder::with_id("search", t(arabic, "Search Tasks", "البحث في المهام"))
                .accelerator("CmdOrCtrl+F")
                .enabled(!state.sheet)
                .build(app)?,
        )
        .build()?;
    let timer = SubmenuBuilder::new(app, t(arabic, "Timer", "المؤقت"))
        .item(
            &MenuItemBuilder::with_id(
                "toggle",
                t(
                    arabic,
                    if state.clock == "running" {
                        "Pause"
                    } else {
                        "Start or Resume"
                    },
                    if state.clock == "running" {
                        "وقّف مؤقتًا"
                    } else {
                        "ابدأ أو كمّل"
                    },
                ),
            )
            .accelerator("CmdOrCtrl+Return")
            .enabled(session && state.clock != "reached")
            .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("finish", t(arabic, "Finish Session", "إنهاء الجلسة"))
                .accelerator("Shift+CmdOrCtrl+Return")
                .enabled(session && !idle)
                .build(app)?,
        )
        .build()?;
    let window = SubmenuBuilder::new(app, t(arabic, "Window", "النافذة"))
        .minimize_with_text(t(arabic, "Minimize", "تصغير"))
        .item(
            &MenuItemBuilder::with_id("open", t(arabic, "Open OlivePace", "افتح أوليف بيس"))
                .build(app)?,
        )
        .build()?;
    let menu = MenuBuilder::new(app)
        .item(&app_menu)
        .item(&file)
        .item(&edit)
        .item(&view)
        .item(&timer)
        .item(&window)
        .build()?;
    app.set_menu(menu)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{is_page, shows_window, MenuState};

    #[test]
    fn rebuilds_only_when_something_shown_changes() {
        let state = |locale: &str, page: &str, clock: &str| MenuState {
            locale: locale.into(),
            page: page.into(),
            clock: clock.into(),
            sheet: false,
        };
        let now = state("en", "today", "idle");
        assert!(now.looks_like(&state("en", "plan", "idle")));
        assert!(!now.looks_like(&state("ar-EG", "today", "idle")));
        assert!(!now.looks_like(&state("en", "today", "running")));
        assert!(!now.looks_like(&MenuState::default()));
    }

    #[test]
    fn brings_the_window_back_for_pages_and_adding() {
        assert!(shows_window("garden") && shows_window("settings"));
        assert!(shows_window("new") && shows_window("idea") && shows_window("search"));
        assert!(!shows_window("toggle") && !shows_window("finish"));
        assert!(is_page("plan") && is_page("settings") && !is_page("new") && !is_page("../x"));
    }
}
