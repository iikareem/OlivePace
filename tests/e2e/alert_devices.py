"""Two independent Chrome profiles, real Web Audio, synthetic snapshot transport.

Only localhost /preview is used. This test does not establish hosted Realtime
delivery, native OS presentation or physical two-device acceptance.
"""
from time import sleep

from browser import run
from selenium import webdriver
from selenium.webdriver.support.ui import Select
from workspace import Workspace


def instrument(app):
    app.d.execute_script("""
      window.cues = [];
      window.alertRequests = [];
      const start = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function(...args) {
        window.cues.push(this.frequency.value);
        return start.apply(this, args);
      };
      if ('Notification' in window) {
        window.Notification = new Proxy(window.Notification, {construct(target,args) {
          const result = Reflect.construct(target, args);
          window.alertRequests.push({silent: args[1].silent, tag: args[1].tag});
          return result;
        }});
      }
    """)


def load(app, record):
    # Emulate a received profile snapshot without touching production or
    # transferring device-level consent, local ID, delivery ledger or cookies.
    app.d.execute_script("""
      const key = 'olivepace:preview:v1';
      const record = arguments[0];
      record.notifications = JSON.parse(localStorage.getItem(key)).notifications;
      const newValue = JSON.stringify(record);
      localStorage.setItem(key,newValue);
      window.dispatchEvent(new StorageEvent('storage',{key,newValue}));
    """, record)
    app.wait.until(lambda d: d.execute_script(
        "return document.querySelector('.timer-panel') || document.querySelector('.sound-settings')") is not None)


def advance(a, b, owner, expected, *, skip=False):
    record = a.state("data")
    clock = record["clock"]
    # Keep synthetic sessions disjoint. Repeatedly backdating a full minute
    # would overlap recorded focus intervals and invalidate the next snapshot.
    clock["target"] = 500 if skip else 3000
    clock["since"] = clock["started"] = a.d.execute_script("return Date.now()") - (2700 if skip else 100)
    for app in (a, b):
        app.d.execute_script("window.cues.length = window.alertRequests.length = 0")
        load(app, record)
    for app in (a, b):
        phase = clock.get("breakKind", clock["phase"])
        label = "A" if app is a else "B"
        assert not app.d.execute_script("return !!document.querySelector('.workspace [role=alert]')"), \
            f"Invalid {phase} snapshot in profile {label}"
        app.wait.until(lambda d: app.css(".timer-panel .digits").text == "00:00",
                       f"Timer deadline, {phase} in profile {label}")
    sleep(.5)
    for app in (a, b):
        voices, requests = app.d.execute_script("return [cues,alertRequests]")
        wanted = expected if not skip and app is owner else []
        assert voices == wanted, f"{clock['phase']} expected {len(wanted)} voices, received {len(voices)}"
        sent = not skip and app is b and app is owner and app.state("data.notifications")
        assert requests == ([{"tag": clock["id"], "silent": True}] if sent else []), "Notification routing"


def verify(driver, port):
    a = Workspace(driver, port)
    options = webdriver.ChromeOptions()
    options.add_argument("--headless=new")
    options.add_argument("--window-size=1280,900")
    options.add_argument("--disable-background-networking")
    # Exercise browser notification consent in a fresh disposable profile.
    options.add_experimental_option("prefs", {"profile.default_content_setting_values.notifications": 1})
    with webdriver.Chrome(options=options) as second:
        b = Workspace(second, port)
        instrument(a)
        instrument(b)
        for app in (a, b):
            app.go("settings")
        for phase, sound in (("focus", "digital"), ("short", "chime"), ("long", "alarm")):
            Select(a.css(f"select[name=cue-{phase}]")).select_by_value(sound)
        a.go("focus")
        a.click("Start focus")
        original = a.state("data.clock.alertDevice")
        load(b, a.state("data"))
        b.click("Use this device")
        b.click("Enable timer alerts")
        if b.d.execute_script("return window.Notification?.permission") == "granted":
            b.wait.until(lambda _: b.state("data.notifications"), "Permission not applied")
        else:
            print("BLOCKED  Browser notification consent unavailable in isolated profile")
        b.go("focus")
        selected = b.state("data.alertDevice")
        assert selected != original and b.state("data.clock.alertDevice") == original, "Election changed mid-phase"
        load(a, b.state("data"))
        advance(a, b, a, [960, 960])
        a.click("Start break")
        assert a.state("data.clock.breakKind") == "short" and a.state("data.clock.alertDevice") == selected
        advance(a, b, b, [710, 714, 1435])
        a.click("End break")
        record = a.state("data")
        record["rounds"] = record["profile"]["rounds"] - 1
        load(a, record)
        a.click("Start focus")
        advance(a, b, None, [], skip=True)
        a.click("Start break")
        assert a.state("data.clock.breakKind") == "long"
        advance(a, b, b, [834] * 4)
        assert not a.state("data.notifications"), "Device permission was copied"
        if b.state("data.notifications"):
            print("PASS  Browser Notification requests on elected profile only, independent of sound")
        print("PASS  Two isolated profiles, focus/short/long cues, mid-phase election and stale recovery (synthetic transport)")


if __name__ == "__main__":
    run(verify, 3000)
