"""Exercise the production shell on loopback with synthetic browser profiles."""

import socket
import subprocess
import time
import unittest

from playwright.sync_api import expect, sync_playwright


class SignInShell(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        host = "127.0.0.1"
        with socket.socket() as sock:
            sock.bind((host, 0))
            port = sock.getsockname()[1]
        cls.origin = f"http://{host}:{port}"
        server = subprocess.Popen([
            "node", "node_modules/next/dist/bin/next", "start",
            "--hostname", host, "--port", str(port),
        ])
        cls.addClassCleanup(server.wait, timeout=10)
        cls.addClassCleanup(server.terminate)
        deadline = time.monotonic() + 20
        while True:
            if server.poll() is not None or time.monotonic() >= deadline:
                raise RuntimeError("The local production server did not start")
            try:
                with socket.create_connection((host, port), timeout=1):
                    break
            except OSError:
                time.sleep(0.1)

        playwright = sync_playwright().start()
        cls.addClassCleanup(playwright.stop)
        cls.browser = playwright.chromium.launch()
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.page = self.browser.new_page(
            base_url=self.origin, color_scheme="light", reduced_motion="reduce"
        )
        self.addCleanup(self.page.close)
        self.errors = []
        self.page.on("pageerror", lambda error: self.errors.append(str(error)))
        self.page.on(
            "console",
            lambda msg: self.errors.append(msg.text) if msg.type == "error" else None,
        )

    def tearDown(self):
        self.assertEqual(self.errors, [])

    def test_signed_out_routes_redirect_before_rendering(self):
        for locale in ("en", "ar-EG"):
            self.page.context.add_cookies([
                {"name": "olivepace-locale", "value": locale, "url": self.origin}
            ])
            for path in ("/", "/today"):
                with self.subTest(locale=locale, path=path):
                    response = self.page.request.get(path, max_redirects=0)
                    self.assertEqual(response.status, 307)
                    self.assertEqual(response.headers["location"], "/sign-in")
                    self.page.goto(path)
                    expect(self.page).to_have_url(self.origin + "/sign-in")
                    expect(self.page.locator("html")).to_have_attribute("lang", locale)

    def test_keyboard_and_preference_persistence(self):
        page = self.page
        page.goto("/sign-in")
        page.keyboard.press("Tab")
        language = page.get_by_role("button", name="العربية")
        expect(language).to_be_focused()
        page.keyboard.press("Enter")
        expect(page.locator("html")).to_have_attribute("dir", "rtl")
        page.keyboard.press("Tab")
        page.keyboard.press("ArrowLeft")
        expect(page.locator("html")).to_have_attribute("data-theme", "light")
        page.keyboard.press("ArrowLeft")
        expect(page.locator("html")).to_have_attribute("data-theme", "dark")
        page.reload()
        root = page.locator("html")
        expect(root).to_have_attribute("lang", "ar-EG")
        expect(root).to_have_attribute("dir", "rtl")
        expect(root).to_have_attribute("data-theme", "dark")
        page.get_by_role("button", name="English").click()
        expect(root).to_have_attribute("dir", "ltr")
        expect(root).to_have_attribute("data-theme", "dark")

    def test_system_changes_and_explicit_override(self):
        page = self.page
        page.goto("/sign-in")
        body = page.locator("body")
        light = body.evaluate("node => getComputedStyle(node).backgroundColor")
        page.emulate_media(color_scheme="dark")
        expect(body).not_to_have_css("background-color", light)
        page.get_by_role("radio", name="Light").check()
        expect(body).to_have_css("background-color", light)
        page.get_by_role("radio", name="System").check()
        expect(body).not_to_have_css("background-color", light)

    def test_selected_theme_stays_distinct_in_forced_colors(self):
        page = self.page
        page.emulate_media(forced_colors="active")
        page.goto("/sign-in")
        page.get_by_role("radio", name="Dark").check()
        page.keyboard.press("Shift+Tab")
        selected = page.locator("input:checked + .theme-icon")
        expect(selected).not_to_have_css("outline-style", "none", timeout=1000)

    def assert_layout(self, width, language_label):
        page = self.page
        self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
        language = page.get_by_role("button", name=language_label)
        expect(language).to_have_accessible_name(language.inner_text().strip())
        banner = page.get_by_role("banner")
        same_row = banner.evaluate("""
            header => {
                const [brand, controls] = Array.from(
                    header.children, el => el.getBoundingClientRect()
                )
                return brand.bottom > controls.top && brand.top < controls.bottom
            }
        """)
        self.assertTrue(same_row, "The wordmark and controls must share one row")
        if width <= 768:
            self.assertAlmostEqual(
                page.locator(".grove").bounding_box()["width"],
                banner.bounding_box()["width"],
                delta=1,
            )
        controls = page.locator('button, input[type="radio"]')
        self.assertTrue(controls.evaluate_all(
            "els => els.every(el => el.offsetWidth >= 44 && el.offsetHeight >= 44)"
        ))

    def test_responsive_sign_in(self):
        page = self.page
        page.goto("/sign-in")
        for locale, direction, heading, email, code, google in (
            ("en", "ltr", "Sign in", "Email address", "Send me a code", "Continue with Google"),
            ("ar-EG", "rtl", "سجّل دخولك", "الإيميل", "ابعتلي كود", "كمّل بحساب Google"),
        ):
            if locale == "ar-EG":
                page.get_by_role("button", name="العربية").click()
            expect(page.locator("html")).to_have_attribute("dir", direction)
            expect(page.locator("#preview-note")).to_contain_text(
                "isn’t available" if locale == "en" else "مش متاح"
            )
            for theme in ("light", "dark"):
                page.locator(f'input[value="{theme}"]').check()
                for width, height in ((320, 568), (390, 844), (768, 1024), (1440, 900)):
                    with self.subTest(locale=locale, theme=theme, width=width):
                        page.set_viewport_size({"width": width, "height": height})
                        self.assert_layout(width, "العربية" if locale == "en" else "English")
                        expect(page.get_by_role("heading", name=heading)).to_be_visible()
                        expect(page.locator("#preview-note")).to_be_visible()
                        field = page.get_by_label(email)
                        expect(field).to_be_disabled()
                        expect(field).to_have_css("direction", "ltr")
                        for label in (code, google):
                            button = page.get_by_role("button", name=label)
                            expect(button).to_be_visible()
                            expect(button).to_be_disabled()
