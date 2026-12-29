"""Synthetic Plan and Insights journeys, using a fresh local Chrome profile."""
import sys

from browser import run
from workspace import Workspace, Select, Keys, By


class Organization(Workspace):
    def fill(self, selector, value):
        field = self.css(selector)
        field.send_keys(Keys.CONTROL, "a")
        field.send_keys(value or Keys.BACKSPACE)

    def choose(self, selector, value):
        Select(self.css(selector)).select_by_value(value)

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
        self.choose("select[name=bulkDestination]", destination)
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
        self.choose("select[name=destination]", destination)
        self.click("Confirm removal")
        assert self.state("data.tasks.slice(0,2).every(t=>!t.archived&&t.category==='Learning')")
        self.d.refresh()
        assert self.css("button[aria-pressed=true]").is_displayed()
        self.css("[data-category] .task-line")
        self.click("List")
        self.css("input[name=idea]").send_keys("New lesson", Keys.ENTER)
        self.choose("select[name=captureCategory]", destination)
        self.click("Make task")
        assert self.state("data.tasks[0].category==='Learning'")
        self.press(self.css(".task-line button[aria-label^='Task options']"))
        self.click("Remove task")
        self.click("Confirm removal")
        self.choose("select[name=taskStatus]", "removed")
        self.click("Restore task")
        self.choose("select[name=taskStatus]", "all")
        self.go("focus")
        assert "New lesson" in self.css(".task-picker optgroup[label=Learning]").get_attribute("textContent")
        print("PASS  Plan, duplicates, ordering, bulk undo, archive, removal, restore, capture and focus")


def check(driver, port):
    app = Organization(driver, port)
    for case in sys.argv[1:] or ("plan",):
        getattr(app, case)()


if __name__ == "__main__":
    run(check, 3000)
