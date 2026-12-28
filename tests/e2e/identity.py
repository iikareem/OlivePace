"""Measure the production design and active timer through the local development preview."""
from browser import run
from workspace import Workspace
import sys


def classic(app):
    app.d.set_window_size(1640, 980)
    app.css("html[data-palette=classic] [data-dashboard]")
    app.css("input[name=theme][value=dark]").click()
    result = app.d.execute_script("""
      const rect = s => document.querySelector(s).getBoundingClientRect();
      const css = s => getComputedStyle(document.querySelector(s));
      const canvas = document.createElement('canvas').getContext('2d');
      const hex = c => {canvas.fillStyle=c;return canvas.fillStyle};
      const colors = ['body','.sidebar','.timer-panel','.sidebar a[aria-current]','.timer-panel .op-primary']
        .map(s=>hex(css(s).backgroundColor));
      const [timer,daily,tasks,habits] = ['timer','daily','tasks','habits'].map(id=>rect('[data-widget='+id+']'));
      return {colors, gaps:[daily.top-timer.bottom,habits.top-tasks.bottom,tasks.left-timer.right],
        align:[timer.top-tasks.top,daily.left-timer.left,tasks.left-habits.left],
        typography:[css('.timer-panel').borderRadius,css('.workspace h1').fontSize,
                    css('.timer-panel').padding,css('.dial').width]};
    """)
    assert result["colors"] == ["#101816", "#1b2522", "#1b2522", "#233e35", "#90e4cd"], result["colors"]
    assert all(abs(d) < 1 for d in result["align"]), "Dashboard alignment"
    assert result["gaps"] == [20, 20, 24], result["gaps"]
    assert result["typography"] == ["21px", "32px", "21px 24px 24px", "248px"], result["typography"]
    app.go("settings")
    app.press(app.css(".palette-grid button[data-palette=ocean]"))
    app.press(app.css("button[aria-label='Move up Tasks']"))
    layout = app.state("data.layouts.desktop")
    app.press(app.css(".palette-grid button[data-palette=classic]"))
    app.d.refresh()
    app.css(".widget-line")
    assert app.state("data.layouts.desktop") == layout, "Palette changed custom layout"
    app.click("Restore default layout")
    app.go("today")
    assert app.d.execute_script("""
      return document.querySelector('[data-widget=daily]').parentElement ===
             document.querySelector('[data-widget=timer]').parentElement
    """), "Restore did not recover Classic stacking"
    print("PASS  Exact production tokens, dashboard stacks, spacing, custom order and restore")


def banner(app):
    app.d.set_window_size(1700, 980)
    app.go("focus")
    app.click("Start focus")
    app.go("habits")
    time = app.css(".active-strip bdi").text
    app.wait.until(lambda d: app.css(".active-strip bdi").text != time, "Live timer link is static")
    app.press(app.css(".active-strip"))
    app.css(".focus-page")
    app.click("Pause")
    views = ("plan", "habits", "goals", "insights", "garden", "settings", "today")
    comparisons = 0
    for width, lang, phase in ((1700, "en", "paused"), (768, "ar-EG", "running"), (390, "en", "break"),
                               (1680, "ar-EG", "break")):
        if phase == "running":
            app.click("Resume")
        if phase == "break" and app.state("data.clock.phase") == "focus":
            app.d.execute_script("""
              const key='olivepace:preview:v1', record=JSON.parse(localStorage.getItem(key));
              record.clock.target=60000;
              record.clock.since=Date.now()-60100;
              record.clock.intervals=[];
              record.clock.started=record.clock.since;
              const newValue=JSON.stringify(record);
              localStorage.setItem(key,newValue);
              window.dispatchEvent(new StorageEvent('storage',{key,newValue}));
            """)
            app.click("ابدأ الراحة" if app.state("data.language") == "ar-EG" else "Start break")
            assert app.state("data.clock.phase==='break'")
        app.d.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
            "width": width, "height": 900, "deviceScaleFactor": 1, "mobile": width < 900})
        if app.d.execute_script("return document.documentElement.lang") != lang:
            app.press(app.css(f"button[lang='{lang}']"))
        app.css(f"html[lang='{lang}'] .workspace-head")
        for page in views:
            if page == "today":
                app.press(app.css(".widget-line input[type=checkbox]"))
            app.go(page, mobile=width <= 1000)
            app.css(".active-strip")
            result = app.d.execute_script("""
              const el=document.querySelector('.workspace-content>.active-strip');
              const banner = el.getBoundingClientRect();
              const content = el.nextElementSibling;
              const bounds = content.getBoundingClientRect();
              const cards = [...content.querySelectorAll('.op-panel')].filter(n=>n.getClientRects().length)
                .map(n=>n.getBoundingClientRect());
              return [banner.left-bounds.left,banner.right-bounds.right,bounds.top-banner.bottom-18,
                banner.left-Math.min(...cards.map(c=>c.left)),banner.right-Math.max(...cards.map(c=>c.right))];
            """)
            assert all(v is not None and abs(v) < 1 for v in result), f"{page}/{width}/{lang} edge deltas {result}"
            comparisons += 1
        app.go("settings", mobile=width <= 1000)
        app.press(app.css(".widget-line input[type=checkbox]"))
        app.press(app.css(".active-strip"))
        app.css(".focus-page")
    print(f"PASS  {comparisons} banner measurements, LTR/RTL, all seven pages, pause, run, break and click")


def modes(app):
    app.go("focus")
    app.d.execute_script("Object.defineProperty(window,'documentPictureInPicture',{value:undefined})")
    for mode in ("Pomodoro", "Stopwatch", "Flowtime"):
        app.click(mode)
        app.click("Start focus")
        app.press(app.css("button[aria-label='Floating timer']"))
        app.css(".float-face progress")
        app.go("settings")
        app.press(app.css(".palette-grid button[data-palette=lavender]"))
        app.press(app.css(".palette-grid button[data-palette=autumn]"))
        app.go("focus")
        app.css(".timer-progress")
        assert app.d.execute_script("""
          const style = s => getComputedStyle(document.querySelector(s));
          return style('.timer-progress').stroke===style('.float-face progress').accentColor &&
            style('.timer-progress').stroke===style('.timer-panel .op-primary').backgroundColor;
        """), mode + " progress indicators inconsistent"
        app.press(app.css(".float-face [aria-label='Close floating timer']"))
        app.click("Finish")
    print("PASS  All timer modes share the live palette with the floating window")


def verify(driver, port):
    for name in sys.argv[1:] or ("classic", "banner", "modes"):
        app = Workspace(driver, port)
        {"classic": classic, "banner": banner, "modes": modes}[name](app)
        driver.execute_cdp_cmd("Emulation.clearDeviceMetricsOverride", {})
        driver.execute_script("localStorage.removeItem('olivepace:preview:v1');localStorage.removeItem('olivepace:appearance:v1')")
        driver.delete_all_cookies()


if __name__ == "__main__":
    run(verify, 3000)
