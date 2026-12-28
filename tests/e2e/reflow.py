"""Target long/empty task states and keyboard use at 200% equivalent desktop reflow."""
from browser import run
from workspace import Workspace
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys


def check(driver, port):
    app = Workspace(driver, port)
    # 1280 x 960 physical pixels at 2x. No page screenshots or page dumps.
    driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
        "width": 640, "height": 480, "deviceScaleFactor": 2, "mobile": False,
    })
    driver.execute_script("""
        const key='olivepace:preview:v1';
        const data=JSON.parse(localStorage.getItem(key));
        Object.assign(data,{tasks:[],goals:[],habits:[],history:[],selected:null});
        localStorage.setItem(key, JSON.stringify(data));
    """)
    driver.refresh()
    app.xpath("//p[normalize-space(.)='No tasks here yet.']")
    app.fits("empty Today")
    for lang, label, save in (
        ("en", "Add task", "Save task"),
        ("ar-EG", "ضيف مهمة", "احفظ المهمة"),
    ):
        if lang != driver.execute_script("return document.documentElement.lang"):
            app.css(f"button[lang='{lang}']").click()
            app.css("html[dir=rtl] .workspace")
        title = ("OlivePace" if lang == "en" else "التركيز") * 18
        add = app.xpath(f"//button[normalize-space(.)='{label}']")
        add.send_keys(Keys.ENTER)
        field = app.css("dialog input[name=title]")
        app.wait.until(lambda d: d.execute_script("return !!document.activeElement.closest('dialog')"), "Dialog focus")
        field.send_keys(Keys.ESCAPE)
        app.wait.until(lambda d: d.switch_to.active_element == add, "Return focus to Add task")
        add.send_keys(Keys.ENTER)
        app.css("dialog input[name=title]").send_keys(title)
        app.press(app.xpath(f"//dialog//button[normalize-space(.)='{save}']"))
        app.css(f".task-line button[aria-label='{title}']")
        assert not driver.find_elements(By.CSS_SELECTOR, "dialog[open]"), "Dialog still open"
        app.fits(lang + " long task")
        assert driver.execute_script("""
            return [...document.querySelectorAll('.task-line .item-link, .dial .digits, .timer-panel .op-primary')]
                .every(el=>el.clientWidth>0 && el.scrollWidth<=el.clientWidth+1);
        """), "Task, timer or primary action clipped"
        app.css(".timer-panel .op-primary").send_keys(Keys.ENTER)
        app.css(".timer-panel .op-secondary").send_keys(Keys.ENTER)
        app.fits(lang + " keyboard timer")
    print("PASS  Empty and long tasks, 2x reflow, keyboard dialog return and timer in both directions")


if __name__ == "__main__":
    run(check, 3000)
