"""Check complete user journeys against local sample data. Run one by name if needed."""

import sys
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

from browser import run
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support import expected_conditions as ec
from selenium.webdriver.support.ui import Select, WebDriverWait


class Workspace:
    def __init__(self, driver, port):
        self.d = driver
        self.url = f"http://127.0.0.1:{port}/preview"
        self.wait = WebDriverWait(driver, 10, poll_frequency=0.12)
        self.d.get(self.url)
        self.css(".timer-panel")

    def css(self, selector):
        return self.wait.until(ec.visibility_of_element_located((By.CSS_SELECTOR, selector)), selector)

    def xpath(self, selector):
        return self.wait.until(ec.visibility_of_element_located((By.XPATH, selector)), selector)

    def press(self, element):
        self.d.execute_script("arguments[0].scrollIntoView({block:'center'})", element)
        element.click()

    def click(self, label):
        self.press(self.xpath(f"//button[normalize-space(.)='{label}']"))

    def pick(self, name, value):
        self.press(self.css(f"[data-picker='{name}'] .picker-trigger"))
        self.press(self.css(f".picker-popup [role=option][data-value='{value}']"))

    def choose_option(self, name, query):
        self.press(self.css(f"[data-picker='{name}'] .picker-trigger"))
        field = self.css(".picker-popup input")
        field.send_keys(query, Keys.ENTER)
        self.wait.until(lambda d: not d.find_elements(By.CSS_SELECTOR, ".picker-popup"))

    def datetime(self, name, value):
        self.d.execute_script("""
          const el=arguments[0];
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,arguments[1]);
          el.dispatchEvent(new Event('input',{bubbles:true}));
          el.dispatchEvent(new Event('change',{bubbles:true}));
        """, self.css(f"dialog input[name={name}]"), value)

    def state(self, expression):
        return self.d.execute_script(
            "const data=JSON.parse(localStorage.getItem('olivepace:preview:v1'));return " + expression
        )

    def go(self, page, mobile=False):
        # Clicking the current route during startup fires hashchange after the next interaction.
        if self.d.find_elements(By.CSS_SELECTOR, f"a[aria-current][href='#{page}']"):
            return
        nav = ".sidebar"
        if mobile:
            nav = ".bottom-bar"
            if page not in {"today", "focus", "plan"}:
                self.css(".bottom-bar button").click()
                nav = ".more-menu"
        self.css(f"{nav} a[href='#{page}']").click()
        self.wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, f"a[aria-current][href='#{page}']"), page)

    def fits(self, screen):
        assert self.d.execute_script(
            "return document.documentElement.scrollWidth <= window.innerWidth + 1"
        ), f"Horizontal overflow on {screen}"

    def simultaneous_edits(self):
        original = self.d.current_window_handle
        selector = ".task-line button.item-link"
        self.css(selector).click()
        self.css("dialog input[name=title]").send_keys(" draft")
        self.d.switch_to.new_window("tab")
        second = self.d.current_window_handle
        self.d.get(self.url)
        self.css(".task-line button.check-box").click()
        self.d.switch_to.window(original)
        self.wait.until(lambda _: self.state("data.tasks[0].done"))
        self.click("Save task")
        assert self.state("data.tasks[0].done && data.tasks[0].title.endsWith(' draft')")
        self.css(selector).click()
        self.css("dialog input[name=title]").send_keys(" here")
        self.d.switch_to.window(second)
        self.wait.until(lambda _: self.css(selector).text.find(" draft") >= 0)
        self.css(selector).click()
        self.css("dialog input[name=title]").send_keys(" elsewhere")
        self.click("Save task")
        self.d.switch_to.window(original)
        self.wait.until(lambda _: self.state("data.tasks[0].title.endsWith(' elsewhere')"))
        self.click("Save task")
        self.css("dialog [role=alert]")
        assert self.state("data.tasks[0].title.endsWith(' elsewhere')")
        self.css("dialog input[name=title]").send_keys(Keys.ESCAPE)
        self.d.switch_to.window(second)
        self.d.close()
        self.d.switch_to.window(original)
        print("PASS  Two-tab completion, rename and conflicting draft recovery")

    def focus_tools(self):
        self.go("focus")
        self.click("Log time")
        self.click("Split interval")
        self.pick("historyTask1", self.state("data.tasks[0].id"))
        Select(self.css("dialog select[name=rating]")).select_by_value("4")
        self.click("Save")
        assert self.state("data.history[0].intervals.length===2 && data.history[0].rating===4")
        self.click("Profiles & appearance")
        labels = ("Activity profile", "Timer style", "Background", "Ambient sound")

        def choose(label, value):
            element = self.xpath(f"//dialog//label[starts-with(normalize-space(.),'{label}')]/select")
            Select(element).select_by_value(value)

        choose(labels[0], "")
        self.xpath("//dialog//label[starts-with(normalize-space(.),'Profile name')]/input").send_keys("Studio")
        self.choose_option("activity", "Sketching")
        choose(labels[1], "bar")
        choose(labels[2], "morning")
        choose(labels[3], "brown")
        self.click("Apply")
        self.css("[data-scene=morning] [data-style=bar] progress")
        self.click("Profiles & appearance")
        self.click("Next session")
        self.pick("activity", "")
        self.choose_option("activity", "sketch")
        choose(labels[1], "minimal")
        self.click("Apply")
        self.click("Start focus")
        self.css(".dial[data-style=minimal]")
        self.css("button[aria-label='Timer settings']").click()
        length = self.css("input[name=current]")
        length.send_keys(Keys.CONTROL, "a")
        length.send_keys("40", Keys.ENTER)
        assert self.state("data.clock.target===2400000 && data.clock.activity==='Sketching'")
        self.click("Compact")
        self.css(".timer-compact")
        self.click("Expand")
        self.click("Finish")
        self.css(".dial[data-style=bar]")
        assert self.state("data.profiles.length===1 && data.profile.duration===25")
        print("PASS  Manual split, rating, profile, environment, one-off style, target edit and compact timer")

    def portfolio(self):
        self.go("goals")
        self.click("Add goal")
        self.css("dialog input[name=title]").send_keys("Publish work")
        self.click("Save goal")
        self.go("habits")
        self.click("Add habit")
        self.css("dialog input[name=title]").send_keys("Portfolio practice")
        goal = self.css("dialog input[name=target]")
        goal.send_keys(Keys.CONTROL, "a")
        goal.send_keys("3")
        self.click("Save habit")
        self.go("today")
        self.click("Add task")
        self.css("dialog input[name=title]").send_keys("Write introduction")
        self.choose_option("category", "Writing")
        self.press(self.css("dialog details.task-links summary"))
        for label in ("Portfolio practice", "Publish work"):
            self.xpath(f"//dialog//label[normalize-space(.)='{label}']/input").click()
        self.press(self.css("dialog details.task-details summary"))
        self.press(self.css("dialog input[name=queue]"))
        self.click("Save task")
        self.css("button[aria-label='Focus on Write introduction']").click()
        self.click("Finish")
        check = self.css("button[aria-label='Portfolio practice']")
        assert check.get_attribute("aria-checked") == "true", "Linked habit missing"
        assert not self.state("data.tasks[0].done")
        self.go("goals")
        progress = "progress[aria-label='Publish work']"
        assert self.css(progress).get_property("value") == 0, "Session completed a goal early"
        self.go("today")
        self.css("button[aria-label='Write introduction']").click()
        self.go("plan")
        self.xpath("//button[span[normalize-space(.)='Write introduction']]").click()
        self.click("Archive")
        self.click("Confirm archive")
        self.go("goals")
        assert self.css(progress).get_property("value") == 1, "Lost archived task credit"
        self.go("focus")
        self.xpath("//button[contains(@class,'item-link') and contains(.,'Write introduction')]").click()
        self.css("dialog textarea[name=note]").send_keys("Continue tomorrow")
        self.click("Save")
        assert self.state("data.history[0].habitIds.includes(data.habits.at(-1).id)")
        print("PASS  Portfolio task, linked habit, goal, archive and history")

    def planning(self):
        self.go("plan")
        self.click("Add block")
        self.css("dialog input[name=title]").send_keys("Evening review")
        self.click("Custom")
        self.datetime("from", f"{date.today()}T23:45")
        self.datetime("to", f"{date.today() + timedelta(days=1)}T00:15")
        self.css("dialog input[name=title]").send_keys(Keys.ENTER)
        self.css("button[aria-label='Next day']").send_keys(Keys.SPACE)
        self.xpath("//button[contains(.,'Evening review')]")
        self.go("focus")
        self.css("input[name=idea]").send_keys("Check references", Keys.ENTER)
        self.click("Make task")
        assert self.state("!data.inbox.length && data.tasks[0].title==='Check references'")
        self.go("insights")
        self.click("Category")
        self.css("textarea[name=reflection]").send_keys("Writing practice")
        self.click("Save review")
        self.click("Month")
        self.css("textarea[name=reflection]").send_keys("Monthly summary")
        self.click("Save review")
        assert self.state("Object.values(data.reviews).includes('Writing practice') && Object.values(data.reviews).includes('Monthly summary')")
        print("PASS  Keyboard scheduling, overnight block, capture and reviews")

    def preferences(self):
        self.go("settings")
        self.click("Enable timer alerts")
        self.xpath("//p[@role='status' and contains(.,'unavailable')]")
        self.xpath("//label[normalize-space(.)='Habits']/input").click()
        self.css("input[name=theme][value=light]").click()
        self.d.refresh()
        self.css(".widget-line")
        self.fits("desktop settings")
        self.go("today")
        assert not self.d.find_elements(By.CSS_SELECTOR, ".habit-icon")
        self.click("Start focus")
        self.css("input[name=theme][value=dark]").click()
        self.d.set_window_size(390, 844)
        self.go("settings", mobile=True)
        self.press(self.xpath("//label[normalize-space(.)='Goals']/input"))
        self.go("today", mobile=True)
        self.css("button[lang='ar-EG']").click()
        self.d.refresh()
        self.css("html[dir='rtl'][lang='ar-EG'][data-theme='dark'] .timer-panel")
        self.css(".habit-icon")
        self.css("progress[aria-label='انشر البورتفوليو']")
        self.fits("phone Today RTL")
        assert self.state("!!data.clock?.since && data.layouts.desktop[3].hidden && !data.layouts.phone[4].hidden")
        self.go("focus", mobile=True)
        self.fits("phone Focus RTL")
        self.css("button[lang=en]").click()
        self.click("Finish")
        self.go("settings", mobile=True)
        Select(self.css("select[name=home]")).select_by_value("focus")
        Select(self.css("select[name=rewards]")).select_by_value("off")
        self.click("Save preferences")
        self.d.get(self.url)
        self.css(".focus-page")
        assert not self.d.find_elements(By.CSS_SELECTOR, "a[href='#garden']")
        self.d.set_window_size(1280, 900)
        print("PASS  Denied alerts, independent layouts, RTL, themes, Focus home and hidden rewards")

    def backup(self):
        self.go("settings")
        with TemporaryDirectory() as folder:
            source = Path(folder) / "sample.json"
            source.write_text(self.state("JSON.stringify({version:1,data:{...data,daily:135}})"), encoding="utf-8")
            self.css("input[type=file]").send_keys(str(source))
            self.css("dialog")
            assert self.state("data.daily!==135"), "Import changed data before confirmation"
            self.click("Replace with backup")
            assert self.state("data.daily===135 && data.tasks[0].id.length===36")
            self.d.refresh()
            assert self.css("input[name=daily]").get_property("value") == "135"
        print("PASS  Backup preview, explicit restore and reopening")


def test(driver, port):
    screen = Workspace(driver, port)
    for name in sys.argv[1:] or ("simultaneous_edits", "focus_tools", "portfolio", "planning", "preferences", "backup"):
        getattr(screen, name)()


if __name__ == "__main__":
    run(test, 3000)
