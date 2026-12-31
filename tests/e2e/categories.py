"""Synthetic Plan and Insights journeys, using a fresh local Chrome profile."""
import sys
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

from browser import run
from selenium.webdriver.common.action_chains import ActionChains
from workspace import Workspace, Select, Keys, By


class Organization(Workspace):
    def fill(self, selector, value):
        field = self.css(selector)
        field.send_keys(Keys.CONTROL, "a")
        field.send_keys(value or Keys.BACKSPACE)

    def choose(self, selector, value):
        Select(self.css(selector)).select_by_value(value)

    def recovery(self):
        self.go("habits")
        self.press(self.css(".tracker-grid button[aria-label='Edit habit']"))
        self.click("Archive")
        assert not self.state("!!data.habits[0].archived"), "Archive needs confirmation"
        self.click("Confirm archive")
        assert self.state("data.habits[0].archived && data.tasks[0].habits.includes(data.habits[0].id)")
        self.go("today")
        self.press(self.css(".task-line button.item-link"))
        self.css("dialog input[name=title]").send_keys(" draft")
        self.click("Save task")
        assert self.state("data.tasks[0].habits.includes(data.habits[0].id)")
        self.go("habits")
        self.press(self.css(".archived-habits summary"))
        self.click("Restore habit")
        assert self.state("!data.habits[0].archived && data.habits[0].checks.length===1")
        self.go("settings")
        with TemporaryDirectory() as folder:
            source = Path(folder) / "synthetic.json"
            source.write_text(self.state("JSON.stringify({version:2,data:{...data,daily:135}})"), encoding="utf-8")
            self.css("input[type=file]").send_keys(str(source))
            action = self.css("dialog button.danger")
            assert action.is_enabled()
            origin = self.d.current_window_handle
            self.d.switch_to.new_window("tab")
            self.d.get(self.url)
            self.css(".timer-panel")
            self.go("settings")
            self.fill("input[name=daily]", "185")
            self.click("Save preferences")
            self.wait.until(lambda _: self.state("data.daily===185"))
            self.d.close()
            self.d.switch_to.window(origin)
            self.css("dialog [role=alert]")
            assert not action.is_enabled(), "Stale backup could replace a newer edit"
            self.css("dialog button[aria-label=Close]").click()
            assert self.state("data.daily===185")
        print("PASS  Habit archive, linked tasks, restore and stale two-tab backup protection")

    def plan(self):
        self.go("plan")
        self.click("Categories")
        self.click("New category")
        self.fill("dialog [name=name]", "  Design  ")
        self.click("Save category")
        self.css("dialog [role=alert]")
        self.fill("dialog [name=name]", "Personal Development")
        self.fill("dialog [name=description]", "Study plan")
        self.press(self.css("dialog button[aria-label='Book']"))
        self.click("Save category")
        key = self.state("data.categories.find(c=>c.name==='Personal Development').id")
        group = f"[data-category='{key}']"
        assert "0/0" in self.css(group).text.replace(" ", "")
        self.press(self.css(group + " button[aria-expanded=true]"))
        self.press(self.css(group + " button[aria-expanded=false]"))
        self.press(self.css(group + " button[aria-label^='Add task']"))
        self.fill("dialog input[name=title]", "Read 20 pages")
        self.click("Save task")
        assert self.state("data.tasks[0].categoryId") == key
        self.press(self.css(group + " button[aria-label^='Category options']"))
        self.fill("dialog [name=name]", "My studies")
        self.click("Save category")
        assert self.state("data.tasks[0].category==='My studies'")
        self.press(self.css(group + " .task-line button[aria-label^='Task options']"))
        self.click("Duplicate")
        self.fill("dialog input[name=title]", "Practice Python")
        self.click("Save task")
        self.press(self.css(group + " .task-line button[aria-label^='Task options']"))
        self.click("Move down")
        assert self.state("data.tasks[0].title==='Read 20 pages'")
        self.click("Select tasks")
        for checkbox in self.d.find_elements(By.CSS_SELECTOR, group + " input[type=checkbox]"):
            self.press(checkbox)
        destination = self.state("data.categories.find(c=>c.name==='Learning').id")
        self.pick("bulkDestination", destination)
        self.click("Move selected")
        assert self.state("data.tasks.slice(0,2).every(t=>t.category==='Learning')")
        self.click("Undo")
        assert self.state("data.tasks.slice(0,2).every(t=>t.category==='My studies')")
        self.fill("input[type=search]", "Python")
        assert len(self.d.find_elements(By.CSS_SELECTOR, ".task-line")) == 1
        self.fill("input[type=search]", "")
        self.press(self.css(group + " .check-box"))
        assert "1/2" in self.css(group).text.replace(" ", "")
        self.press(self.css(group + " button[aria-label^='Category options']"))
        self.click("Remove category")
        self.click("Archive with tasks")
        self.click("Confirm archive")
        assert self.state("data.tasks.slice(0,2).every(t=>t.archived)")
        self.choose("select[name=taskStatus]", "archived")
        self.press(self.css(group + " button[aria-label^='Category options']"))
        self.click("Restore category")
        self.choose("select[name=taskStatus]", "all")
        self.press(self.css(group + " button[aria-label^='Category options']"))
        self.click("Remove category")
        self.pick("destination", destination)
        self.click("Confirm removal")
        assert self.state("data.tasks.slice(0,2).every(t=>!t.archived&&t.category==='Learning')")
        self.d.refresh()
        assert self.css("button[aria-pressed=true]").is_displayed()
        self.css("[data-category] .task-line")
        self.click("List")
        self.css("input[name=idea]").send_keys("New lesson", Keys.ENTER)
        self.pick("captureCategory", destination)
        self.click("Make task")
        assert self.state("data.tasks[0].category==='Learning'")
        self.press(self.css(".task-line button[aria-label^='Task options']"))
        self.click("Remove task")
        self.click("Confirm removal")
        self.choose("select[name=taskStatus]", "removed")
        self.click("Restore task")
        self.choose("select[name=taskStatus]", "all")
        self.go("focus")
        self.press(self.css(".task-picker .picker-trigger"))
        row = self.xpath("//div[@role='option' and contains(.,'New lesson')]")
        assert "Learning" in row.get_attribute("textContent")
        self.css(".picker-popup input").send_keys(Keys.ESCAPE)
        print("PASS  Plan, duplicates, ordering, bulk undo, archive, removal, restore, capture and focus")

    def safeguards(self):
        self.go("plan")
        self.css("input[name=idea]").send_keys("Check an idea", Keys.ENTER)
        self.press(self.css("button[aria-label='Remove idea']"))
        assert self.state("data.inbox.length===1"), "Idea removed without confirmation"
        self.click("Cancel")
        self.press(self.css("button[aria-label='Remove idea']"))
        self.click("Confirm removal")
        assert self.state("!data.inbox.length")
        self.click("Add block")
        self.fill("dialog input[name=title]", "Portfolio time")
        self.pick("task", self.state("data.tasks[0].id"))
        self.click("Save block")
        self.press(self.css(".task-line button[aria-label^='Task options']"))
        self.click("Archive")
        self.click("Confirm archive")
        start = self.xpath("//button[contains(.,'Portfolio time')]/following-sibling::button")
        assert not start.is_enabled(), "An archived task could still be started from the agenda"
        self.click("Undo")
        assert start.is_enabled(), "Undo failed to reactivate the linked block"
        assert self.state("data.selected===data.tasks[0].id"), "Undo lost the focus selection"
        self.press(self.xpath("//button[contains(.,'Portfolio time')]"))
        self.click("Remove")
        assert self.state("data.blocks.some(b=>b.title==='Portfolio time')")
        self.click("Confirm removal")
        assert self.state("data.blocks.every(b=>b.title!=='Portfolio time') && !!data.tasks[0]")
        print("PASS  Quick capture cancellation and confirmed block removal")

    def live_move(self):
        self.go("today")
        self.click("Add task")
        self.fill("dialog input[name=title]", "Practice English")
        self.choose_option("category", "Language practice")
        self.press(self.css("dialog details summary"))
        self.press(self.css("dialog button[aria-label='Book']"))
        self.press(self.css("dialog button[aria-label='Color #5476c4']"))
        self.click("Save task")
        source = self.state("data.tasks[0].categoryId")
        assert self.state("data.categories.some(c=>c.id===data.tasks[0].categoryId && c.icon==='book' && c.color==='#5476c4')")
        assert "Language practice" in self.css(".task-line button.item-link").text
        self.press(self.css("button[aria-label='Focus on Practice English']"))
        clock = self.state("data.clock.id")
        self.go("plan")
        self.press(self.css(".task-line button[aria-label='Task options for Practice English']"))
        destination = self.state("data.categories.find(c=>c.name==='Learning').id")
        self.pick("taskDestination", destination)
        self.click("Move task")
        assert self.state("data.clock.intervals[0].categoryId") == source
        assert self.state("data.clock.categoryId") == destination
        assert self.state("data.clock.since===data.clock.intervals[0].to")
        self.go("focus")
        self.click("Pause")
        self.go("plan")
        self.press(self.xpath("//button[span[normalize-space(.)='Practice English']]"))
        self.pick("category", "")
        self.click("Save task")
        assert self.state("data.clock.since===null && !data.clock.categoryId && data.clock.intervals.length===2")
        self.go("focus")
        self.click("Resume")
        self.click("Finish")
        assert self.state("data.history[0].id") == clock
        assert self.state("data.history[0].intervals.map(i=>i.categoryId||null)") == [source, destination, None]
        assert self.state("""(() => {
          const [a,b,c]=data.history[0].intervals;
          return a.to===b.from && b.to<c.from && a.from<a.to && b.from<b.to && c.from<c.to &&
            data.history.filter(e=>e.id===data.history[0].id).length===1;
        })()""")
        self.go("plan")
        for done in (True, False):
            self.press(self.css("button[aria-label='Practice English']"))
            assert self.state("data.tasks[0].done") == done
        print("PASS  Inline categories, active and paused moves, contiguous time, finish and reopen")

    def insights(self):
        self.d.execute_script("""
          const key='olivepace:preview:v1';
          const data=JSON.parse(localStorage.getItem(key));
          const a=data.categories.find(c=>c.name==='Portfolio'), b=data.categories.find(c=>c.name==='Design');
          const task=data.tasks.find(t=>t.categoryId===a.id);
          const d=new Date(); d.setDate(0); d.setDate(12); d.setHours(9,0,0,0);
          const day = new Date(+d - d.getTimezoneOffset()*60000).toISOString().slice(0,10);
          const span=(from,to,c)=>({taskId:task.id, categoryId:c.id, category:c.name, from:+d+60000*from, to:+d+60000*to});
          data.history=[{id:'split-test',day,mode:'stopwatch',activity:'Study',finished:+d+90*60000,
            intervals:[span(0,60,a),span(60,90,b)]}];
          data.insightGroup='tasks'; data.insightChart='bars'; data.language='en';
          localStorage.setItem(key, JSON.stringify(data));
          window.dispatchEvent(new StorageEvent('storage', {key}));
        """)
        self.go("insights")
        self.choose("select[name=range]", "lastMonth")
        self.click("Category")
        self.click("Donut")
        self.css(".breakdown-donut")
        assert self.css("[data-total=ms]").get_attribute("data-value") == "5400000"
        donut = self.css(".breakdown-donut svg")
        self.d.execute_script("arguments[0].scrollIntoView({block:'center'})", donut)
        radius = round(donut.rect["width"] * 47 / 120)
        ActionChains(self.d).move_to_element_with_offset(donut, radius, 0).click().perform()
        self.css("[data-depth='1']")
        assert "Portfolio" in self.css(".drill-trail").text
        self.press(self.css("[data-breakdown]"))
        self.css("[data-depth='2']")
        assert "1:00:00" in self.css(".focus-sessions").text, "Drill-down showed unmatched time"
        self.press(self.css(".focus-sessions .item-link"))
        assert len(self.d.find_elements(By.CSS_SELECTOR, "dialog .allocation")) == 2
        self.fill("dialog textarea[name=note]", "Keep both intervals")
        self.click("Save")
        assert self.state("data.history[0].intervals.length===2")
        self.click("Back")
        self.click("Back")
        assert Select(self.css("select[name=range]")).first_selected_option.get_attribute("value") == "lastMonth"
        self.click("Table")
        self.press(self.css("th[data-sort=ms] button"))
        assert self.css("th[data-sort=ms]").get_attribute("aria-sort") == "ascending"
        self.choose("select[name=metric]", "primary")
        self.click("Bars")
        assert self.css("[data-total=primary]").get_attribute("data-value") == "1"
        self.click("Activity")
        select = self.css("select[name=metric]")
        assert not select.find_elements(By.CSS_SELECTOR, "option[value=completed]:enabled")
        self.click("Category")
        self.choose("select[name=metric]", "ms")
        self.press(self.css("details.category-filter summary"))
        for label, total in (("Portfolio", "3600000"), ("Design", "5400000")):
            self.press(self.xpath(f"//details[contains(@class,'category-filter')]//label[contains(.,'{label}')]/input"))
            assert self.css("[data-total=ms]").get_attribute("data-value") == total
        self.choose("select[name=range]", "custom")
        self.css("input[name=fromDate]")
        self.click("Donut")
        self.d.refresh()
        self.css("button[data-group=categories][aria-pressed=true]")
        self.css("button[data-chart=donut][aria-pressed=true]")
        print("PASS  Insights periods, visualization, table sort, nested history, filters and persistence")


    def rtl(self):
        self.d.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
            "width": 320, "height": 840, "deviceScaleFactor": 1, "mobile": True,
        })
        self.press(self.css("button[lang='ar-EG']"))
        self.css("html[dir=rtl] .workspace")
        self.go("plan", mobile=True)
        self.click("التصنيفات")
        self.click("تصنيف جديد")
        self.fill("dialog input[name=name]", "التطوير الشخصي")
        self.fits("RTL category dialog")
        assert self.d.execute_script("const d=document.querySelector('dialog');return d.scrollWidth<=d.clientWidth+1")
        self.click("احفظ التصنيف")
        self.fits("RTL categories")
        self.press(self.css(".category-section button[aria-label^='اختيارات تصنيف']"))
        self.css("dialog button[aria-label='نزّل التصنيف لتحت']").send_keys(Keys.ENTER)
        self.go("insights", mobile=True)
        self.choose("select[name=range]", "custom")
        self.d.execute_script("""
            const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
            set.call(arguments[0], "2020-01-01");
            arguments[0].dispatchEvent(new Event('input',{bubbles:true}));
        """, self.css('input[name=fromDate]'))
        self.press(self.css("details.category-filter summary"))
        self.press(self.css("button[data-group=categories]"))
        self.press(self.css("button[data-chart=table]"))
        self.css(".breakdown-scroll")
        self.fits("Arabic table and dates")
        self.press(self.css("button[data-chart=donut]"))
        self.css(".breakdown-donut")
        self.fits("Arabic donut")
        self.press(self.css("input[name=theme][value=dark]"))
        self.fits("Arabic dark")
        self.d.execute_cdp_cmd("Emulation.clearDeviceMetricsOverride", {})
        self.press(self.css("button[lang=en]"))
        print("PASS  320 px Arabic RTL, category keyboard ordering, custom dates, table and donut")

    def dragging(self):
        self.go("plan")
        self.click("Categories")
        groups = self.d.find_elements(By.CSS_SELECTOR, "[data-category]")
        target = groups[1]
        source = groups[0]
        task = source.find_element(By.CSS_SELECTOR, "[data-task]")
        task_id = task.get_attribute("data-task")
        target_id = target.get_attribute("data-category")
        original = source.get_attribute("data-category")
        drag = """
          const dt=new DataTransfer();
          for(const type of ['dragstart','dragover','drop','dragend']){
            const item=(type==='dragstart'||type==='dragend')?arguments[0]:arguments[1];
            item.dispatchEvent(new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt}));
          }
        """
        self.d.execute_script(drag, task, target)
        self.wait.until(lambda _: self.state(f"data.tasks.find(t=>t.id==='{task_id}').categoryId==='{target_id}'"))
        self.d.execute_script(drag, source.find_element(By.CSS_SELECTOR, ".category-heading"), target)
        self.wait.until(lambda _: self.state(f"data.categories[1].id==='{original}'"))
        print("PASS  Synthetic drag events for tasks and categories")


    def offline(self):
        script = subprocess.run(["node", "-e", """
            const bundle = require('esbuild').buildSync({entryPoints:['tests/e2e/cache-probe.ts'],
                platform:'browser',format:'iife',globalName:'CacheTest',bundle:true,write:false,
                minify:true,define:{'process.env.NEXT_PUBLIC_SUPABASE_URL':'undefined',
                  'process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY':'undefined'}});
            process.stdout.write(bundle.outputFiles[0].text);
        """], check=True, capture_output=True, encoding="utf-8").stdout
        def network(offline):
            self.d.execute_cdp_cmd("Network.emulateNetworkConditions", {
                "offline": offline, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1,
            })
        self.d.execute_cdp_cmd("Network.enable", {})
        for step in ("seed", "recover"):
            try:
                network(True)
                outcome = self.d.execute_async_script(script + """
                    const done = arguments[arguments.length-1];
                    CacheTest[arguments[0]]().then(()=>done('pass'),err=>done(err.message.slice(0,60)));
                """, step)
                assert outcome == 'pass', f"Offline {step} failed: {outcome}"
            finally:
                network(False)
            if step == "seed":
                self.d.refresh()
                self.css(".workspace")
        print("PASS  Real IndexedDB offline queue, reload, scoped recovery, merge and backup")


def check(driver, port):
    app = Organization(driver, port)
    for case in sys.argv[1:] or ("recovery", "safeguards", "plan", "live_move", "insights", "dragging", "rtl", "offline"):
        try:
            getattr(app, case)()
        except AssertionError as exc:
            raise AssertionError(f"{case} line {exc.__traceback__.tb_next.tb_lineno} {exc}") from None


if __name__ == "__main__":
    run(check, 3000)
