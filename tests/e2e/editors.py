"""Exercise only the local development fixture in a fresh headless Chrome profile."""
import sys
from pathlib import Path
from datetime import date, timedelta
from browser import run
from workspace import Workspace, By, Keys, Select


class Editors(Workspace):
    def fixture(self, setup=""):
        self.d.execute_script("""
          const key='olivepace:preview:v1', data=JSON.parse(localStorage.getItem(key));
          """ + setup + """
          localStorage.setItem(key, JSON.stringify(data));
        """)
        self.d.refresh()
        self.css(".workspace")

    def fill(self, name, text):
        field = self.css(f"dialog input[name='{name}']")
        field.send_keys(Keys.CONTROL, "a", Keys.NULL, str(text) or Keys.BACKSPACE)

    def focus(self):
        self.fixture("data.palette='autumn'; data.theme='dark';")
        self.go("today")
        active = self.state("data.selected")
        self.press(self.css(".task-picker .picker-trigger"))
        field = self.css(".picker-popup input")
        field.send_keys("notes", Keys.ARROW_DOWN)
        assert self.state("data.selected") == active, "Searching changed the timer"
        field.send_keys(Keys.ESCAPE)
        assert self.d.switch_to.active_element == self.css(".task-picker .picker-trigger")
        self.choose_option("currentTask", "notes")
        assert self.state("data.tasks.find(t => t.id===data.selected).title.includes('notes')")
        self.click("Start focus")
        self.choose_option("currentTask", "introduction")
        assert self.state("data.clock.taskId===data.tasks[0].id && data.clock.intervals.length>0")
        self.click("Pause")
        self.choose_option("currentTask", "without")
        assert self.state("data.clock.since===null && data.clock.taskId===null")
        self.click("Finish")
        print("PASS  Search, cancel, switch running and paused focus")

    def pins(self):
        self.go("today")
        count = self.state("data.tasks.length")
        deadline = self.state("data.tasks.find(t=>t.title==='Rehearse the presentation')?.date")
        assert deadline and deadline > date.today().isoformat(), "The preview should offer a future task"
        self.click("Choose existing")
        self.css("dialog [role=combobox]").send_keys("reading list", Keys.ENTER)
        self.css("dialog [role=combobox]").send_keys(Keys.CONTROL, "a", Keys.NULL, "rehearse", Keys.ENTER)
        self.press(self.css("dialog button[type=submit]"))
        assert self.state("data.tasks.length") == count
        assert self.state("data.tasks.filter(t=>t.pinnedOn).length===2")
        self.d.refresh()
        self.press(self.css("button[aria-label='Unpin Organize the reading list']"))
        assert self.state("data.tasks.some(t=>t.title==='Organize the reading list' && !t.pinnedOn && !t.date)")
        assert self.state("data.tasks.find(t=>t.pinnedOn && t.dueTime==='17:00')?.date") == deadline
        assert len(self.d.find_elements(By.CSS_SELECTOR, ".task-line")) == count - 1
        print("PASS  Multi-pin, unpin, reload and deadline preservation")

    def task(self):
        self.go("today")
        self.click("Add task")
        self.fill("title", "Practice session")
        self.press(self.css("[data-picker=category] .picker-trigger"))
        self.css(".picker-popup input").send_keys("New skills", Keys.ESCAPE)
        assert self.css("dialog input[name=title]").get_attribute("value") == "Practice session"
        self.choose_option("category", "New skills")
        self.press(self.css("dialog [data-picker=category] button"))
        self.press(self.css("dialog .choice-row[aria-selected=true]"))
        self.click("Tomorrow")
        self.click("High")
        self.press(self.css("dialog details.task-details summary"))
        self.fill("minutes", 42)
        self.click("Weekly")
        self.click("Save task")
        assert self.state("data.tasks[0].category==='New skills' && data.tasks[0].priority===2 && data.tasks[0].repeat==='weekly' && data.tasks[0].minutes===42")
        self.click("Add task")
        self.fill("title", "Second task")
        self.choose_option("category", "skills")
        self.click("Save task")
        assert self.state("data.tasks[0].categoryId === data.tasks[1].categoryId && data.tasks[0].date < data.tasks[1].date")
        print("PASS  Compact task editor, picker Escape, new and existing category, shortcuts")

    def block(self):
        self.go("plan")
        self.click("Add block")
        self.choose_option("task", "introduction")
        self.click("45 min")
        self.click("Save block")
        assert self.state("data.blocks[0].to-data.blocks[0].from===2700000 && data.blocks[0].title.includes('introduction')")
        self.press(self.css(".block-item .item-link"))
        self.click("Custom")
        day = date.today()
        for name, value in (("from", f"{day}T23:45"), ("to", f"{day}T00:30")):
            self.datetime(name, value)
        self.click("Save block")
        self.css("dialog [role=alert]")
        self.datetime("to", f"{day + timedelta(days=1)}T00:30")
        assert "45" in self.css(".duration-preview").text
        self.click("Save block")
        assert self.state("data.blocks.length===1 && data.blocks[0].to-data.blocks[0].from===2700000")
        print("PASS  Suggested block title, duration, invalid end and overnight scheduling")

    def links(self):
        self.press(self.css("dialog .links-toggle"))
        self.css("dialog [role=combobox]").send_keys("introduction", Keys.ENTER)
        self.click("Categories")
        self.css("dialog [role=combobox]").send_keys("portfolio", Keys.ENTER)
        assert len(self.d.find_elements(By.CSS_SELECTOR, "dialog .selection-chip")) == 2

    def trackers(self):
        self.go("habits")
        self.click("Add habit")
        self.fill("title", "Study practice")
        self.click("Monthly")
        self.fill("target", 12)
        self.links()
        self.click("Save habit")
        assert self.state("data.habits.at(-1).period==='month' && data.habits.at(-1).target===12 && data.habits.at(-1).categoryIds.length===1")
        self.press(self.xpath("//section[.//h2[.='Study practice']]//button[@aria-label='Edit habit']"))
        self.click("Custom")
        self.fill("every", 10)
        self.fill("target", 5)
        self.click("Save habit")
        assert self.state("data.habits.at(-1).every===10 && data.habits.at(-1).target===5 && data.tasks.find(t=>t.title.includes('introduction')).habits.includes(data.habits.at(-1).id)")
        self.go("goals")
        self.click("Add goal")
        self.fill("title", "Build portfolio")
        self.links()
        self.click("Add milestone")
        self.css("dialog input[aria-label='Milestone']").send_keys("First case study")
        self.click("Save goal")
        assert self.state("data.goals.at(-1).categoryIds.length===1 && data.goals.at(-1).milestones.length===1 && data.tasks.find(t=>t.title.includes('introduction')).goals.includes(data.goals.at(-1).id)")
        self.press(self.css("button[aria-label='First case study']"))
        self.css("progress[aria-label='Build portfolio'][value='1']")
        print("PASS  Custom and monthly targets, mixed link selections, milestones")

    def category_links(self):
        def add_task(title):
            self.go("today")
            self.click("Add task")
            self.fill("title", title)
            self.choose_option("category", "Research project")
            self.click("Save task")

        add_task("Project outline")
        for kind in ("habit", "goal"):
            self.go(kind + "s")
            self.click("Add " + kind)
            self.fill("title", "Research " + kind)
            self.press(self.css("dialog .links-toggle"))
            self.css("dialog [role=combobox]").send_keys("Project outline", Keys.ENTER)
            self.click("Categories")
            self.css("dialog [role=combobox]").send_keys("Research project", Keys.ENTER)
            self.press(self.css("dialog button[title='Project outline']"))
            self.click("Save " + kind)
            assert self.state(f"data.{kind}s.at(-1).categoryIds[0]===data.tasks[0].categoryId && !data.tasks[0].{kind}s.includes(data.{kind}s.at(-1).id)")
        add_task("Project follow-up")
        self.press(self.css("button[aria-label='Focus on Project follow-up']"))
        self.click("Finish")
        assert self.state("data.history[0].habitIds.filter(id=>id===data.habits.at(-1).id).length===1")
        self.go("today")
        self.press(self.css("button[aria-label='Project follow-up']"))
        self.go("goals")
        assert self.css("progress[aria-label='Research goal']").get_property("value") == .5
        print("PASS  Switch to category alone, follow future tasks and count focus and completion")

    def history_selection(self):
        self.go("focus")
        self.fixture("""
          const saved=data.history.find(s=>s.id==='sample-session');
          const task=data.tasks.find(t=>t.id===saved.intervals[0].taskId);
          const dest=data.categories.find(c=>c.name==='Design');
          Object.assign(task,{categoryId:dest.id,category:dest.name});
          saved.habitIds=['practice'];
        """)
        self.press(self.xpath("//button[contains(@class,'item-link') and contains(.,'Outline the portfolio')]"))
        self.press(self.css("dialog [data-picker=historyTask0] button"))
        self.css(".picker-popup input").send_keys(Keys.ENTER)
        self.css("dialog textarea[name=note]").send_keys("Keep previous credit")
        self.click("Save")
        assert self.state("data.history.some(s=>s.id==='sample-session' && s.intervals[0].category==='Portfolio' && s.habitIds.includes('practice'))"), "Reselecting a task changed its saved credit"
        print("PASS  Reselecting a moved task preserves its recorded category and habit credit")

    def other_tab(self, change):
        original = self.d.current_window_handle
        self.d.switch_to.new_window("tab")
        try:
            self.d.get(self.url)
            self.css(".workspace")
            change()
        finally:
            self.d.close()
            self.d.switch_to.window(original)

    def restored_links(self):
        self.go("habits")
        self.fixture("""
          const task = data.tasks.find(t => t.habits?.includes("practice"));
          task.archived=true; task.queued=false; data.selected=null;
        """)
        self.press(self.css(".tracker-grid [aria-label='Edit habit']"))
        self.fill("title", "Portfolio practice revised")

        def restore():
            self.go("plan")
            Select(self.css("select[name=taskStatus]")).select_by_value("archived")
            self.click("Restore task")

        self.other_tab(restore)
        self.press(self.css("dialog .links-toggle"))
        self.xpath("//dialog//*[@role='option' and contains(., 'Write the project introduction')]")
        self.click("Save habit")
        assert self.state('data.tasks.some(t => !t.archived && t.habits?.includes("practice"))'), "Restoring a task lost its habit link"
        print("PASS  Unrelated habit edits preserve a task restored in a second tab")

    def schedule_conflict(self):
        self.go("habits")
        self.fixture("data.habits[0].target=1;")
        self.press(self.css(".tracker-grid [aria-label='Edit habit']"))
        self.fill("target", 7)

        def change_days():
            self.go("habits")
            self.press(self.css(".tracker-grid [aria-label='Edit habit']"))
            for button in self.d.find_elements(By.CSS_SELECTOR, "dialog .weekday-pills button")[1:]:
                self.press(button)
            self.click("Save habit")
            assert self.state("data.habits[0].days.length===1")

        self.other_tab(change_days)
        self.click("Save habit")
        assert self.state("data.habits[0].target===1 && data.habits[0].days.length===1"), "Stale target overwrote a changed schedule"
        self.css("dialog [role=alert]")
        assert self.css("dialog input[name=target]").get_attribute("value") == "7"
        self.press(self.css("dialog .icon-button"))
        print("PASS  Concurrent schedule edits stay open for review")

    def accessibility(self, scope):
        if not self.d.execute_script("return !!window.axe"):
            self.d.execute_script(Path("node_modules/axe-core/axe.min.js").read_text(encoding="utf-8"))
        issues = self.d.execute_async_script("""
            const [scope, done]=arguments;
            Promise.allSettled([document.fonts.ready,...document.getAnimations()
              .filter(a=>a instanceof CSSTransition).map(a=>a.finished)])
            .then(()=>axe.run(document.querySelector(scope), {
              runOnly:{type:'tag', values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']},
              resultTypes:['violations'],
            })).then(r=>done(r.violations.map(v=>[v.id,v.nodes[0].target.join(' '),v.nodes[0].failureSummary])))
            .catch(e=>done([String(e)]));
        """, scope)
        assert not issues, f"{scope} {str(issues[0])[:340]}"

    def visuals(self):
        self.go("today")
        self.press(self.css(".task-picker .picker-trigger"))
        bad = self.d.execute_script("""
          const root=document.documentElement;
          const initial=[root.dataset.palette,root.dataset.theme];
          const rgb=s=>s.match(/[\\d.]+/g).slice(0,3).map(Number);
          const luminance=s=>rgb(s).reduce((total,v,i)=>{
            const x=v/255;
            return total+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
          },0);
          const bad=[];
          for (const palette of ['classic','olive','ocean','mint','sand','graphite','lavender','sakura','autumn']){
            for (const theme of ['light','dark']) {
              root.dataset.palette=palette;root.dataset.theme=theme;
              for (const row of document.querySelectorAll('.picker-popup [role=option],.picker-popup .choice-group')){
                const style=getComputedStyle(row), fg=luminance(style.color);
                const bg=luminance(style.backgroundColor==='rgba(0, 0, 0, 0)'?
                  getComputedStyle(document.querySelector('.picker-popup')).backgroundColor:style.backgroundColor);
                if((Math.max(bg,fg)+.05)/(Math.min(bg,fg)+.05)<4.5) bad.push(palette+' '+theme);
              }
            }
          }
          [root.dataset.palette,root.dataset.theme]=initial;
          return bad;
        """)
        assert not bad, "Unreadable options " + str(bad[:3])
        self.css(".picker-popup input").send_keys(Keys.ESCAPE)
        for lang, width in (("en", 320), ("ar-EG", 390), ("ar-EG", 768), ("en", 1440)):
            self.d.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
                "width": width, "height": 760, "deviceScaleFactor": 1, "mobile": width < 600,
            })
            assert self.d.execute_script("return innerWidth") == width
            self.fixture(f"data.language='{lang}'; data.theme='{'dark' if lang=='ar-EG' else 'light'}'; data.tasks[0].title='LongLabel'.repeat(19); delete data.tasks[0].ar")
            self.press(self.css(".task-picker .picker-trigger"))
            self.fits(f"timer {lang} {width}")
            if width in (390, 1440):
                self.accessibility(".picker-popup")
            self.bounds(".picker-popup")
            self.css(".picker-popup input").send_keys(Keys.ESCAPE)
            self.press(self.css("[data-widget=tasks] .add-task"))
            self.press(self.css("dialog [data-picker=category] .picker-trigger"))
            self.bounds(".picker-popup")
            self.css(".picker-popup input").send_keys(Keys.ESCAPE)
            self.bounds(".editor-footer button[type=submit]")
            if width in (390, 1440):
                self.accessibility("dialog")
            self.press(self.css("dialog .icon-button"))
            for page in ("habits", "goals", "plan"):
                self.go(page, mobile=width <= 800)
                self.press(self.css({"habits":".add-habit","goals":".add-goal","plan":".add-block"}[page]))
                if page in ("habits", "goals"):
                    self.press(self.css("dialog .links-toggle"))
                    self.press(self.css("dialog .choice-row"))
                if width <= 600:
                    assert self.d.execute_script("return Math.abs(document.querySelector('dialog').getBoundingClientRect().bottom-innerHeight)<2"), "Editor should dock at bottom on phones"
                if width in (390, 1440):
                    self.accessibility("dialog")
                self.bounds("dialog .icon-button")
                self.bounds(".editor-footer button[type=submit]")
                assert self.d.execute_script("return [...document.querySelectorAll('dialog, .editor-body')].every(e=>e.scrollWidth<=e.clientWidth+1)"), f"Overflow {page} {lang} {width}"
                self.press(self.css("dialog .icon-button"))
            self.go("today", mobile=width <= 800)
        print("PASS  18 theme and palette pairs, keyboard and four responsive English/Arabic layouts")

    def bounds(self, selector):
        failure = self.d.execute_script("""
          const r=arguments[0].getBoundingClientRect();
          if (r.left>=-1 && r.top>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1) return null;
          return [location.hash, innerWidth, innerHeight, r.top, r.bottom, r.left, r.right,
            ...Array.from(document.querySelectorAll("dialog,.op-dialog-body,.editor-form,.editor-body"),e=>{
              const s=getComputedStyle(e); return [e.clientHeight,e.scrollHeight,e.scrollTop,s.maxHeight,s.overflowY];
            })];
        """, self.css(selector))
        assert failure is None, f"Clipped {selector} {failure}"


def check(driver, port):
    editor = Editors(driver, port)
    for case in sys.argv[1:] or (
        "focus", "pins", "task", "block", "trackers", "category_links", "history_selection",
        "restored_links", "schedule_conflict", "visuals",
    ):
        try:
            getattr(editor, case)()
        except Exception as exc:
            context = driver.execute_script("""return [location.hash,innerWidth,document.activeElement.tagName,
                ...Array.from(document.querySelectorAll('.picker-popup input'),el=>[el.checkVisibility(),el.getBoundingClientRect().top])];""")
            raise AssertionError(f"{case} line {exc.__traceback__.tb_next.tb_lineno} {context} {exc}") from None


if __name__ == "__main__":
    run(check, 3000)
