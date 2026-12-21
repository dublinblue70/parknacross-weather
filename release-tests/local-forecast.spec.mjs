import {test,expect} from '@playwright/test';
const now=Date.parse('2026-10-21T08:30:00Z');let fail,stale,backupFail;
test.beforeEach(async({page})=>{
 fail=false;stale=false;backupFail=false;await page.clock.setFixedTime(new Date(now));
 await page.route('**/api.open-meteo.com/**',r=>{
  if(backupFail)return r.fulfill({status:503,body:'{}'});
  const time=Array.from({length:72},(_,i)=>Date.parse('2026-10-21T00:00:00Z')/1000+i*3600);
  const hourly={time,temperature_2m:time.map(()=>10),wind_speed_10m:time.map(()=>14),precipitation:time.map((_,i)=>i===15?0.5:0),cloud_cover:time.map(()=>65),is_day:time.map((_,i)=>i%24>=7&&i%24<18?1:0)};
  return r.fulfill({contentType:'application/json',body:JSON.stringify({hourly})});
 });
 await page.route('**/static.cloudflareinsights.com/**',r=>r.fulfill({body:''}));
 await page.route('**/*.workers.dev/**',r=>{
  const path=new URL(r.request().url()).pathname;if(path==='/outdoor-outlook'&&fail)return r.fulfill({status:503,body:'{}'});
  const current={epoch:now/1000,received_at:new Date(now).toISOString(),temperature_c:8,wind_speed_kmh:4,wind_direction_deg:90,humidity_pct:80,pressure_hpa:1010,rain_rate_mm_h:0,rain_daily_mm:0};
  const feed={fetched_at:new Date(now-(stale?3*3600000:0)).toISOString(),points:Array.from({length:25},(_,i)=>({epoch:Date.parse('2026-10-21T09:00:00Z')/1000+i*3600,temperature_c:i<9?10:6,wind_kmh:i<9?30:8,rain_mm:i<9?0:0.2,daylight:i<9}))};
  const data=path==='/outdoor-outlook'?feed:path==='/current'?current:path==='/history'?{readings:[current]}:path==='/met/forecast'?{region:'Leinster',today:'NATIONAL TEXT MUST STAY OUT OF THE LOCAL PANEL',tonight:'National tonight.',tomorrow:'National tomorrow.'}:path==='/met/warnings'?{warnings:[]}:{};
  return r.fulfill({contentType:'application/json',body:JSON.stringify(data)});
 });
});
for(const width of [390,1280])test(`Ardamine forecast replaces broad text at ${width}px`,async({page},testInfo)=>{
 await page.setViewportSize({width,height:900});await page.goto('/index.html#forecast');
 const toggle=page.locator('#forecast>.mobile-detail-toggle');if(await toggle.count()&&await toggle.getAttribute('aria-expanded')==='false')await toggle.click();
 await expect(page.locator('#forecastToday')).toContainText('Temperature: 10 °C');await expect(page.locator('#forecastToday')).toContainText('Wind (sustained): 30 km/h');
 await expect(page.locator('#forecastTodaySummary')).toContainText('Dry · 10 °C · Wind 30 km/h');await expect(page.locator('#forecastTodayOutlook')).toBeVisible();await expect(page.locator('#forecastTodayOutlook')).toContainText('dry conditions, cool temperatures and breezy spells');await expect(page.locator('#forecastTonightSummary')).toContainText(/rain/i);await expect(page.locator('#forecastTonightOutlook')).toBeVisible();await expect(page.locator('#forecastTomorrowSummary')).not.toBeEmpty();
 await expect(page.locator('#forecastTomorrowLabel')).toHaveText('Tomorrow');await expect(page.locator('#forecastTomorrowCoverage')).toContainText('22 Oct');await expect(page.locator('#forecastTomorrowCoverage')).toContainText('partial coverage');
 await expect(page.locator('#forecast')).not.toContainText('NATIONAL TEXT');await expect(page.locator('#forecast h2')).toHaveText('Ardamine forecast · Co. Wexford');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
 await page.locator('#forecast').screenshot({path:testInfo.outputPath('local-forecast.png')});
});
test('uses and labels the fallback when primary fails or is stale, never substitutes regional prose',async({page})=>{
 fail=true;await page.goto('/index.html');
 await expect(page.locator('#forecastProvider')).toContainText('Open-Meteo');
 await expect(page.locator('#forecastTodaySummary')).not.toBeEmpty();
 await expect(page.locator('#forecast')).not.toContainText('NATIONAL TEXT');
 fail=false;stale=true;await page.reload();
 await expect(page.locator('#forecastProvider')).toContainText('Open-Meteo');
 await expect(page.locator('#forecastTonightSummary')).not.toBeEmpty();
});
test('fails clearly when both forecast sources fail',async({page})=>{
 fail=true;backupFail=true;await page.goto('/index.html');
 await expect(page.locator('#forecastFreshness')).toContainText('both providers');
 await expect(page.locator('#forecastTodaySummary')).toBeEmpty();await expect(page.locator('#forecastTodayOutlook')).toBeEmpty();
 await expect(page.locator('#forecast')).not.toContainText('NATIONAL TEXT');
});
