"""Target the development preview using a temporary, isolated Chrome profile."""

import os
import sys

os.environ["SE_AVOID_STATS"] = "true"

from selenium import webdriver
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait


def button(driver, label):
    return driver.find_element(By.XPATH, f"//button[normalize-space(.)='{label}']")


def smoke(driver, port):
    wait = WebDriverWait(driver, 8)
    driver.get(f"http://127.0.0.1:{port}/preview")
    wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, ".timer-panel"))
    for mode in ("Pomodoro", "Stopwatch", "Flowtime"):
        button(driver, mode).click()
        button(driver, "Start focus").click()
        wait.until(lambda d: button(d, "Pause").is_enabled())
        if mode == "Pomodoro":
            wait.until(lambda d: d.find_element(By.CLASS_NAME, "digits").text != "25:00")
        button(driver, "Pause").click()
        if mode == "Pomodoro":
            driver.find_element(By.CSS_SELECTOR, ".sidebar a[href='#plan']").click()
            wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, ".active-strip"))
            driver.refresh()
            wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, ".active-strip"))
            driver.find_element(By.CSS_SELECTOR, ".active-strip").click()
        wait.until(lambda d: button(d, "Resume").is_enabled())
        button(driver, "Resume").click()
        button(driver, "Finish").click()
    print("PASS  Three timers, navigation and paused reload")


def main():
    options = webdriver.ChromeOptions()
    options.add_argument("--headless=new")
    options.add_argument("--window-size=1280,900")
    options.add_argument("--disable-background-networking")
    try:
        with webdriver.Chrome(options=options) as driver:
            smoke(driver, int(os.environ.get("OLIVEPACE_PORT", "3000")))
    except Exception as exc:
        message = str(exc).strip().splitlines()
        print("FAIL ", type(exc).__name__, message[0][:160] if message else "Timed out")
        sys.exit(1)


if __name__ == "__main__":
    main()
