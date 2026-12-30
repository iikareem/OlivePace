"""Run against a production build on loopback, without a signed-in account."""

import json
import socket
import subprocess
import time
from http.client import HTTPConnection
from browser import run
from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait


def production_checks(driver, port, server):
    origin = f"http://127.0.0.1:{port}"
    client = HTTPConnection("127.0.0.1", port, timeout=10)

    def get(path, expected=200):
        client.request("GET", path)
        res = client.getresponse()
        body = res.read()
        assert res.status == expected, f"{path} returned {res.status}"
        return res, body

    get("/preview", 404)
    res, _ = get("/today", 307)
    assert res.getheader("Location").endswith("/sign-in"), "Incorrect sign-out redirect"
    manifest = json.loads(get("/manifest.webmanifest")[1])
    assert manifest["start_url"] == "/today" and manifest["display"] == "standalone"
    for icon in manifest["icons"]:
        assert get(icon["src"])[1].startswith(b"\x89PNG"), "Invalid install icon"
    client.close()
    print("PASS  Production route guards and install manifest")

    wait = WebDriverWait(driver, 15)
    driver.set_network_conditions(offline=False, latency=150, download_throughput=750000,
                                  upload_throughput=250000)
    driver.get(origin + "/offline")
    wait.until(lambda d: d.execute_script("return !!navigator.serviceWorker.controller"),
               "Offline shell did not take control")
    paths = driver.execute_async_script("""
        const done=arguments[arguments.length-1];
        caches.keys().then(async names=>{
          const urls = [];
          for (const name of names) {
            const cache=await caches.open(name);
            for(const request of await cache.keys())urls.push(new URL(request.url).pathname);
          }
          done(urls);
        }).catch(()=>done([]));
    """)
    assert "/offline" in paths and any(p.startswith("/_next/static/") for p in paths)
    assert all(p.startswith("/_next/static/") or p in {"/offline", "/manifest.webmanifest"}
               or p.endswith((".png", ".svg", ".webp")) for p in paths), "Unexpected cache entry"
    driver.delete_network_conditions()
    errors = driver.execute_cdp_cmd("Page.getInstallabilityErrors", {})["installabilityErrors"]
    assert not errors, "Installability: " + ", ".join(e["errorId"] for e in errors)
    # A new build can take over while the app stays open, but never while
    # another tab has an unsubmitted form. Both pages use a disposable origin.
    first = driver.current_window_handle
    driver.switch_to.new_window("tab")
    second = driver.current_window_handle
    driver.get(origin + "/offline")
    wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, "a[href='/sign-in']"))
    driver.execute_script("""
        const form=document.createElement("form"), input=document.createElement("input");
        form.id="draft-test";form.append(input);document.body.append(form);
        input.value="local edit";
        input.dispatchEvent(new Event("input",{bubbles:true}));
    """)
    driver.switch_to.window(first)
    def simulate_release(suffix):
        return driver.execute_async_script("""
            const suffix=arguments[0],done=arguments[arguments.length-1];
            navigator.serviceWorker.register('/sw.js?'+suffix,{scope:'/',updateViaCache:'none'})
              .then(reg=>{
                const w=reg.installing||reg.waiting;
                if(!w)return done(false);
                const test=()=>{
                  if(w.state==='installed')done(true);
                  if(w.state==='redundant')done(false);
                };
                w.addEventListener("statechange",test);test();
              }).catch(()=>done(false))
        """,suffix)
    assert simulate_release("auto=1"), "Could not stage a worker"
    driver.execute_script("sessionStorage.setItem('autoUpdateCheck','yes');window.oldPage=true")
    time.sleep(4)
    assert driver.execute_script("return window.oldPage && !navigator.serviceWorker.controller.scriptURL.includes('auto=1')"), "Draft interrupted"
    driver.switch_to.window(second)
    driver.execute_script("document.getElementById('draft-test').remove()")
    driver.switch_to.window(first)
    WebDriverWait(driver, 50).until(lambda d: d.execute_script("""
        return !window.oldPage && sessionStorage.getItem("autoUpdateCheck")==='yes' &&
          navigator.serviceWorker.controller?.scriptURL.endsWith('auto=1')
    """), "Automatic activation did not refresh the open app")
    driver.switch_to.window(second)
    driver.close()
    driver.switch_to.window(first)
    print("PASS  Automatic update, two-tab draft protection and safe reload")
    # Retain the last-close fallback for a client that's busy during activation.
    driver.execute_script("const d=document.createElement('dialog');document.body.appendChild(d);d.showModal()")
    waiting = driver.execute_async_script("""
        const done=arguments[arguments.length-1];
        navigator.serviceWorker.register('/sw.js?upgrade=1',{scope:'/',updateViaCache:'none'})
          .then(r=>{
            const worker=r.installing||r.waiting;
            if (!worker) return done(false);
            const check=()=>{
              if(worker.state==='installed')done(!navigator.serviceWorker.controller.scriptURL.includes('upgrade=1'));
              if(['activating','activated','redundant'].includes(worker.state))done(false);
            };
            worker.addEventListener('statechange',check);
            check();
          }).catch(()=>done(false));
    """)
    assert waiting, "A worker update did not wait for the open workspace"
    # Navigating the same tab away can keep its controlled document alive in
    # the back/forward cache. Close the actual app tab before reopening it.
    app = driver.current_window_handle
    driver.switch_to.new_window("tab")
    fresh = driver.current_window_handle
    driver.switch_to.window(app)
    driver.close()
    driver.switch_to.window(fresh)
    driver.get(origin + "/manifest.webmanifest")
    wait.until(lambda d: d.execute_script(
        "return navigator.serviceWorker.controller?.scriptURL.endsWith('?upgrade=1')"),
        "Waiting worker was not activated when the last app page closed")
    print("PASS  Chrome installability and waiting worker activation on loopback")
    # Network emulation applies to this tab, not necessarily its worker.
    # Stop our disposable server so worker fetches also see a real outage.
    server.terminate()
    server.wait(timeout=8)
    driver.set_network_conditions(offline=True, latency=0, throughput=0)
    try:
        driver.get(origin + "/today")
        wait.until(lambda d: d.find_elements(By.CSS_SELECTOR, "a[href='/sign-in']"),
                   "Missing signed-out offline recovery")
        assert not driver.find_elements(By.CSS_SELECTOR, ".timer-panel"), "Unexpected account data"
    finally:
        driver.delete_network_conditions()
    print("PASS  Throttled startup, public asset cache and signed-out offline restart")


def check(driver, _):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    command = ["node", "node_modules/next/dist/bin/next", "start",
               "--hostname", "127.0.0.1", "--port", str(port)]
    server = subprocess.Popen(command, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    try:
        for _ in range(100):
            if server.poll() is not None:
                raise RuntimeError("Production server failed. Run npm run build first.")
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                    break
            except OSError:
                time.sleep(0.1)
        production_checks(driver, port, server)
    finally:
        if server.poll() is None:
            server.terminate()
            server.wait(timeout=8)


if __name__ == "__main__":
    run(check, 0)
