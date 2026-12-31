#!/usr/bin/env python3
"""Read-only live browser verification. Run with Python Playwright/Chromium."""
import asyncio
import base64
import json
import os
import re
from pathlib import Path
from playwright.async_api import async_playwright

BASE = "https://parknacrossweather.ie/flood.html"
OUT = Path("terrain-live-check")
OUT.mkdir(exist_ok=True)

async def inspect_raster(page, key):
    """Prove the selected PNG decoded, paints real pixels inside the map, and is not hidden under reference polygons."""
    await page.wait_for_function(
        """key => {const e=document.querySelector('#floodMap img[data-terrain-layer="'+key+'"][data-terrain-ready="true"]');
        return e?.complete && e.naturalWidth>0 && document.querySelector('#terrainRenderStatus').dataset.state==='ready';}""",
        arg=key, timeout=45000)
    return await page.evaluate("""async key => {
      const e=document.querySelector('#floodMap img[data-terrain-layer="'+key+'"][data-terrain-ready="true"]'), map=document.querySelector('#floodMap');
      const c=document.createElement('canvas');c.width=e.naturalWidth;c.height=e.naturalHeight;
      const ctx=c.getContext('2d');ctx.drawImage(e,0,0);const data=ctx.getImageData(0,0,c.width,c.height).data;
      const r=e.getBoundingClientRect(),m=map.getBoundingClientRect(),colors=new Set();let painted=0,visible=0,xmin=Infinity,xmax=-Infinity,ymin=Infinity,ymax=-Infinity;
      for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
        const i=(y*c.width+x)*4;if(!data[i+3])continue;painted++;colors.add((data[i]<<16)|(data[i+1]<<8)|data[i+2]);
        const sx=r.left+(x+.5)*r.width/c.width,sy=r.top+(y+.5)*r.height/c.height;
        if(sx>=m.left&&sx<m.right&&sy>=m.top&&sy<m.bottom){visible++;xmin=Math.min(xmin,sx);xmax=Math.max(xmax,sx);ymin=Math.min(ymin,sy);ymax=Math.max(ymax,sy);}
      }
      const screenSpan=visible?Math.max(xmax-xmin+r.width/c.width,ymax-ymin+r.height/c.height):0;
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
      const pane=e.closest('.leaflet-pane'),opacity=Number(getComputedStyle(e).opacity),z=Number(getComputedStyle(pane).zIndex);
      return {painted,visible,screenSpan,colors:colors.size,hash,opacity,paneZ:z,passed:painted>0&&visible>0&&painted===Number(e.dataset.terrainPixels)&&opacity>=.8&&z>400&&getComputedStyle(e).visibility==='visible'&&getComputedStyle(e).display!=='none'};
    }""",key)

async def inspect_footprints(page):
    """Check actual projected SVG strokes, not just the coverage catalogue or toggle text."""
    await page.wait_for_function("""() => document.querySelectorAll('#floodMap .gis-grid-outline').length===4 &&
        document.querySelector('#gisCoverageMapStatus').textContent.includes('4 of 4 grid footprints shown')""",timeout=30000)
    return await page.evaluate("""() => {
      const map=document.querySelector('#floodMap').getBoundingClientRect();
      const pane=document.querySelector('#floodMap .leaflet-gridFootprints-pane');
      const terrain=document.querySelector('#floodMap .leaflet-numericalTerrain-pane');
      const paneZ=Number(getComputedStyle(pane).zIndex),terrainZ=Number(getComputedStyle(terrain).zIndex);
      const outlines=Array.from(pane.querySelectorAll('.gis-grid-outline'),e=>{
        const r=e.getBoundingClientRect(),s=getComputedStyle(e);
        const inside=r.left>=map.left-1&&r.top>=map.top-1&&r.right<=map.right+1&&r.bottom<=map.bottom+1;
        return {key:e.getAttribute('class').match(/gis-grid-(20m|5m-north|5m-south|5m)\\b/)?.[1],inside,length:e.getTotalLength(),stroke:s.stroke,width:parseFloat(s.strokeWidth),visible:s.visibility==='visible'&&s.display!=='none'&&Number(s.strokeOpacity)===1&&s.fill==='none'};
      });
      const halo=pane.querySelectorAll('.gis-grid-outline-halo').length;
      const svg=pane.querySelector('svg'),sr=svg.getBoundingClientRect();
      // A correctly styled child path can still be completely clipped by a zero-width SVG.
      const rendererVisible=sr.width>=map.width&&sr.height>=map.height&&outlines.every(e=>e.inside);
      return {outlines,halo,paneZ,terrainZ,rendererWidth:sr.width,rendererHeight:sr.height,rendererVisible,passed:rendererVisible&&paneZ>terrainZ&&halo===4&&
        outlines.length===4&&new Set(outlines.map(e=>e.key)).size===4&&new Set(outlines.map(e=>e.stroke)).size===2&&
        outlines.every(e=>e.inside&&e.length>0&&e.width>=3&&e.visible)&&
        !/unavailable/i.test(document.querySelector('#gisCoverageList').textContent)};
    }""")

async def covered_outlet(page):
    """Pick a visible, opaque elevation cell, not a guessed sea or NoData location."""
    await page.wait_for_function("""() => {let e=document.querySelector('#floodMap img[data-terrain-layer="elevation"][data-terrain-ready="true"]');return e?.complete&&e.naturalWidth>0;}""",timeout=45000)
    pt = await page.evaluate("""() => {
      const e=document.querySelector('#floodMap img[data-terrain-layer="elevation"][data-terrain-ready="true"]'),m=document.querySelector('#floodMap').getBoundingClientRect(),r=e.getBoundingClientRect();
      let c=document.createElement('canvas');c.width=e.naturalWidth;c.height=e.naturalHeight;let ctx=c.getContext('2d');ctx.drawImage(e,0,0);let a=ctx.getImageData(0,0,c.width,c.height).data;
      let best=null,dist=Infinity;
      for(let y=1;y<c.height-1;y++)for(let x=1;x<c.width-1;x++){let i=(y*c.width+x)*4;if(a[i+3]<255||a[i-1]<255||a[i+7]<255)continue;
        let sx=r.left+(x+.5)*r.width/c.width-m.left,sy=r.top+(y+.5)*r.height/c.height-m.top;
        if(sx<32||sy<32||sx>m.width-32||sy>m.height-32)continue;
        let d=(sx-m.width/2)**2+(sy-m.height/2)**2;if(d<dist){dist=d;best={x:sx,y:sy};}
      }
      return best;
    }""")
    if pt is None: raise RuntimeError("No visible covered elevation outlet found")
    return pt

async def main():
    report = {}
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for name, viewport in (("desktop", {"width": 1366, "height": 900}), ("mobile", {"width": 390, "height": 844})):
            page = await browser.new_page(viewport=viewport, is_mobile=(name=="mobile"), has_touch=(name=="mobile"), service_workers="allow")
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            record = {"errors": errors}
            report[name] = record
            try:
                response = await page.goto(BASE, wait_until="domcontentloaded", timeout=45000)
                if name == "desktop" and os.environ.get("GITHUB_EVENT_NAME") == "push":
                    # The site is served by a separate Pages workflow; allow deployment to finish.
                    expected=re.search(r'flood-explorer\.js\?v=([^"\s]+)',Path("flood.html").read_text()).group(1)
                    for attempt in range(18):
                        if await page.locator('script[src="flood-explorer.js?v='+expected+'"]').count():
                            break
                        await page.wait_for_timeout(10000)
                        response = await page.goto(BASE+"?verify="+str(attempt),wait_until="domcontentloaded", timeout=45000)
                    if not await page.locator('script[src="flood-explorer.js?v='+expected+'"]').count():raise RuntimeError("New release marker not yet served")
                record["http_status"] = response.status if response else None
                if not response or response.status != 200:
                    raise RuntimeError("Live page HTTP unavailable")
                await page.locator("#terrainPublishedStatus").wait_for(timeout=15000)
                await page.wait_for_function(
                    """() => document.querySelector('#terrainPublishedStatus')?.textContent &&
                    !/^(Checking|Loading|Rendering)/.test(document.querySelector('#terrainPublishedStatus').textContent)""",
                    timeout=75000)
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
                record["title"] = await page.locator("h1").inner_text()
                record["no_file_imports"] = await page.locator('main input[type="file"]:not(#gisPhotoA):not(#gisPhotoB):not(#fieldBackupFile)').count() == 0
                record["map_first"] = await page.locator("#floodMap").evaluate("el => Boolean(el.compareDocumentPosition(document.getElementById('floodObsHeading')) & Node.DOCUMENT_POSITION_FOLLOWING)")
                record["primary_controls_visible"] = all([await page.locator("#"+key).is_visible() for key in ("terrainPublishedGrid","terrainLayer","floodBase")])
                record["advanced_collapsed"] = not await page.locator("#terrainPublishedDetails").evaluate("el => el.open")
                record["extra_rain_collapsed"] = not await page.locator("#floodExtraRain").evaluate("el => el.open")
                record["explorer_controls"] = {}
                try:
                    await page.locator('[data-gis-place="gorey"]').click()
                    record["explorer_controls"]["outside_coverage"] = await page.locator("#terrainPublishedGrid").input_value()=="none" and "outside published numerical terrain" in await page.locator("#gisMapFeedback").inner_text()
                    await page.locator('[data-gis-place="courtown"]').click()
                    await page.wait_for_function("() => window.ParknacrossTerrain?.active()?.choice==='5m-north' && !document.querySelector('#terrainPublishedLoad').disabled",timeout=75000)
                    record["explorer_controls"]["auto_grid"] = await page.locator("#terrainPublishedGrid").input_value()=="5m-north"
                    record["explorer_controls"]["locality"] = await page.locator('[data-gis-place="courtown"]').get_attribute("aria-pressed") == "true"
                    await page.locator("#gisFullscreen").click()
                    await page.wait_for_function("() => document.querySelector('#gisMapStage').classList.contains('is-fullscreen') && document.querySelector('.gis-fullscreen-dialog')?.open")
                    record["explorer_controls"]["fullscreen"] = await page.locator("#gisMapStage").evaluate("el => { const r=el.getBoundingClientRect();return Math.abs(r.x)<=2 && Math.abs(r.y)<=2 && r.width >= innerWidth - 2 && r.height >= innerHeight - 2; }")
                    record["explorer_controls"]["fullscreen_info"] = await page.locator("#gisCompactLegendText").is_visible() and await page.locator("#gisCompactPoint").is_visible() and await page.locator(".leaflet-control-scale").is_visible()
                    await page.keyboard.press("Escape")
                    record["explorer_controls"]["escape"] = not await page.locator("#gisMapStage").evaluate("el => el.classList.contains('is-fullscreen')")
                    await page.locator("#envUseCentre").click()
                    record["explorer_controls"]["inspection"] = await page.locator("#envCompare").is_enabled() and "52." in await page.locator("#envPointLocation").inner_text()
                    await page.locator("#gisReference").select_option("coverage")
                    await page.wait_for_function("() => document.querySelectorAll('#gisCoverageList article').length === 4",timeout=20000)
                    reference_coverage = await inspect_footprints(page)
                    await page.locator("#gisCoverageToggle").click()
                    await page.wait_for_function("() => !document.querySelector('#floodMap .gis-grid-outline') && document.querySelector('#gisCoverageMapStatus').hidden")
                    await page.locator("#gisReference").select_option("terrain")
                    await page.locator("#terrainPublishedGrid").select_option("20m")
                    await page.locator("#terrainLayer").select_option("elevation")
                    await inspect_raster(page,"elevation")
                    # Reproduce the reported issue: activate footprint outlines while the numerical raster is visible.
                    await page.locator("#gisCoverageToggle").click()
                    combined_coverage = await inspect_footprints(page)
                    raster = await inspect_raster(page,"elevation")
                    await page.locator("#floodMap").screenshot(path=str(OUT/(name+"-grid-footprints.png")),timeout=15000)
                    record["grid_footprints"] = {"reference_only":reference_coverage,"with_terrain":combined_coverage,"terrain_visible":raster["passed"]}
                    await page.locator("#gisCoverageToggle").click()
                    await page.wait_for_function("() => !document.querySelector('#floodMap .gis-grid-outline') && document.querySelector('#gisCoverageMapStatus').hidden")
                    record["explorer_controls"]["coverage"] = reference_coverage["passed"] and combined_coverage["passed"] and raster["passed"] and await page.locator("#gisCoverageToggle").get_attribute("aria-pressed") == "false"
                    await page.locator("#gisReference").select_option("incidents")
                    await page.locator("#gisIncidentFilter").select_option("erosion")
                    record["explorer_controls"]["incident_filter"] = await page.locator("#gisIncidentList article").count() >= 1 and "Coastal erosion" in await page.locator("#gisIncidentList").inner_text()
                    await page.locator("#gisIncidentFilter").select_option("all")
                    await page.locator("#gisReference").select_option("terrain")
                    await page.locator("#gisMapReset").click()
                    await page.locator("#gisShare").click()
                    await page.wait_for_function("() => document.querySelector('#gisMapFeedback').textContent.includes('Map link copied') || !document.querySelector('#gisShareFallback').hidden")
                    record["explorer_controls"]["share"] = "Selected point excluded" in await page.locator("#gisMapFeedback").inner_text()
                    await page.locator("#gisPhotoComparison > summary").click()
                    # Use a valid small image produced directly by the browser instead of any user photo.
                    png = base64.b64decode(await page.evaluate("""() => {let c=document.createElement('canvas');c.width=2;c.height=2;c.getContext('2d').fillRect(0,0,2,2);return c.toDataURL('image/png').split(',')[1]}"""))
                    for suffix in ("A","B"):
                        await page.locator("#gisPhoto"+suffix).set_input_files({"name":"test-"+suffix+".png","mimeType":"image/png","buffer":png})
                        await page.locator("#gisPhotoImage"+suffix).wait_for(state="visible",timeout=5000)
                    record["explorer_controls"]["photo_comparison"] = await page.locator("#gisPhotoImageA").get_attribute("src") is not None and "Comparison ready" in await page.locator("#gisPhotoStatus").inner_text()
                    await page.locator("#gisPhotoClear").click()
                    record["explorer_controls"]["photo_clear"] = not await page.locator("#gisPhotoImageA").is_visible()
                    await page.locator("#gisPhotoComparison > summary").click()
                    # Mock only the public daily archive so the chart test is deterministic.
                    async def archive_fixture(route):
                        path = route.request.url.rsplit("/",1)[-1]
                        if path == "index.json":
                            payload={"version":1,"records":["2026-12-03.json","2026-12-01.json"]}
                        else:
                            key=path[:10]
                            payload={"version":1,"sampled_at":key+"T15:00:00Z","station_day":"2026-12-02" if key.endswith("03") else "2026-11-30","daily_status":"observed","daily_rain_mm":3.0,"antecedent_7_completed_days_mm":5.0,"antecedent_days_with_data":7,"cahore":{"status":"observed","observed_at":key+"T14:00:00Z","water_level_m":1.5},"boleany":{"status":"observed","observed_at":key+"T14:00:00Z","water_level_m":0.5}}
                        await route.fulfill(json=payload,headers={"Access-Control-Allow-Origin":"*"})
                    await page.route("**/environment-archive/**",archive_fixture)
                    await page.locator("#gisTrendsQuick").click()
                    await page.wait_for_function("() => document.querySelectorAll('#envDailyCharts svg').length === 3",timeout=15000)
                    record["explorer_controls"]["archive_trends"] = "2/14 archive dates loaded" in await page.locator("#envDailyStatus").inner_text()
                    await page.locator("#gisTrendDetails > summary").click()
                    await page.unroute("**/environment-archive/**",archive_fixture)
                    record["explorer_controls"]["responsive"] = not await page.evaluate("() => document.documentElement.scrollWidth > innerWidth + 2")
                except Exception as exc:
                    record["explorer_controls"]["failure"] = False
                    record["explorer_error"] = str(exc)
                # Test the optional services once, on desktop, to avoid duplicate traffic.
                # Successful images establish transport, not geographical data coverage.
                if name == "desktop" and record["map_initialized"]:
                    record["layer_checks"] = {}
                    await page.locator("#floodRivers").evaluate("el => {for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;}")
                    for control in ("floodRivers", "floodCatchments", "floodLidar", "floodHistory"):
                        result = {}
                        record["layer_checks"][control] = result
                        try:
                            await page.locator("#" + control).check(timeout=5000)
                            if control == "floodHistory":
                                await page.wait_for_timeout(500)
                                result["marker_count"] = await page.locator("#floodMap .leaflet-overlay-pane path").count()
                                result["passed"] = result["marker_count"] >= 2
                            else:
                                await page.wait_for_function(
                                    """() => /image received|tiles unavailable/.test(document.querySelector('#floodLayerStatus').textContent)""",
                                    timeout=15000)
                                await page.wait_for_timeout(1200)
                                result["status"] = await page.locator("#floodLayerStatus").inner_text()
                                result["passed"] = "image received" in result["status"] and "unavailable" not in result["status"]
                            result["coverage_verified"] = False
                        except Exception as exc:
                            result.update(passed=False, failure=str(exc))
                        finally:
                            await page.locator("#" + control).uncheck(timeout=5000)
                    try:
                        await page.locator("#floodBase").select_option("terrain")
                        await page.wait_for_function(
                            """() => /Topographic map|tiles unavailable/.test(document.querySelector('#floodMapStatus').textContent)""",
                            timeout=15000)
                        await page.wait_for_timeout(1200)
                        topo_status = await page.locator("#floodMapStatus").inner_text()
                        record["topographic_check"] = {"status": topo_status, "passed": "Topographic map" in topo_status}
                    except Exception as exc:
                        record["topographic_check"] = {"passed": False, "failure": str(exc)}
                    finally:
                        await page.locator("#floodBase").select_option("street")
                    try:
                        await page.locator("#floodRiverRefresh").evaluate("el => el.closest('details').open=true")
                        await page.locator("#floodRiverRefresh").click(timeout=5000)
                        await page.wait_for_function(
                            """() => !document.querySelector('#floodRiverRefresh').disabled""",
                            timeout=30000)
                        level = await page.locator("#floodRiverLevel").inner_text()
                        note = await page.locator("#floodRiverNote").inner_text()
                        live = note.startswith("Observed ") and (level.endswith(" m") or level.endswith(" m (cached)"))
                        stale = "Last available (stale)" in note and level.endswith(" m (stale)")
                        archived = note.startswith("Archived OPW Boleany observation") and level.endswith(" m (archived)") and "Not a current reading" in note
                        unavailable = level == "Unavailable" and "Direct feed unavailable" in note
                        record["boleany_check"] = {"level": level, "note": note, "live_observation_available": live, "archive_fallback_available": archived, "passed": live or archived or unavailable or stale}
                    except Exception as exc:
                        record["boleany_check"] = {"passed": False, "failure": str(exc)}
                # Confirm both published grids and all five views; a DOM image
                # alone is not proof of actual successful raster rendering.
                record["terrain_checks"] = {}
                record["catchment_render_checks"] = {}
                try:
                    await page.locator("#terrainPublishedDetails > summary").click()
                    for grid, resolution in (("20m",20),("5m",5),("5m-north",5),("5m-south",5)):
                        if await page.locator("#terrainPublishedGrid").input_value() != grid:
                            await page.locator("#terrainPublishedGrid").select_option(grid)
                        await page.wait_for_function(
                            """r => document.querySelector('#terrainPublishedStatus').textContent.includes('· '+r+' m grid') &&
                            !document.querySelector('#terrainPublishedLoad').disabled""",arg=resolution,timeout=75000)
                        if grid == "5m":
                            await page.locator("#terrainPublishedLoad").click()
                            await page.wait_for_function(
                                """() => document.querySelector('#terrainPublishedStatus').textContent.includes('5 m Parknacross loaded') && !document.querySelector('#terrainPublishedLoad').disabled""",
                                timeout=75000)
                            record["five_m_reload_passed"] = True
                            # Browser-level research tool check on a verified grid.
                            await page.locator("#terrainLayer").select_option("elevation")
                            await inspect_raster(page,"elevation")
                            await page.locator("#terrainMode").select_option("profile")
                            m=page.locator("#floodMap")
                            center=await covered_outlet(page)
                            await m.click(position=center)
                            await m.click(position={"x":center["x"]-25,"y":center["y"]})
                            profile=await page.locator("#terrainProfileNote").inner_text()
                            record["profile_check"] = "samples covered" in profile
                            await page.locator("#terrainLayer").select_option("catchment")
                            await page.wait_for_function("""() => document.querySelector("#terrainRenderStatus").dataset.state==="prompt" && document.querySelector("#terrainMode").value==="catchment" """,timeout=45000)
                            await m.click(position=await covered_outlet(page))
                            await page.wait_for_function("() => !document.querySelector('#terrainCatchmentStatus').textContent.startsWith('Calculating')",timeout=30000)
                            record["catchment_check"] = " ha · " in await page.locator("#terrainCatchmentStatus").inner_text()
                            if record["catchment_check"]:
                                async with page.expect_download(timeout=10000) as d:
                                    await page.locator("#terrainDownloadRaster").click()
                                download=await d.value
                                record["raster_export_check"] = "catchment" in download.suggested_filename and download.suggested_filename.endswith(".asc")
                            else:record["raster_export_check"]=False
                            await page.locator("#terrainMode").select_option("inspect")
                        for value in ("elevation","slope","depression","accumulation","concurrence","drainage"):
                            await page.locator("#terrainLayer").select_option(value,timeout=10000)
                            image=await inspect_raster(page,value)
                            legend=await page.locator("#terrainLegend").inner_text()
                            record["terrain_checks"][grid+"_"+value]={"legend":legend,**image,"passed":bool(image["passed"] and legend and "No valid cells" not in legend and "No numerical terrain" not in legend and "overlay hidden" not in legend and "No cells meet" not in legend)}
                            if name=="mobile" and grid=="20m":
                                await page.locator("#floodMap").screenshot(path=str(OUT/("mobile-"+value+".png")),timeout=15000)
                        signatures={record["terrain_checks"][grid+"_"+v]["hash"] for v in ("elevation","slope","depression","accumulation","concurrence","drainage")}
                        if len(signatures)!=6:raise RuntimeError("Identical terrain layer pixel fingerprints: "+grid)
                        # Select directly from Layer, not just via Advanced GIS tools.
                        await page.locator("#terrainLayer").select_option("elevation")
                        await inspect_raster(page,"elevation")
                        await page.locator("#terrainLayer").select_option("catchment")
                        if await page.locator("#terrainMode").input_value()!="catchment":raise RuntimeError("Catchment mode not activated by Layer")
                        if grid!="5m":
                            await page.wait_for_function("""() => document.querySelector("#terrainRenderStatus").dataset.state==="prompt" """,timeout=45000)
                            await page.locator("#floodMap").click(position=await covered_outlet(page))
                        result=await inspect_raster(page,"catchment")
                        result["zoom_button"] = await page.locator("#terrainZoom").inner_text()
                        result["passed"] = result["passed"] and result["screenSpan"]>=4 and result["zoom_button"]=="Zoom to catchment"
                        record["catchment_render_checks"][grid]=result
                        if name=="mobile" and grid=="20m":
                            await page.locator("#floodMap").screenshot(path=str(OUT/"mobile-catchment.png"),timeout=15000)
                        await page.locator("#terrainLayer").select_option("elevation")
                        await inspect_raster(page,"elevation")
                        if await page.locator("#terrainMode").input_value()!="inspect":raise RuntimeError("Catchment mode not exited on layer change")
                    await page.locator("#terrainPublishedGrid").select_option("20m")
                    await page.wait_for_function(
                        """() => document.querySelector('#terrainPublishedStatus').textContent.includes('· 20 m grid') &&
                        !document.querySelector('#terrainPublishedLoad').disabled""",timeout=75000)
                    await page.locator("#terrainLayer").select_option("elevation")
                    # Evaluate narrower / intermediate widths without repeating expensive source retrieval.
                    for width in (320,768):
                        await page.set_viewport_size({"width":width,"height":844})
                        await page.wait_for_timeout(250)
                        if await page.evaluate("() => document.documentElement.scrollWidth > innerWidth+2"):
                            raise RuntimeError("Horizontal overflow at "+str(width)+" px")
                    await page.set_viewport_size(viewport)
                    await page.locator("#terrainPublishedDetails > summary").click()
                except Exception as exc:
                    record["terrain_checks"]["failure"]={"passed":False,"error":str(exc)}
                if name == "desktop" and record["map_initialized"]:
                    record["environment_checks"] = {}
                    for control, status in (("envSoil", "envSoilStatus"), ("envPermeability", "envPermeabilityStatus"), ("envLand", "envLandStatus")):
                        try:
                            await page.locator("#" + control).evaluate("el => {for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;}")
                            await page.locator("#" + control).check(timeout=5000)
                            await page.wait_for_function(
                                """id => { const t=document.getElementById(id).textContent; return !/^(Off|Loading|Requesting)/.test(t); }""",
                                arg=status, timeout=24000)
                            await page.wait_for_timeout(1000)
                            detail = await page.locator("#"+status).inner_text()
                            if control == "envLand":
                                record["corine_2024_status"] = detail
                                # The newer official endpoint may be temporarily offline.
                                # Verify the explicit older edition independently; never silently relabel it.
                                await page.locator("#envLandYear").select_option("2018")
                                await page.wait_for_function(
                                    """() => {const t=document.querySelector('#envLandStatus').textContent;return t.includes('2018')&&!/^(Off|Loading|Requesting)/.test(t);}""",timeout=24000)
                                await page.wait_for_timeout(1000)
                                detail = await page.locator("#envLandStatus").inner_text()
                                record["corine_2018_status"] = detail
                            record["environment_checks"][control] = {"status": detail, "passed": "features intersecting" in detail or "image received" in detail.lower() or "centre query:" in detail.lower(), "coverage_verified": False}
                        except Exception as exc:
                            record["environment_checks"][control] = {"passed": False, "failure": str(exc)}
                        finally:
                            if await page.locator("#"+control).is_checked():
                                await page.locator("#"+control).uncheck(timeout=5000)
                    await page.locator("#envSoil").evaluate("el => el.closest('details').open = false")
                    # Private recorder check is non-persistent; do not capture device GPS.
                    await page.locator("#fieldUseCentre").evaluate("el => {for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;}")
                    await page.locator("#fieldUseCentre").click()
                    record["field_map_centre_check"] = bool(await page.locator("#fieldLat").input_value() and await page.locator("#fieldLon").input_value())
                    await page.locator("#fieldSite").fill("Automated synthetic observation")
                    await page.locator("#fieldForm").evaluate("el => el.requestSubmit()")
                    await page.wait_for_function("() => document.querySelector('#fieldList').textContent.includes('Automated synthetic observation')")
                    await page.locator("#fieldBackupSave").evaluate("el => {for(let p=el.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;}")
                    await page.locator("#fieldBackupPass").fill("Test only passphrase 2026")
                    async with page.expect_download(timeout=15000) as backup:
                        await page.locator("#fieldBackupSave").click()
                    download=await backup.value
                    await page.locator("#fieldBackupFile").set_input_files(await download.path())
                    await page.locator("#fieldBackupPass").fill("Test only passphrase 2026")
                    page.once("dialog",lambda dialog:dialog.accept())
                    await page.locator("#fieldBackupRestore").click()
                    await page.wait_for_function("() => /Backup merged and saved locally/.test(document.querySelector('#fieldBackupStatus').textContent)",timeout=15000)
                    record["encrypted_restore_check"]="Automated synthetic observation" in await page.locator("#fieldList").inner_text()
                    await page.locator("#fieldUseCentre").evaluate("el => el.closest('details').open = false")
                record["passed"] = bool(record["map_initialized"] and record["basemap_tiles_loaded"] and
                                        not record["horizontal_overflow"] and not errors and
                                        record["title"] == "North Wexford Environmental Explorer" and record["no_file_imports"] and record["map_first"] and record["primary_controls_visible"] and
                                        record["advanced_collapsed"] and record["extra_rain_collapsed"] and len(record["explorer_controls"]) == 14 and all(record["explorer_controls"].values()) and
                                        record.get("five_m_reload_passed",False) and record.get("profile_check",False) and record.get("catchment_check",False) and record.get("raster_export_check",False) and len(record["terrain_checks"]) == 24 and all(c.get("passed") for c in record["terrain_checks"].values()) and len(record["catchment_render_checks"]) == 4 and all(c.get("passed") for c in record["catchment_render_checks"].values()) and
                                        all(c.get("passed") for c in record.get("environment_checks", {}).values()) and record.get("field_map_centre_check", True) and record.get("encrypted_restore_check",True) and
                                        all(c.get("passed") for c in record.get("layer_checks", {}).values()) and
                                        record.get("topographic_check", {"passed": True}).get("passed") and
                                        record.get("boleany_check", {"passed": True}).get("passed"))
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
