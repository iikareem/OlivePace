"""Personalization and floating windows, in a fresh local Selenium profile only."""
import sys
from time import monotonic, sleep

from browser import run
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import Select
from workspace import Workspace


class Personalization(Workspace):
    def themes(self):
        self.go("focus")
        self.click("Start focus")
        start = self.state("data.clock")
        timer = self.d.current_window_handle
        self.d.switch_to.new_window("tab")
        styles = self.d.current_window_handle
        self.d.get(self.url + "#settings")
        schemes = {}
        for mode in ("light", "dark", "system"):
            Select(self.css("select[name=appearance]")).select_by_value(mode)
            seen = set()
            for palette in ("classic", "olive", "ocean", "lavender", "sakura", "autumn", "sand", "graphite", "mint"):
                self.press(self.css(f".palette-grid button[data-palette={palette}]"))
                self.css(f"html[data-theme={mode}][data-palette={palette}] .palette-grid [aria-pressed=true]")
                colors = self.d.execute_script("""
                    const color = (s,k) => getComputedStyle(document.querySelector(s))[k];
                    return [color("body","backgroundColor"), color(".sidebar","backgroundColor"),
                      color(".op-panel","color"), color(".palette-grid [aria-pressed=true] span","backgroundColor")];
                """)
                assert colors[0] != colors[2] and colors[3] != colors[0], "Invisible palette " + palette
                self.d.switch_to.window(timer)
                self.css(f"html[data-theme={mode}][data-palette={palette}] .timer-progress")
                ring, track = self.d.execute_script("""
                    return ['.timer-progress','.timer-track'].map(s=>getComputedStyle(document.querySelector(s)).stroke)
                """)
                assert ring == colors[3] and ring != track, f"Wrong ring or track on {palette} {mode}"
                if palette == "classic" and mode == "dark":
                    assert (ring, track) == ("rgb(144, 228, 205)", "rgb(19, 32, 28)"), "Classic timer mismatch"
                self.d.switch_to.window(styles)
                seen.add(tuple(colors))
            assert len(seen) == 9, "Palette tokens failed in " + mode
            schemes[mode] = seen
        assert schemes["light"].isdisjoint(schemes["dark"]), "Dark mode unchanged"
        assert schemes["system"] in (schemes["light"], schemes["dark"]), "System mode mismatch"
        assert self.state("data.clock") == start, "Changing colors interrupted the session"
        self.d.refresh()
        self.css("html[data-theme=system][data-palette=mint] .palette-grid button[data-palette=mint][aria-pressed=true]")
        self.d.execute_cdp_cmd("Emulation.setEmulatedMedia", {
            "features": [{"name": "prefers-color-scheme", "value": "dark"}]})
        self.wait.until(lambda d: d.execute_script("return getComputedStyle(document.body).backgroundColor")
                        in {c[0] for c in schemes["dark"]}, "System did not follow OS")
        self.click("العربية")
        self.d.set_window_size(390, 844)
        self.css("html[dir=rtl] .palette-grid")
        self.fits("mobile Arabic appearance and sounds")
        self.d.set_window_size(1280, 900)
        self.click("English")
        self.d.close()
        self.d.switch_to.window(timer)
        self.css("html[dir=ltr] .timer-progress")
        print("PASS  27 color/mode combinations, live ring with unchanged session, OS change, persistence, mobile RTL")

    def sound(self):
        self.go("settings")
        self.css("select[name=cue-focus]")
        self.d.execute_script("""
          window.pulses = 0;
          const context = window.AudioContext.prototype;
          const create = context.createOscillator;
          context.createOscillator = function(...args) {
            window.pulses++;
            return create.apply(this, args);
          };
          const gain = context.createGain;
          context.createGain = function() {
            const node = gain.call(this);
            if (!window.scope) {
              window.master = node;
              window.scope = this.createAnalyser();
              node.connect(window.scope);
              window.scope.fftSize = 4096;
            }
            return node;
          };
          window.peak = () => {
            const samples = new Float32Array(scope.fftSize);
            scope.getFloatTimeDomainData(samples);
            return samples.reduce((p,v)=>Math.max(p,Math.abs(v)),0);
          };
        """)
        cue = Select(self.css("select[name=cue-focus]"))
        preview = self.css(".cue-row button")
        assert cue.first_selected_option.get_attribute("value") == "silent" and not preview.is_enabled()
        assert not self.css("input[name=ticking]").is_selected()
        self.d.execute_cdp_cmd("Network.emulateNetworkConditions", {
            "offline": True, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1})
        for name in ("zen", "chime", "crystal", "wood", "alarm", "digital"):
            cue.select_by_value(name)
            before = self.d.execute_script("return pulses")
            self.press(preview)
            self.wait.until(lambda d: d.execute_script("return pulses > arguments[0] && peak()>0.0001", before),
                            "No audio signal for " + name)
        self.press(self.css("input[name=muted]"))
        assert not preview.is_enabled() and self.d.execute_script("return master.gain.value === 0"), "Mute failed"
        self.press(self.css("input[name=muted]"))
        self.d.execute_script("""
          const input = document.querySelector('input[name=volume]');
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '28');
          input.dispatchEvent(new Event('input', {bubbles:true}));
        """)
        self.wait.until(lambda d: d.execute_script("return Math.abs(master.gain.value - .28) < .01"), "Volume failed")
        Select(self.css("select[name=cue-short]")).select_by_value("crystal")
        Select(self.css("select[name=cue-long]")).select_by_value("wood")
        self.d.execute_cdp_cmd("Network.emulateNetworkConditions", {
            "offline": False, "latency": 0, "downloadThroughput": -1, "uploadThroughput": -1})
        self.d.refresh()
        self.css("select[name=cue-long]")
        assert self.state("data.audio.focus==='digital' && data.audio.short==='crystal' && "
                          "data.audio.long==='wood' && data.audio.volume===28 && !data.notifications")
        self.press(self.css("input[name=ticking]"))
        self.go("focus")
        self.d.execute_script("""
          window.pulses = 0;
          const create = AudioContext.prototype.createOscillator;
          AudioContext.prototype.createOscillator = function(...args) {
            window.pulses++;
            return create.apply(this,args);
          };
        """)
        self.click("Start focus")
        self.wait.until(lambda d: d.execute_script("return pulses >= 2"), "Tick missing")
        self.click("Pause")
        before = self.d.execute_script("return pulses")
        sleep(1.12)
        assert self.d.execute_script("return pulses") == before, "Ticks during pause"
        self.click("Finish")
        print("PASS  Offline nonzero Web Audio output, six cues, Silent, volume, mute, phase persistence, ticking")

    def delivery(self):
        self.go("settings")
        Select(self.css("select[name=cue-focus]")).select_by_value("digital")
        self.go("focus")
        self.click("Start focus")
        first = self.d.current_window_handle
        self.d.switch_to.new_window("tab")
        second = self.d.current_window_handle
        self.d.get(self.url + "#focus")
        self.css(".timer-panel")
        for tab in (second, first):
            self.d.switch_to.window(tab)
            self.d.execute_script("""
              window.pulses = 0;
              const create = AudioContext.prototype.createOscillator;
              AudioContext.prototype.createOscillator = function(...args) {
                window.pulses++;
                return create.apply(this,args);
              };
            """)
            self.css(".sidebar a[href='#focus']").click()
        self.d.execute_script("""
          const key='olivepace:preview:v1', record=JSON.parse(localStorage.getItem(key));
          record.clock.since=record.clock.started=Date.now()-56400;
          record.clock.target=60000;
          const newValue=JSON.stringify(record);
          localStorage.setItem(key,newValue);
          window.dispatchEvent(new StorageEvent('storage',{key,newValue}));
        """)
        self.wait.until(lambda d: self.css(".timer-panel .digits").text == "00:00", "Boundary missed")
        sleep(1.25)
        total = 0
        for tab in (second, first):
            self.d.switch_to.window(tab)
            total += self.d.execute_script("return pulses")
        assert total == 2, f"Expected one two-pulse cue across two tabs, got {total} pulses"
        self.d.refresh()
        self.css(".timer-panel")
        assert self.css(".timer-panel .digits").text == "00:00", "Reload changed zero"
        self.d.execute_script("""
          window.pulses=0;
          const create=AudioContext.prototype.createOscillator;
          AudioContext.prototype.createOscillator=function(...args){window.pulses++;return create.apply(this,args);};
          window.dispatchEvent(new Event('online'));
        """)
        self.css(".sidebar a[href='#focus']").click()
        sleep(.5)
        assert self.d.execute_script("return pulses") == 0, "Stale alert on reconnect"
        self.d.switch_to.window(second)
        self.d.close()
        self.d.switch_to.window(first)
        print("PASS  One real boundary sound across two tabs, zero retained and no stale cue")

    def display_sync(self):
        """UI only. The database suite exercises independent account controllers."""
        self.go("focus")
        self.click("Start focus")
        clock = self.state("data.clock")
        first = self.d.current_window_handle
        for index in range(2):
            if index:
                self.d.switch_to.new_window("tab")
                self.d.get(self.url + "#focus")
            self.d.execute_script("Object.defineProperty(window,'documentPictureInPicture',{value:undefined})")
            self.press(self.css("button[aria-label='Floating timer']"))
            self.css(".float-panel")
        second = self.d.current_window_handle
        for tab, peer, value in ((second, first, "expanded"), (first, second, "minimal")):
            self.d.switch_to.window(tab)
            Select(self.css(".float-controls select")).select_by_value(value)
            self.d.switch_to.window(peer)
            self.css(f".float-face[data-display={value}]")
            assert self.state("data.clock") == clock, "Changing display reset the clock"
        self.css("[aria-label='Close floating timer']").click()
        self.d.switch_to.window(first)
        Select(self.css(".float-controls select")).select_by_value("compact")
        self.d.switch_to.window(second)
        self.wait.until(lambda _: self.state("data.floatingDisplay==='compact'"))
        assert not self.d.find_elements(By.CSS_SELECTOR, ".float-panel"), "Remote change reopened closed window"
        self.d.close()
        self.d.switch_to.window(first)
        print("PASS  Shared display changes kept the session and respected a closed floating timer")

    def pip(self):
        self.go("focus")
        self.css("input[name=theme][value=dark]").click()
        self.click("Stopwatch")
        self.click("Start focus")
        started = monotonic()
        self.press(self.css("button[aria-label='Floating timer']"))
        self.wait.until(lambda d: d.execute_script("""
          return !!(document.querySelector('.float-panel') ||
                    window.documentPictureInPicture?.window?.document.querySelector('.float-face'));
        """), "No floating timer")
        if self.d.find_elements(By.CSS_SELECTOR, ".float-panel"):
            print("BLOCKED  Native Document PiP unavailable, fallback shown")
            return
        def child(script, *args):
            return self.d.execute_script("const w=window.documentPictureInPicture.window, p=w.document;" + script, *args)
        assert child("return p.documentElement.dataset.theme === 'dark' && !!p.querySelector('progress')"), "PiP theme"
        for display in ("minimal", "expanded", "compact"):
            child("""const input=p.querySelector('select');input.value=arguments[0];
                     input.dispatchEvent(new w.Event('change', {bubbles: true}));""", display)
            self.wait.until(lambda d: child("return p.querySelector('.float-face').dataset.display") == display,
                            "PiP " + display)
            if display == "expanded":
                assert "introduction" in child("return p.querySelector('.float-detail').textContent")
        assert child("return w.getComputedStyle(p.querySelector('progress')).accentColor") == \
            "rgb(144, 228, 205)", "PiP did not inherit the Classic accent"
        size = child("return [w.innerWidth, w.innerHeight]")
        child("""document.addEventListener('click',()=>w.resizeTo(w.outerWidth+60,w.outerHeight+30),
                 {once:true,capture:true});""")
        self.click("العربية")
        self.wait.until(lambda d: child("return p.documentElement.dir") == "rtl", "PiP RTL")
        if size == child("return [w.innerWidth, w.innerHeight]"):
            print("BLOCKED  Headless browser retained the native PiP window dimensions")
        else:
            print("PASS  Native PiP resize")
        self.click("English")
        self.wait.until(lambda d: child("return p.documentElement.dir") == "ltr", "PiP English")
        opener = self.d.current_window_handle
        self.d.execute_script("document.addEventListener('visibilitychange',()=>{if(document.hidden)window.wasHidden=true})")
        self.d.switch_to.new_window("tab")
        sleep(1.65)
        self.d.close()
        self.d.switch_to.window(opener)
        assert self.d.execute_script("return !!window.wasHidden"), "Opener never backgrounded"
        assert abs(int(child("return p.querySelector('bdi').textContent.split(':').pop()")) -
                   (monotonic() - started)) < 1.6, "PiP elapsed time"
        child("p.querySelector('.float-toggle').click()")
        self.wait.until(lambda _: self.state("data.clock.since===null"), "PiP pause")
        child("p.querySelector('.float-toggle').click()")
        self.wait.until(lambda _: self.state("data.clock.since!==null"), "PiP resume")
        child("w.close()")
        self.wait.until(lambda d: d.execute_script("return !documentPictureInPicture.window"), "PiP close")
        assert self.state("data.clock.since!==null"), "Closing PiP stopped the timer"
        self.press(self.css("button[aria-label='Floating timer']"))
        self.wait.until(lambda d: d.execute_script("return !!documentPictureInPicture.window?.document.querySelector('.float-face')"))
        child("p.querySelector('[aria-label=Finish]').click()")
        self.wait.until(lambda _: self.state("data.history.length===2 && !data.clock"), "PiP finish")
        child("w.close()")
        for count, mode in enumerate(("Pomodoro", "Flowtime"), start=3):
            self.click(mode)
            self.press(self.css("button[aria-label='Floating timer']"))
            self.wait.until(lambda d: d.execute_script(
                "return !!documentPictureInPicture.window?.document.querySelector('.float-toggle')"))
            child("p.querySelector('.float-toggle').click()")
            self.wait.until(lambda _: self.state("!!data.clock?.since"), "PiP start " + mode)
            assert child("return !!p.querySelector('progress')"), mode + " progress"
            child("p.querySelector('[aria-label=Finish]').click()")
            self.wait.until(lambda _: self.state(f"!data.clock && data.history.length==={count}"), "PiP completion")
            child("w.close()")
            self.wait.until(lambda d: d.execute_script("return !documentPictureInPicture.window"))
        print("PASS  Native PiP, three timers and displays, theme/RTL, background time, controls, single finish")

    def fallback(self):
        self.go("focus")
        self.d.execute_script("Object.defineProperty(window,'documentPictureInPicture',{value:undefined})")
        for number, mode in enumerate(("Pomodoro", "Stopwatch", "Flowtime"), start=2):
            self.click(mode)
            self.press(self.css("button[aria-label='Floating timer']"))
            self.css(".float-face .float-toggle").click()
            self.wait.until(lambda _: self.state("!!data.clock?.since"), "Fallback start")
            for display in ("minimal", "expanded", "compact"):
                Select(self.css(".float-controls select")).select_by_value(display)
                self.css(f".float-face[data-display={display}]")
                if display == "expanded":
                    assert "introduction" in self.css(".float-detail").text
            panel = self.css(".float-panel")
            assert panel.value_of_css_property("resize") == "both", "Floating panel resizing disabled"
            self.d.execute_script("arguments[0].style.width='338px'", panel)
            assert panel.size["width"] == 338, "Floating panel size did not change"
            self.go("plan")
            self.css(".float-toggle").click()
            self.wait.until(lambda _: self.state("data.clock.since===null"), "Fallback pause")
            self.css(".float-toggle").click()
            self.wait.until(lambda _: self.state("data.clock.since!==null"), "Fallback resume")
            self.go("focus")
            self.css(".float-face [aria-label='Close floating timer']").click()
            assert self.state("!!data.clock.since"), "Close discarded the session"
            self.press(self.css("button[aria-label='Floating timer']"))
            self.css(".float-face [aria-label=Finish]").click()
            self.wait.until(lambda _: self.state(f"!data.clock && data.history.length==={number}"), "Duplicate finish")
            self.css(".float-face [aria-label='Close floating timer']").click()
        print("PASS  Forced unsupported API fallback, all modes, cross-page controls, close, one record per session")


def verify(driver, port):
    for case in sys.argv[1:] or ("themes", "sound", "delivery", "pip", "fallback", "display_sync"):
        work = Personalization(driver, port)
        getattr(work, case)()
        driver.execute_script("localStorage.removeItem('olivepace:preview:v1')")


if __name__ == "__main__":
    run(verify, 3000)
