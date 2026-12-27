"""One release pass over the workspace, with no screenshots or page dumps."""

from browser import run
from workspace import Workspace
from selenium.webdriver.common.keys import Keys


def check(driver, port):
    app = Workspace(driver, port)
    issues = []
    for width, language, theme, views in (
        (1440, "en", "light", ("today", "focus", "plan", "habits", "goals", "insights", "garden", "settings")),
        (768, "ar-EG", "dark", ("today", "plan", "insights")),
        (390, "en", "dark", ("today", "settings", "focus")),
        (320, "ar-EG", "light", ("today", "focus", "plan", "habits", "goals", "insights", "garden", "settings")),
    ):
        driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
            "width": width, "height": 820, "deviceScaleFactor": 1, "mobile": width <= 768
        })
        if driver.execute_script("return document.documentElement.lang") != language:
            app.css(f"button[lang='{language}']").click()
        app.css(f"input[name=theme][value={theme}]").click()
        direction = "rtl" if language == "ar-EG" else "ltr"
        app.css(f"html[lang='{language}'][dir={direction}][data-theme={theme}] .workspace")
        for view in views:
            app.go(view, mobile=width <= 768)
            problems = driver.execute_script("""
                const root=document.documentElement;
                const defects=[];
                if (root.scrollWidth > innerWidth+1) {
                  const overflowing=[...document.querySelectorAll("main section,main .op-row,main .op-tabs,main .list-line,main .op-panel,main .op-actions,main input,main select,main .tracker-grid")]
                    .filter(e=>{const r=e.getBoundingClientRect();return r.right>innerWidth+1||r.left< -1;});
                  defects.push('overflow '+(root.scrollWidth-innerWidth)+'px near '+(overflowing.at(-1)?.className||'content'));
                }
                for(const el of document.querySelectorAll("button,a,input,select,textarea")) {
                  if(!el.getClientRects().length)continue;
                  const name=el.getAttribute("aria-label")||el.textContent.trim()||el.getAttribute("aria-labelledby")||el.labels?.[0]?.textContent.trim();
                  if(!name)defects.push('unnamed '+el.tagName+' '+el.className);
                }
                if(window.innerWidth!==arguments[0])defects.push('viewport mismatch');
                if(!document.querySelector("main h1")?.textContent)defects.push("page heading");
                return [...new Set(defects)].slice(0,2);
            """, width)
            if problems:
                issues.append(f"{width}/{view} {', '.join(problems)}")
    app.go("today", mobile=True)
    app.css(".bottom-bar button").send_keys(Keys.ENTER)
    app.css(".more-menu a").send_keys(Keys.ESCAPE)
    app.wait.until(lambda d: d.execute_script("return document.activeElement.matches('.bottom-bar button')"))
    assert not issues, " | ".join(issues[:4])
    print("PASS  320, 390, 768 and 1440 px, LTR/RTL, themes, control labels and menu focus")


if __name__ == "__main__":
    run(check, 3000)
