"""Target the development preview using a temporary, isolated Chrome profile."""

from browser import run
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


if __name__ == "__main__":
    run(smoke, 3000)
