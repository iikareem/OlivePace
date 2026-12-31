"""Check dashboard startup and the floating renderer using synthetic host messages.
No native privileges, accounts, or backend connections are used by this test.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from browser import run
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import Select, WebDriverWait


class Assets(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path == "/startup":
            page = b"""<!doctype html><html><body><div id="root"></div>
            <script>
              window.oliveDesktop={configure:async()=>false,read:async()=>null,write:async()=>{}};
              window.addEventListener("error", e=>{window.bootError=e.message});
            </script>
            <script src="/dashboard.js"></script></body></html>"""
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(page)
            return
        if self.path not in ("/floating.html", "/floating.js", "/boot.js", "/style.css", "/dashboard.js"):
            return self.send_error(404)
        super().do_GET()


def verify(driver, _):
    root = Path(__file__).resolve().parents[2] / "desktop"
    wait = WebDriverWait(driver, 6)
    for source in ("dist", "electron/dist/ui"):
        folder = root / source
        assert (folder / "floating.html").is_file(), "Build desktop assets first"
        styles = (folder / "style.css").read_text(encoding="utf-8")
        for selector in (".task-board", ".category-mark", ".category-section", ".report-controls", ".breakdown-donut",
                         ".picker-popup", ".editor-dialog", ".link-picker", ".weekday-pills"):
            assert selector in styles, f"{source} missing shared selector {selector}"
        bundle = (folder / "dashboard.js").read_text(encoding="utf-8")
        assert all(name in bundle for name in ("olive_read_v4", "olive_commit_v4", "insightChart", "categoryId",
                                              "pinnedOn", "categoryIds"))
        print("PASS  Built dashboard", source, "includes Plan, Insights and sync endpoints")
        with ThreadingHTTPServer(("127.0.0.1", 0), partial(Assets, directory=str(folder))) as server:
            Thread(target=server.serve_forever, daemon=True).start()
            try:
                driver.get(f"http://127.0.0.1:{server.server_port}/startup")
                wait.until(lambda d: d.execute_script("return window.bootError || !!document.querySelector('#root form')"),
                           "Dashboard startup failed on " + source)
                error = driver.execute_script("return window.bootError")
                assert not error, f"{source} failed to start: {error[:85]}"
                print("PASS  Built dashboard booted without Node globals", source)
                driver.get(f"http://127.0.0.1:{server.server_port}/floating.html")
                driver.execute_script("""
                  window.port = new BroadcastChannel('olivepace:companion:v1');
                  window.received = [];
                  port.onmessage = e => received.push(e.data);
                  window.update = (display, changes) => port.postMessage({type:'snapshot',display,view:{
                    locale:'ar-EG',theme:'dark',palette:'classic',status:'running',task:'مهمة تجريبية',
                    time:'23:41',progress:0.25,timed:true,phase:'focus',revision:'test',mode:'pomodoro',
                    ...changes}});
                  update('expanded', {});
                """)
                element = lambda query: driver.find_element(By.CSS_SELECTOR, query)
                wait.until(lambda _: element("html[dir=rtl] .float-detail strong").text == "مهمة تجريبية")
                assert element("[role=timer]").text == "23:41", "Snapshot time"
                assert element("progress").value_of_css_property("accent-color") == "rgb(144, 228, 205)", "Classic ring"
                assert element(".float-face").value_of_css_property("background-color") == "rgba(27, 37, 34, 1)"
                element(".float-toggle").click()
                driver.execute_script("update('compact',{locale:'en',palette:'ocean',status:'paused'})")
                wait.until(lambda _: element("html[dir=ltr] [aria-label=Resume]"))
                assert element("progress").value_of_css_property("accent-color") != "rgb(144, 228, 205)", "Ocean accent"
                element(".float-toggle").click()
                Select(element(".float-controls select")).select_by_value("minimal")
                driver.execute_script("update('minimal',{locale:'en',theme:'system'})")
                wait.until(lambda _: element(".float-face[data-display=minimal]"))
                assert not driver.find_elements(By.TAG_NAME, "progress"), "Minimal progress"
                driver.execute_script("update('expanded',{locale:'en',theme:'light'})")
                wait.until(lambda _: element(".float-face[data-display=expanded]"))
                element("[aria-label=Finish]").click()
                element("[aria-label='Close floating timer']").click()
                wait.until(lambda d: d.execute_script("return received.length>=5"))
                assert driver.execute_script("return received") == [
                    {"type": "command", "value": "pause", "revision": "test"},
                    {"type": "command", "value": "resume", "revision": "test"},
                    {"type": "display", "display": "minimal"},
                    {"type": "command", "value": "finish", "revision": "test"},
                    {"type": "close"},
                ], "Duplicate or missing commands"
                print("PASS  Built floating renderer", source, "appearance, RTL and controls with synthetic messages")
            finally:
                server.shutdown()


if __name__ == "__main__":
    run(verify, 0)
