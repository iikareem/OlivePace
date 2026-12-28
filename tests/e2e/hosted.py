"""Selenium journeys against a real, explicitly authorized OlivePace test project."""
from __future__ import annotations

import getpass
import re
import secrets
import sys
import time
from urllib.parse import parse_qs, urlsplit

from selenium import webdriver
from selenium.common.exceptions import TimeoutException
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import WebDriverWait

from setup_support import Blocked, Failed, PUBLIC, child_env
from workspace import Workspace

ORIGIN = "http://127.0.0.1:3100"


def require(condition, detail):
    if not condition:
        raise Failed(detail)


def marker(name):
    return f"OP QA {name} {secrets.token_hex(5)}"


class Delivery:
    """Respect provider cooldowns and bound each interactive run to at most four sends."""
    def __init__(self, config):
        self.expiry = config.get("expiry") or 0
        self.cooldown = max(60, config.get("resend") or 60)
        self.remaining = min(4, config.get("limit") or 2)
        self.next_send = {}

    def send(self, key, action):
        if not sys.stdin.isatty():
            raise Blocked("use an interactive terminal for hidden OTP entry")
        if self.remaining <= 0:
            raise Blocked("email allowance reached, resume after the provider reset")
        delay = self.next_send.get(key, 0) - time.monotonic()
        if delay > 0:
            time.sleep(delay + 1)
        self.remaining -= 1
        action()
        self.next_send[key] = time.monotonic() + self.cooldown

    @staticmethod
    def read(key):
        code = getpass.getpass(f"Test inbox {key}, six-digit code (hidden, blank to skip): ").strip()
        if not re.fullmatch("[0-9]{6}", code):
            raise Blocked("six-digit code not supplied")
        return code


class Session(Workspace):
    """Each instance uses a separate temporary Chrome user data directory."""
    def __init__(self, project, probe, delivery, *, guard_only=False):
        self.provider = project.env[PUBLIC[0]].rstrip("/")
        self.delivery = delivery
        self.url = ORIGIN + "/today"
        self.owner = None
        options = webdriver.ChromeOptions()
        for flag in ("--headless=new", "--window-size=1280,900", "--disable-background-networking", "--lang=en"):
            options.add_argument(flag)
        options.add_experimental_option("prefs", {"profile.default_content_setting_values.notifications": 2,
                                                   "credentials_enable_service": False,
                                                   "profile.password_manager_enabled": False})
        self.d = webdriver.Chrome(service=Service(env=child_env()), options=options)
        self.wait = WebDriverWait(self.d, 18, poll_frequency=.25)
        try:
            self.d.set_script_timeout(25)
            self.d.execute_cdp_cmd("Page.addScriptToEvaluateOnNewDocument", {"source": probe})
            if guard_only:
                self.d.get(ORIGIN + "/offline")
            else:
                self.d.get(ORIGIN + "/sign-in")
                self.css("input#email")
        except BaseException:
            self.d.quit()
            raise

    def probe(self, fn, *args):
        require(self.d.current_url.split("/", 3)[:3] == ORIGIN.split("/"), "unexpected probe origin")
        result = self.d.execute_async_script("""
            const [name,params,done]=arguments;
            Promise.resolve().then(()=>window.OliveTest[name](...params))
                .then(value=>done({value})).catch(()=>done({failed:true}));
        """, fn, args)
        require(result and not result.get("failed"), "browser verification failed")
        return result.get("value")

    def status(self, label="Synced"):
        def reached(driver):
            if driver.execute_script("return window.OliveTest?.refusedWorkspace()"):
                raise Blocked("existing workspace is not an idle synthetic test account")
            return any(e.text == label for e in driver.find_elements(By.CSS_SELECTOR, ".sync-info [role=status]"))
        self.wait.until(reached)

    def snapshot(self, timer=""):
        self.status()
        result = self.probe("snapshot", timer)
        require(result and result["synchronized"], "device and server revisions differ")
        return result

    def otp(self, key, email, exercise_expiry=False):
        self.owner = None
        self.css("#email").send_keys(email)

        def send(resend=False):
            if resend:
                self.click("Resend")
            else:
                self.css("button[type=submit]").click()
            self.wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, "form [role=alert]") or
                            d.find_elements(By.CSS_SELECTOR, "#otp:enabled"))
            if self.d.find_elements(By.CSS_SELECTOR, "form [role=alert]"):
                raise Blocked("provider rejected send or reached a rate limit")
            return time.monotonic()

        self.delivery.send(key, send)
        sent = time.monotonic()
        if exercise_expiry:
            code = self.delivery.read(key)
            delay = max(0, sent + self.delivery.expiry + 2 - time.monotonic())
            if delay:
                print(f"Waiting {int(delay) + 1}s for real OTP expiry", flush=True)
                time.sleep(delay)
            self.css("#otp").send_keys(code)
            self.click("Verify code")
            self.css("form [role=alert]")
            require(self.probe("rejectedExpiredCode"), "missing provider OTP expiry response")
            self.delivery.send(key, lambda: send(True))
        self.css("#otp").send_keys(self.delivery.read(key))
        self.click("Verify code")
        self.wait.until(lambda d: d.current_url.startswith(self.url)
                        or d.find_elements(By.CSS_SELECTOR, "form [role=alert]"))
        if not self.d.current_url.startswith(self.url):
            raise Blocked("OTP rejected or expired")
        self.status()
        self.owner = self.probe("identity", email)
        require(self.owner, "verified OTP identity or unique profile missing")
        self.d.refresh()
        self.status()
        require(self.probe("identity", email) == self.owner, "verified session did not survive reload")
        require(self.probe("bound", self.owner), "verified account was not bound to the device")
        self.go("today")

    def google_redirect(self):
        self.click("Continue with Google")
        try:
            self.wait.until(lambda d: urlsplit(d.current_url).hostname == "accounts.google.com")
        except TimeoutException:
            raise Blocked("Google consent endpoint unreachable") from None
        url = urlsplit(self.d.current_url)
        expected = self.provider + "/auth/v1/callback"
        require(url.scheme == "https" and parse_qs(url.query).get("redirect_uri") == [expected],
                "Google redirect URI does not match the test project")

    def google_proof(self):
        state = self.snapshot()
        if not state["synthetic"]:
            raise Blocked("Google handoff requires an idle synthetic account")
        start = state["serverMs"]
        title = marker("Google")
        answer = input(f"Private window: open {ORIGIN}/sign-in, Continue with Google as A, "
                       f"add the Today task '{title}', wait for Synced, sign out, "
                       "then enter OK (blank to skip): ")
        if answer.strip().lower() != "ok":
            raise Blocked("Google consent or test task pending")
        require(self.probe("googleProof", start, title), "Google and OTP did not prove one verified profile")

    def signout(self):
        self.status()
        self.go("settings")
        self.click("Sign out")
        self.click("Confirm")
        self.css("#email")
        require(self.probe("cleared", self.owner), "sign-out left a device account cache")
        self.d.get(self.url)
        self.css("#email")
        require(self.d.current_url.startswith(ORIGIN + "/sign-in"), "protected route reopened after sign-out")

    def task(self, title, links=()):
        self.go("today")
        self.click("Add task")
        self.css("dialog input[name=title]").send_keys(title)
        for name in links:
            self.press(self.xpath(f"//dialog//label[normalize-space(.)='{name}']/input"))
        self.click("Save task")
        self.control(title)

    def control(self, title):
        return self.css(f"button[aria-label='{title}']")

    def rename(self, title, suffix):
        self.press(self.xpath(f"//button[span[normalize-space(.)='{title}']]"))
        self.css("dialog input[name=title]").send_keys(Keys.END, suffix)
        self.click("Save task")
        self.control(title + suffix)

    def linked_task(self):
        goal, habit, title = (marker(name) for name in ("Publish portfolio", "Portfolio practice", "Write the project introduction"))
        for page, kind, value in (("goals", "goal", goal), ("habits", "habit", habit)):
            self.go(page)
            self.click("Add " + kind)
            self.css("dialog input[name=title]").send_keys(value)
            if kind == "habit":
                self.css("dialog input[name=target]").send_keys(Keys.CONTROL, "a", Keys.NULL, "3")
            self.click("Save " + kind)
            self.status()
        self.task(title, (habit, goal))
        self.status()
        return title, habit, goal


def shared_only(first, second):
    require(first.owner == second.owner and first.d.session_id != second.d.session_id,
            "independent sessions did not resolve to account A")
    first.go("today")
    second.go("today")
    for app in (first, second):
        if not app.snapshot()["synthetic"]:
            raise Blocked("use dedicated synthetic data and an idle, default Pomodoro")


def realtime(first, second):
    shared_only(first, second)
    require(second.probe("watch"), "Realtime subscription unavailable")
    title = marker("Realtime")
    first.task(title)
    revision = first.snapshot()["revision"]
    second.control(title)
    second.wait.until(lambda _: second.probe("seen", revision))
    require(second.snapshot()["revision"] == revision, "Realtime update revision mismatch")


def isolated(first, other):
    require(first.owner != other.owner, "inboxes resolved to the same account")
    require(first.probe("isolated", other.owner) and other.probe("isolated", first.owner),
            "cross-account profile read or RPC succeeded")


def isolated_events(first, other):
    for app, peer in ((first, other), (other, first)):
        if not app.snapshot()["synthetic"]:
            raise Blocked("use two dedicated synthetic accounts for Realtime isolation")
        require(app.probe("watch", peer.owner), "isolation subscription unavailable")
    # Own changes are positive controls on each subscription. Observe another
    # own event after the remote write to avoid relying on a fixed sleep.
    for app in (first, other, first):
        app.task(marker("Isolation"))
        revision = app.snapshot()["revision"]
        app.wait.until(lambda _: app.probe("seen", revision))
    require(first.probe("privateEvents") and other.probe("privateEvents"),
            "foreign Realtime update received")


def timer(first, second, complete=False):
    shared_only(first, second)
    title, habit, goal = first.linked_task()
    second.control(title)
    if not complete:
        first.press(first.control("Timer settings"))
        first.click("Next session")
        first.css("dialog input[name=duration]").send_keys(Keys.CONTROL, "a", Keys.NULL, "1")
        first.click("Apply")
        first.status()
    before = first.snapshot()["history"]
    first.press(first.control("Focus on " + title))
    second.xpath("//button[normalize-space(.)='Pause']")
    session = first.snapshot()["clock"]
    require(session and second.snapshot()["clock"] == session, "timer start mismatch")
    if complete:
        WebDriverWait(second.d, 615, poll_frequency=.25).until(
            lambda d: d.find_element(By.CSS_SELECTOR, ".dial .digits").text == "15:00")
    second.click("Pause")
    first.xpath("//button[normalize-space(.)='Resume']")
    require(first.snapshot()["paused"] and second.snapshot()["paused"], "pause did not propagate")
    held = first.css(".dial .digits").text
    if complete:
        require(held == "15:00", "unexpected remaining time after ten minutes")
    time.sleep(300 if complete else 2)
    require(first.css(".dial .digits").text == second.css(".dial .digits").text == held,
            "paused duration changed")
    second.click("Resume")
    first.xpath("//button[normalize-space(.)='Pause']")
    require(not first.snapshot()["paused"], "resume did not propagate")
    WebDriverWait(first.d, 930 if complete else 85, poll_frequency=1).until(
        lambda d: d.find_element(By.CSS_SELECTOR, ".dial .digits").text == "00:00")
    second.wait.until(lambda d: d.find_element(By.CSS_SELECTOR, ".dial .digits").text == "00:00")
    first.click("Finish")
    second.xpath("//button[normalize-space(.)='Start focus']")
    left = first.snapshot(session)
    require(first.probe("replay", session), "completed-session operation was not idempotent")
    right = second.snapshot(session)
    for result in (left, right, first.snapshot(session)):
        require(result["count"] == result["saved"] == 1 and result["history"] == before + 1
                and result["total"] == result["localTotal"] == (1500000 if complete else 60000)
                and result["split"]
                and result["revision"] == left["revision"] and not result["clock"],
                "duplicate, missing interval, counted pause or inconsistent session totals")
    require(second.control(habit).get_attribute("aria-checked") == "true"
            and first.control(title).get_attribute("aria-checked") == "false",
            "focus credit did not precede task completion")
    second.go("goals")
    progress = f"progress[aria-label='{goal}']"
    require(second.css(progress).get_property("value") == 0, "premature goal credit")
    first.go("focus")
    first.press(first.xpath(f"//button[contains(@class,'item-link') and contains(.,'{title}')]"))
    first.css("dialog textarea[name=note]").send_keys("Add the comparison image")
    first.click("Save")
    first.status()
    second.go("focus")
    second.xpath(f"//button[contains(@class,'item-link') and contains(.,'{title}')"
                 " and contains(.,'Add the comparison image')]")
    second.go("goals")
    first.go("today")
    first.press(first.control(title))
    second.wait.until(lambda _: second.css(progress).get_property("value") == 1)
    return ("25" if complete else "1") + " min, exact replay, note, linked habit then goal"


def offline(first, second, server):
    shared_only(first, second)
    title = marker("Offline")
    first.wait.until(lambda d: d.execute_script("return !!navigator.serviceWorker.controller"))
    first.d.set_network_conditions(offline=True, latency=0, throughput=0)
    try:
        first.task(title)
        first.status("Offline. Changes are waiting to sync.")
        first.wait.until(lambda _: first.probe("queued", first.owner))
        server.stop()
        first.d.refresh()
        first.control(title)
        first.status("Offline. Changes are waiting to sync.")
        require(first.probe("resumeObserver", first.owner), "offline restart lost the verified draft")
    finally:
        try:
            if server.process is None:
                server.start()
        finally:
            first.d.delete_network_conditions()
    first.status()
    second.control(title)
    second.status()
    first.d.set_network_conditions(offline=True, latency=0, throughput=0)
    try:
        first.rename(title, " local")
        first.status("Offline. Changes are waiting to sync.")
        second.rename(title, " remote")
        second.status()
    finally:
        first.d.delete_network_conditions()
    first.press(first.xpath("//dialog//section[h2[.='Server']]//button[normalize-space(.)='Use this version']"))
    first.control(title + " remote")
    first.status()
    first.rename(title + " remote", " resolved")
    first.status()
    second.control(title + " remote resolved")
    second.status()
    return "signed-in outage, queued restart, reconnect, conflict and subsequent write"
