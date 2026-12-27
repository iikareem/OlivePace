"""Run one targeted suite in an isolated, headless browser."""

import os
import sys

os.environ["SE_AVOID_STATS"] = "true"

from selenium import webdriver


def run(check, default_port):
    options = webdriver.ChromeOptions()
    options.add_argument("--headless=new")
    options.add_argument("--window-size=1280,900")
    options.add_argument("--disable-background-networking")
    options.add_experimental_option("prefs", {"profile.default_content_setting_values.notifications": 2})
    try:
        with webdriver.Chrome(options=options) as driver:
            check(driver, int(os.environ.get("OLIVEPACE_PORT", default_port)))
    except Exception as exc:
        message = str(exc).strip().splitlines()
        print("FAIL ", type(exc).__name__, message[0][:160] if message else "Timed out")
        sys.exit(1)
