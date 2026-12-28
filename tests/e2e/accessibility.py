"""Release-level automatic WCAG checks on the isolated bilingual workspace."""
import sys
from pathlib import Path

from browser import run
from workspace import Workspace


def check(driver, port):
    app = Workspace(driver, port)
    axe = Path("node_modules/axe-core/axe.min.js").read_text(encoding="utf-8")
    results = []
    for language, theme, width in (("en", "light", 1280), ("ar-EG", "dark", 390)):
        driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
            "width": width, "height": 880, "deviceScaleFactor": 1, "mobile": width < 600,
        })
        if driver.execute_script("return document.documentElement.lang") != language:
            app.css(f"button[lang='{language}']").click()
        app.css(f"input[name=theme][value={theme}]").click()
        app.css(f"html[lang='{language}'][data-theme={theme}] .workspace")
        driver.execute_script(axe)
        for page in sys.argv[1:] or ("today", "focus", "plan", "habits", "goals", "insights", "garden", "settings"):
            app.go(page, mobile=width < 600)
            if page == "insights":
                # Any adjacent hours can become enabled as a session crosses an hour.
                targets = driver.execute_script("""
                    return [...document.querySelectorAll('.hour-chart button')].map(b=>b.getBoundingClientRect().width);
                """)
                if len(targets) != 24 or min(targets) < 24:
                    results.append(f"{language}/insights target-size hourly controls")
            issues = driver.execute_async_script("""
                const done=arguments[arguments.length-1];
                const transitions=document.getAnimations().filter(a=>a instanceof CSSTransition);
                Promise.allSettled([document.fonts.ready,...transitions.map(a=>a.finished)])
                  .then(()=>window.axe.run(
                    {exclude:[['nextjs-portal']]},
                    {runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']},
                     resultTypes:['violations']}
                )).then(report=>done(report.violations.map(v=>[v.id,v.nodes[0].target.join(' '),v.nodes[0].failureSummary])))
                  .catch(()=>done(null));
            """)
            if issues is None:
                raise RuntimeError("axe failed to run")
            results.extend(f"{language}/{page} {rule} {selector[:60]} {detail.splitlines()[-1][:130]}"
                           for rule, selector, detail in issues)
    if results:
        print("FAIL  " + " | ".join(results[:8]).encode("ascii", "replace").decode())
        raise SystemExit(1)
    print("PASS  Automated WCAG checks in English and Egyptian Arabic")


if __name__ == "__main__":
    run(check, 3000)
