"""Regenerate the GitHub gallery from a fresh local preview. No account or visual overrides."""
from math import ceil
from pathlib import Path
from struct import unpack
import sys

from browser import run
from workspace import Workspace


OUT = Path(__file__).resolve().parents[2] / "docs/screenshots"
# File, route, palette, appearance, language, primary visible content.
SCENES = {
    "today": ("today", "classic", "dark", "en", "[data-dashboard]"),
    "plan": ("plan", "olive", "light", "en", ".plan-grid"),
    "insights": ("insights", "ocean", "light", "en", ".hour-chart"),
    "focus-mobile": ("focus", "lavender", "light", "en", ".timer-panel"),
    "today-ar": ("today", "classic", "dark", "ar-EG", ".daily-focus"),
    "garden-mobile": ("garden", "sand", "light", "en", ".garden-scene"),
}


def fixture(driver):
    return driver.execute_script("""
        const data = JSON.parse(localStorage.getItem('olivepace:preview:v1'));
        const today = new Date();
        const minute = 60000;
        const at = (ago,hour) => new Date(today.getFullYear(),today.getMonth(),
          today.getDate()-ago,hour,0,0).getTime();
        const date = ms => {
          const d = new Date(ms);
          return new Date(ms - d.getTimezoneOffset()*minute).toISOString().slice(0,10);
        };
        data.tasks.slice(0,3).forEach((item,i) => {
          item.dueTime = ['11:00','15:00','18:00'][i];
          const from = at(0,[10,14,17][i]);
          data.blocks.push({id:'block-'+i, taskId:item.id, title:item.title,
                            from, to:from+item.minutes*minute});
        });
        data.inbox.push({id:'idea',title:'Collect feedback on the first draft'});
        const activities = ['Writing','Visual design','Reading','Planning'];
        for (let day = 1; day <= 31; day++) {
          if (day % 8 === 0) continue;
          for (let j = 0; j < 1 + (day % 3); j++) {
            const index = (day+j) % 4;
            const task = data.tasks[index];
            const from = at(day,7 + day % 4 + j*4);
            const to = from + [25,40,15,20][index]*minute;
            data.history.push({
              id:'session-'+day+'-'+j,mode:'stopwatch',day:date(from),finished:to,
              activity:activities[index],rating:3 + ((day + j*2) % 3),
              intervals:[{from, to, taskId:task.id, category:task.category}]
            });
          }
        }
        for (const [i,h] of data.habits.entries()) {
          h.since = date(at(32,12));
          for (let d=3;d<30;d++) if ((d+i) % (i+2)) h.checks.push(date(at(d,12)));
        }
        data.history.sort((a,b)=>b.finished-a.finished);
        return data;
    """)


def viewport(driver, width, height, phone):
    driver.execute_cdp_cmd("Emulation.setDeviceMetricsOverride", {
        "width": width, "height": height, "deviceScaleFactor": 2 if phone else 1.5, "mobile": phone,
    })


def capture(driver, port):
    app = Workspace(driver, port)
    assert driver.current_url == app.url and app.state("data.history[0].id") == "sample-session"
    data = fixture(driver)
    OUT.mkdir(parents=True, exist_ok=True)
    for name in sys.argv[1:] or SCENES:
        page, palette, theme, language, selector = SCENES[name]
        phone = name.endswith(("-mobile", "-ar"))
        width, height = (430, 932) if phone else (1440, 990)
        viewport(driver, width, height, phone)
        driver.execute_script("""
          const [record, page, palette, theme, language] = arguments;
          Object.assign(record, {palette, theme, language});
          if (page === 'today' || page === 'focus') {
            const count = page === 'today';
            const mode = count ? 'pomodoro' : 'flowtime';
            const since = Date.now() - (count ? 452000 : 781000);
            Object.assign(record.profile, {mode,background:count?'plain':'morning'});
            record.clock = {
              id:'sample-focus',mode,phase:'focus',started:since,since,
              taskId:record.selected,intervals:[],target:count?1500000:null,settings:record.profile
            };
          }
          const key = 'olivepace:preview:v1', newValue = JSON.stringify(record);
          localStorage.setItem(key, newValue);
          dispatchEvent(new StorageEvent('storage',{key,newValue}));
          location.hash = page;
        """, data, page, palette, theme, language)
        app.css(f"html[lang='{language}'][data-palette='{palette}'][data-theme='{theme}'] {selector}")
        if page == "insights":
            app.click("Month")
            if driver.execute_script("return new Date().getDate() < 7"):
                app.press(app.css("button[aria-label='Previous period']"))
            app.click("Activity")
            app.css(".heatmap button:nth-child(28)")
            app.css("progress[aria-label='Writing']")
        if not phone:
            bottom = driver.execute_script("""
              const rect = el => el.getBoundingClientRect().bottom;
              if (location.hash !== '#insights') return rect(document.querySelector(arguments[0])) + scrollY;
              const columns = document.querySelectorAll('.today-grid > .op-stack');
              return Math.max(rect(columns[0].firstElementChild),rect(columns[1].children[1])) + scrollY;
            """, selector)
            height = max(800, ceil(bottom) + (10 if page == "insights" else 36))
            viewport(driver, width, height, phone)
        assert driver.execute_async_script("""
            const done = arguments[arguments.length-1];
            document.activeElement.blur();
            window.scrollTo({top:0,behavior:'instant'});
            const images = ['/olivepace.svg','/grove-morning.webp','/grove-evening.webp'].map(url=>{
              const img=new Image(); img.src=url; return img.decode();
            });
            Promise.all([document.fonts.ready,...images]).then(()=>setTimeout(()=>done(true),280),
              ()=>done(false));
        """), "Missing preview assets for " + name
        app.fits(name)
        assert driver.execute_script("""
          const el = document.querySelector(arguments[0]).getBoundingClientRect();
          const bar = document.querySelector('.bottom-bar');
          const limit = bar.clientHeight ? bar.getBoundingClientRect().top : innerHeight;
          return location.pathname === '/preview' && scrollY === 0 &&
            document.documentElement.dir === arguments[1] && !document.querySelector('[role=alert]') &&
            !document.body.innerText.includes('@') && el.top > 0 && el.bottom <= limit + 1;
        """, selector, "rtl" if language == "ar-EG" else "ltr"), "Check visible content for " + name
        image = driver.get_screenshot_as_png()
        w, h = unpack(">II", image[16:24])
        assert w >= width and h >= height and len(image) > 20000, "Incomplete capture " + name
        (OUT / (name + ".png")).write_bytes(image)
        print(f"PASS  {name} {w}x{h} · {len(image)//1024} KiB")


if __name__ == "__main__":
    run(capture, 3000)
