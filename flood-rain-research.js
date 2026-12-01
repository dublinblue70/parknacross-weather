/* On-demand station rainfall context; no additional API request or private uploads. */
(()=>{
"use strict";
const $=id=>document.getElementById(id),set=(id,t)=>{if($(id))$(id).textContent=t;};
const finite=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0;
const day=t=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Dublin",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(t)).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;};
const shift=(d,n)=>new Date(Date.parse(d+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
function rainfallIndex(rows,today,k=.85){
 const dates=Array.from({length:14},(_,i)=>shift(today,-i-1)),values=new Map(),conflict=new Set();
 for(const r of Array.isArray(rows)?rows:[]){if(!r||!dates.includes(r.day)||!finite(r.rain_mm)||!finite(r.sample_count)||r.sample_count<=0)continue;
 if(values.has(r.day)&&values.get(r.day)!==r.rain_mm)conflict.add(r.day);values.set(r.day,r.rain_mm);}
 const valid=dates.filter(d=>values.has(d)&&!conflict.has(d));
 const complete=valid.length===14;
 const seven=dates.slice(0,7).every(d=>valid.includes(d))?dates.slice(0,7).reduce((a,d)=>a+values.get(d),0):null;
 return {coverage:valid.length,seven,api:complete?dates.reduce((s,d,i)=>s+values.get(d)*k**i,0):null};
}
function volume(mm,area){return finite(mm)&&finite(area)?mm*area/1000:null;}
let rain=null,catchment=null;
function render(){
 set("gisAntecedent",rain?.api==null?"Unavailable":rain.api.toFixed(1)+" mm weighted");
 set("gisAntecedentNote",rain?rain.coverage+"/14 completed days with archive values; daily coverage not independently verified.":"Open More rainfall & soil readings to load the existing archive.");
 set("gisRainCatchment",catchment? (catchment.area/10000).toFixed(2)+" ha":"No outlet selected");
 const v=volume(rain?.seven,catchment?.area);
 set("gisRainVolume",v==null?"Unavailable":v.toLocaleString("en-IE",{maximumFractionDigits:0})+" m³");
 set("gisRainVolumeNote",v==null?"Needs a selected upstream area and seven completed daily rainfall values.":"Illustrative gross rainfall over the selected area; assumes uniform station rain. Not runoff, discharge, storage or predicted flooding."+(catchment.boundary?" Area touches grid edge or NoData.":""));
}
window.addEventListener("parknacross:gis-daily",e=>{rain=rainfallIndex(e.detail?.days,day(Date.now()));render();});
window.addEventListener("parknacross:gis-catchment",e=>{catchment=e.detail?.area>0?e.detail:null;render();});
document.addEventListener("DOMContentLoaded",()=>{
 $("gisRainContextLoad")?.addEventListener("click",()=>{const el=$("floodExtraRain");if(el){el.open=true;el.scrollIntoView({block:"nearest"});}set("gisAntecedentNote","Using the existing rainfall archive; results appear when loaded.");});
 const sources=[["Station rainfall","floodRate","floodRateNote"],["Station garden soil","floodSoil","floodSoilNote"],["Cahore Pier","cahoreWaterLevel","cahoreWaterUpdated"],["Wexford warnings","floodWarningStatus"],["Boleany","floodRiverLevel","floodRiverNote"],["Terrain","terrainPublishedStatus"],["Soil drainage","envSoilStatus"],["Permeability","envPermeabilityStatus"],["Land cover","envLandStatus"],["Public archive","envDailyStatus"]];
 let opened=false;function health(){
 const body=$("gisSourceHealthRows");if(!body)return;body.replaceChildren();
 for(const [name,id,note] of sources){const tr=document.createElement("tr"),value=$(id)?.textContent?.trim()||"Not checked",extra=note?$(note)?.textContent?.trim()||"":"";
 for(const text of [name,value,extra||"—"]){const td=document.createElement("td");td.textContent=text;tr.append(td);}body.append(tr);}
 set("gisSourceHealthAt","Displayed status sampled "+new Date().toLocaleTimeString("en-IE",{timeZone:"Europe/Dublin"})+" Irish time. No additional feed requests; not an independent availability probe.");
 const nav=performance.getEntriesByType?.("navigation")?.[0];
 set("gisPagePerformance",nav&&nav.domContentLoadedEventEnd>0?"This visit: DOM ready in "+Math.round(nav.domContentLoadedEventEnd)+" ms. Browser timing, not network-wide uptime.":"Browser navigation timing unavailable.");
 }
 $("gisSourceHealth")?.addEventListener("toggle",()=>{opened=$("gisSourceHealth").open;if(opened)health();});
 $("gisSourceHealthRefresh")?.addEventListener("click",health);
 if(typeof MutationObserver==="function"){const observer=new MutationObserver(()=>{if(opened)health();});for(const [,id,note] of sources)for(const key of [id,note]){const n=$(key);if(n)observer.observe(n,{childList:true,characterData:true,subtree:true});}}
 render();
});
window.ParknacrossRainResearch={rainfallIndex,volume};
})();
