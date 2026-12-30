/* Cahore Pier measured water level (OPW) — shown separately from Arklow tide predictions. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const api = (window.PARKNACROSS_CONFIG || {}).apiBase;
  const MAX_AGE_MS = 90 * 60 * 1000;
  const SOURCE_URL = "https://waterlevel.ie/0000011061/";
  const timeText = raw => new Date(raw).toLocaleString("en-IE", {
    timeZone: "Europe/Dublin", day: "numeric", month: "short",
    hour: "2-digit", minute: "2-digit"
  });
  const set = (id, value) => { const node = $(id); if (node) node.textContent = value; };
  const current = result => {
    const ms = Date.parse(result?.observed_at || "");
    return result?.status === "ok" &&
      Number.isFinite(ms) && ms <= Date.now() + 2 * 60 * 1000 &&
      Date.now() - ms <= MAX_AGE_MS &&
      Number.isFinite(result?.water_level_m) &&
      result.water_level_m >= -10 && result.water_level_m <= 30;
  };
  function drawChart(rows) {
    const target = $("cahoreWaterChart");
    if (!target) return;
    const now = Date.now();
    const points = (Array.isArray(rows) ? rows : [])
      .map(row => ({ ms: Date.parse(row.time || ""), y: Number(row.water_level_m) }))
      .filter(p => Number.isFinite(p.ms) && Number.isFinite(p.y) &&
        p.ms >= now - 24 * 3600000 && p.ms <= now + 2 * 60000 &&
        p.y >= -10 && p.y <= 30).sort((a,b) => a.ms-b.ms);
    if (points.length < 2) {
      target.textContent = "Not enough recent observations for a 24-hour graph.";
      return;
    }
    const values = points.map(p => p.y);
    const lo = Math.min(...values), hi = Math.max(...values);
    const padding = Math.max(0.08, (hi - lo) * 0.15);
    const yMin = lo - padding, yMax = hi + padding;
    const first = Math.min(now - 24 * 3600000, points[0].ms);
    const x = p => 48 + ((p.ms - first) / (now - first || 1)) * 626;
    const y = p => 160 - ((p.y - yMin) / (yMax - yMin)) * 134;
    const path = points.map((p,i) => `${i && p.ms-points[i-1].ms<=45*60000 ? "L" : "M"}${x(p).toFixed(1)} ${y(p).toFixed(1)}`).join(" ");
    const dots = points.map(p=>`<circle cx="${x(p).toFixed(1)}" cy="${y(p).toFixed(1)}" r="1.5" fill="#74d4e5"/>`).join("");
    target.innerHTML = `<svg viewBox="0 0 720 204" role="img" aria-label="Observed Cahore Pier water level over the past 24 hours, in metres above the local gauge zero">
      <path d="M48 26H674 M48 93H674 M48 160H674" stroke="#456174" stroke-opacity=".45" stroke-dasharray="4 5" fill="none"/>
      ${dots}
      <path d="${path}" stroke="#74d4e5" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${x(points[points.length-1]).toFixed(1)}" cy="${y(points[points.length-1]).toFixed(1)}" r="4" fill="#c6f5ff"/>
      <g fill="#afc1cd" font-size="12" font-family="system-ui,sans-serif">
        <text x="42" y="29" text-anchor="end">${hi.toFixed(2)} m</text>
        <text x="42" y="163" text-anchor="end">${lo.toFixed(2)} m</text>
        <text x="48" y="187">24h ago</text>
        <text x="674" y="187" text-anchor="end">Now</text>
        <text x="360" y="187" text-anchor="middle">Gaps left blank</text>
      </g>
    </svg>`;
  }
  function unavailable(message) {
    set("cahoreWaterLevel", "Unavailable");
    set("cahoreWaterTrend", "No verified current measurement");
    set("cahoreWaterUpdated", message);
    set("cahoreWaterChart", "A fresh reading is needed to show the 24-hour trend.");
  }
  function show(data, suffix="") {
    set("cahoreWaterLevel", `${data.water_level_m.toFixed(2)} m${suffix?" (cached)":""}`);
    const trend = { rising:"Rising ↑", falling:"Falling ↓", steady:"Little change →" };
    set("cahoreWaterTrend", trend[data.trend] || "Trend unavailable");
    set("cahoreWaterUpdated", `Observed ${timeText(data.observed_at)} Irish time · OPW Cahore Pier${suffix}`);
    drawChart(data.readings);
  }
  async function fallback() {
    // The Environmental Explorer provides its independently collected OPW cache.
    // Other pages retain the existing API behaviour if the GIS context is absent.
    const cache = await window.ParknacrossGISContext?.cachedGauge?.("11061");
    const last=cache?.rows?.at(-1);
    if (!last || !Number.isFinite(last.t)||!Number.isFinite(last.v)||Date.now()-last.t>MAX_AGE_MS||last.t>Date.now()+120000) return false;
    const prior=[...cache.rows].reverse().find(p=>last.t-p.t>=30*60000&&last.t-p.t<=90*60000);
    const trend=prior?(last.v-prior.v>=.03?"rising":last.v-prior.v<=-.03?"falling":"steady"):null;
    show({water_level_m:last.v,observed_at:new Date(last.t).toISOString(),trend,readings:cache.rows.map(p=>({time:new Date(p.t).toISOString(),water_level_m:p.v}))},` · scheduled cache checked ${timeText(cache.checked)}`);
    return true;
  }
  async function load() {
    if (!api) { if(!await fallback())unavailable("Cahore Pier feed is not configured."); return; }
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(`${api}/marine/cahore-water-level`, { cache:"no-store", signal:controller.signal });
      if (!response.ok) throw Error("Cahore feed unavailable");
      const data = await response.json();
      if (!current(data)) {
        if(await fallback())return;
        const stamp = Number.isFinite(Date.parse(data?.observed_at || "")) ?
          `Last reading: ${timeText(data.observed_at)} Irish time — not current.` :
          "No recent observations have been reported.";
        unavailable(stamp + " See official OPW readings.");
        return;
      }
      show(data);
    } catch (_) {
      if(!await fallback().catch(()=>false))unavailable("Cahore Pier observations are temporarily unavailable. See official OPW readings.");
    } finally {
      clearTimeout(timeout);
    }
  }
  document.addEventListener("DOMContentLoaded", () => {
    const sourceLink = $("cahoreWaterSource");
    if (sourceLink) sourceLink.href = SOURCE_URL;
    load();
    (window.ParknacrossRefresh?.every || setInterval)(load, 15 * 60 * 1000);
  });
})();

