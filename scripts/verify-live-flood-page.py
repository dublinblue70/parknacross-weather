#!/usr/bin/env python3
"""Read-only live browser verification. Run with Python Playwright/Chromium."""
import asyncio
import json
from pathlib import Path
from playwright.async_api import async_playwright

BASE = "https://parknacrossweather.ie/flood.html"
OUT = Path("terrain-live-check")
OUT.mkdir(exist_ok=True)

async def main():
    report = {}
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for name, viewport in (("desktop", {"width": 1366, "height": 900}), ("mobile", {"width": 390, "height": 844})):
            page = await browser.new_page(viewport=viewport, service_workers="block")
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            record = {"errors": errors}
            report[name] = record
            try:
                response = await page.goto(BASE, wait_until="domcontentloaded", timeout=45000)
                record["http_status"] = response.status if response else None
                if not response or response.status != 200:
                    raise RuntimeError("Live page HTTP unavailable")
                await page.locator("#terrainPublishedStatus").wait_for(timeout=15000)
                await page.wait_for_function(
                    """() => document.querySelector('#terrainPublishedStatus')?.textContent &&
                    !/Checking/.test(document.querySelector('#terrainPublishedStatus').textContent)""",
                    timeout=30000)
                record["terrain_status"] = await page.locator("#terrainPublishedStatus").inner_text()
                record["map_initialized"] = await page.locator("#floodMap").evaluate(
                    "el => el.classList.contains('leaflet-container')")
                await page.wait_for_timeout(3000)
                record["basemap_tiles_loaded"] = await page.locator("#floodMap .leaflet-tile-loaded").count()
                record["map_status"] = await page.locator("#floodMapStatus").inner_text()
                for key in ["floodRate", "floodToday", "floodSeven", "cahoreWaterLevel", "floodWarningStatus"]:
                    record[key] = await page.locator("#"+key).inner_text(timeout=5000)
                record["horizontal_overflow"] = await page.evaluate(
                    "() => document.documentElement.scrollWidth > window.innerWidth + 2")
                record["passed"] = bool(record["map_initialized"] and record["basemap_tiles_loaded"] and
                                        not record["horizontal_overflow"] and not errors)
            except Exception as e:
                record.update(passed=False, failure=str(e))
            finally:
                try:
                    await page.screenshot(path=str(OUT / (name+".png")), full_page=True, timeout=10000)
                except Exception:
                    pass
                await page.close()
        await browser.close()
    (OUT / "report.json").write_text(json.dumps(report, indent=2)+"\n")
    print(json.dumps(report, indent=2))
    if not all(r.get("passed") for r in report.values()):
        raise SystemExit(1)

if __name__ == "__main__":
    asyncio.run(main())
