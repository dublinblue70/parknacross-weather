#!/usr/bin/env python3
"""Real Chromium storage test on a local isolated origin; no live subscriptions."""
import asyncio
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
KEY = "parknacross.alerts.settings.v1"
BG = "parknacross:background-alerts:v1"
class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs): super().__init__(*args,directory=str(ROOT),**kwargs)
    def do_GET(self):
        if self.path == "/notification-test-harness":
            body=b'<html><script src="/notification-storage.js"></script></html>'
            self.send_response(200);self.send_header("Content-Type","text/html");self.end_headers();self.wfile.write(body)
        else: super().do_GET()

async def run(url):
    async with async_playwright() as p:
        browser=await p.chromium.launch()
        context=await browser.new_context(viewport={"width":390,"height":844},is_mobile=True,has_touch=True)
        page=await context.new_page()
        await page.goto(url)
        await page.evaluate("() => PWNotificationStorage.ready")
        await page.evaluate("""([k,b])=>{PWNotificationStorage.setItem(k,JSON.stringify({enabled:true,explicitlyDisabled:false,rainStart:true,gustKmh:65}));PWNotificationStorage.setItem(b,JSON.stringify({active:true,token:'isolated-test'}));}""",[KEY,BG])
        await page.wait_for_function("""async k=>{const cache=await caches.open('pw-notification-preferences-v1');return !!(await cache.match(location.origin+'/__pw_notification_backup__/'+encodeURIComponent(k)));}""",arg=BG)
        await page.evaluate("""async()=>{await caches.open('parknacross-test-old-release');for(const k of await caches.keys())if(k.startsWith('parknacross-'))await caches.delete(k);}""")
        await page.reload()
        await page.evaluate("() => PWNotificationStorage.ready")
        assert await page.evaluate("() => PWNotificationStorage.diagnostics().choice")=="enabled"
        # Deliberately erase only this isolated test context's primary/IDB records.
        await page.evaluate("""async ([k,b])=>{localStorage.removeItem(k);localStorage.removeItem(b);await new Promise((resolve,reject)=>{const req=indexedDB.open('parknacross-notifications',1);req.onsuccess=()=>{const db=req.result;const tx=db.transaction('preferences','readwrite');tx.objectStore('preferences').clear();tx.oncomplete=()=>{db.close();resolve();};tx.onerror=reject;};req.onerror=reject;});}""",[KEY,BG])
        await page.reload()
        await page.evaluate("() => PWNotificationStorage.ready")
        assert await page.evaluate("() => PWNotificationStorage.diagnostics().choice")=="enabled"
        assert await page.evaluate("k => JSON.parse(PWNotificationStorage.getItem(k)).gustKmh",KEY)==65
        assert await page.evaluate("() => PWNotificationStorage.diagnostics().restored")
        await page.evaluate("k=>PWNotificationStorage.setItem(k,JSON.stringify({enabled:false,explicitlyDisabled:true}))",KEY)
        await page.wait_for_function("""async k=>{const cache=await caches.open('pw-notification-preferences-v1');const r=await cache.match(location.origin+'/__pw_notification_backup__/'+encodeURIComponent(k));return r&&(await r.json()).explicitlyDisabled===true;}""",arg=KEY)
        await page.reload()
        await page.evaluate("() => PWNotificationStorage.ready")
        assert await page.evaluate("() => PWNotificationStorage.diagnostics().choice")=="off"
        await browser.close()
        print("PASS: real Chromium mobile viewport reload, release-cache cleanup, independent backup recovery, explicit opt-out. No push delivery tested.")

if __name__=="__main__":
    server=ThreadingHTTPServer(("127.0.0.1",0),Handler)
    Thread(target=server.serve_forever,daemon=True).start()
    try: asyncio.run(run(f"http://127.0.0.1:{server.server_port}/notification-test-harness"))
    finally: server.shutdown()
