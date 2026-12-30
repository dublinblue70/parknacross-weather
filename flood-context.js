/* Local Flood Mapping phase 2 — geographic context, not a flood model. */
(() => {
"use strict";
const $=id=>document.getElementById(id);
const set=(id,value)=>{const n=$(id);if(n)n.textContent=value;};
const number=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))&&Number(v)>=0;
const day=t=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Dublin",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(t)).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;};
const when=t=>new Date(t).toLocaleString("en-IE",{timeZone:"Europe/Dublin",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
const stamp=r=>number(r.epoch)?Number(r.epoch)*1000:Date.parse(r.received_at||"");
const shift=(key,n)=>{const d=new Date(key+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const gap=20*60000;
async function get(path){
 const api=window.PARKNACROSS_CONFIG?.apiBase;if(!api)throw Error("API unavailable");
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),20000);
 try{const response=await fetch(api.replace(/\/$/,"")+path,{cache:"no-store",signal:c.signal});if(!response.ok)throw Error("Feed unavailable");const data=await response.json();if(!data||data.error)throw Error("Feed unavailable");return data;}finally{clearTimeout(timer);}
}
function rolling(readings,hours,now=Date.now(),corrections={}){
 const rows=(Array.isArray(readings)?readings:[]).filter(r=>r&&number(r.rain_daily_mm)).map(r=>({t:stamp(r),v:Number(r.rain_daily_mm)})).filter(r=>Number.isFinite(r.t)&&r.t<=now+90000).sort((a,b)=>a.t-b.t);
 const end=rows.at(-1);
 if(!end||now-end.t>15*60000)return {reason:"Recent archive observation unavailable"};
 const cutoff=end.t-hours*3600000;
 const start=rows.findLastIndex(r=>r.t<=cutoff);
 if(start<0||cutoff-rows[start].t>gap)return {reason:"Window boundary missing"};
 let total=0;
 for(let i=start+1;i<rows.length;i++){
   const a=rows[i-1],b=rows[i],ad=day(a.t),bd=day(b.t);
   if(b.t===a.t){if(a.v!==b.v)return {reason:"Conflicting archive observations"};continue;}
   if(b.t-a.t>gap)return {reason:"Archive gap exceeds 20 minutes"};
   if(Number(corrections[ad]||0)!==0||Number(corrections[bd]||0)!==0)return {reason:"Rain correction within window"};
   if(ad===bd){if(b.v+0.001<a.v)return {reason:"Unexpected gauge reset"};total+=Math.max(0,b.v-a.v);}
   else if(shift(ad,1)===bd){total+=b.v;}
   else return {reason:"Missing calendar day"};
 }
 return {total,end:end.t};
}
function calendarTotal(readings,now=Date.now()){
 const today=day(now),dates=Array.from({length:30},(_,i)=>shift(today,-i)),values=new Map();
 for(const row of Array.isArray(readings)?readings:[]){if(row&&dates.includes(row.day)&&number(row.rain_mm)&&number(row.sample_count)&&Number(row.sample_count)>0)values.set(row.day,Number(row.rain_mm));}
 return {total:[...values.values()].reduce((a,b)=>a+b,0),count:values.size};
}
let archiveBusy=false,archiveLast=0;
 async function archive(){
 if(document.hidden||!$("floodExtraRain")?.open||archiveBusy||Date.now()-archiveLast<900000)return;
 archiveBusy=true;archiveLast=Date.now();
 try{
 const results=await Promise.allSettled([get("/history?hours=74"),get("/daily?days=30")]);
 const rows=results[0].status==="fulfilled"?results[0].value.readings:[];
 for(const hours of [24,72]){
   const result=rolling(rows,hours,Date.now(),window.PARKNACROSS_DATA_CORRECTIONS?.dailyRainMm||{});
   set("flood"+hours,number(result.total)?result.total.toFixed(1)+" mm":"Unavailable");
   set("flood"+hours+"Note",number(result.total)?"Estimate · to "+when(result.end):result.reason);
 }
 const days=results[1].status==="fulfilled"?results[1].value.days:[];
 window.dispatchEvent(new CustomEvent("parknacross:gis-daily",{detail:{days}}));
 const result=calendarTotal(days);
 set("flood30",result.count?result.total.toFixed(1)+" mm":"Unavailable");
 set("flood30Note",result.count===30?"30 calendar days · includes today":result.count?"Partial archive · "+result.count+"/30 days":"Daily archive unavailable");
 }finally{archiveBusy=false;}
}
// Met Éireann's published FIPS county table defines EI30 as Wexford.
const countyWarningSource="https://www.met.ie/Open_Data/json/warning_EI30.json";
const bulletinWarningSource="https://www.met.ie/warnings-today.html";
function warningScope(data){
 return data?.county==="Wexford"&&(data.source===countyWarningSource||data.source===bulletinWarningSource);
}
let warnBusy=false,warnLast=0;
async function warnings(){
 if(document.hidden||warnBusy||Date.now()-warnLast<300000)return;warnBusy=true;warnLast=Date.now();
 const list=$("floodWarningList");
 try{
   let data;
   try{data=await get("/met/warnings");}catch(e){
     const c=new AbortController(),timer=setTimeout(()=>c.abort(),12000);
     try{data=await window.ParknacrossWarnings.fetchOfficial(c.signal);}finally{clearTimeout(timer);}
   }
   const t=Date.parse(data.checked_at||"");
   if(!warningScope(data)||!Array.isArray(data.warnings)||!Number.isFinite(t)||Date.now()-t>15*60000||t>Date.now()+90000)throw Error("Unverified bulletin");
   if(data.warnings.some(w=>!w||typeof w!=="object"))throw Error("Invalid warning");
   const items=window.ParknacrossWarnings.select(data.warnings);
   list.replaceChildren();
   set("floodWarningStatus",items.length?"Official warnings · checked "+when(t): "No active or upcoming weather warnings reported by the Wexford-specific feed · checked "+when(t));
   for(const w of items){
     const card=document.createElement("article");card.dataset.level=w.level;
     const title=document.createElement("strong");title.textContent=window.ParknacrossWarnings.plainText(w.headline||w.type||"Weather warning");
     const detail=document.createElement("p");detail.textContent=window.ParknacrossWarnings.plainText(w.description||"See official bulletin.");
     const valid=document.createElement("small");const a=Date.parse(w.onset||""),b=Date.parse(w.expires||"");
     valid.textContent=Number.isFinite(a)&&Number.isFinite(b)?(w.upcoming?"Upcoming · ":"Valid · ")+when(a)+" – "+when(b)+" Irish time":"Validity: see official bulletin";
     card.append(title,detail,valid);list.appendChild(card);
   }
 }catch(e){list.replaceChildren();set("floodWarningStatus","Official warning status unavailable. Check Met Éireann directly.");}
 finally{warnBusy=false;}
}
function mapping(){
 try{
 if(!window.L)throw Error("Leaflet unavailable");
 const map=L.map("floodMap",{scrollWheelZoom:false,minZoom:8,maxZoom:17}).setView([52.62,-6.27],11);
 L.control.scale({imperial:false,position:"bottomleft"}).addTo(map);
 const osm='<a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap contributors</a>';
 const street=L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:17,attribution:osm});
 const topo=L.tileLayer("https://tile.openmaps.fr/opentopomap/{z}/{x}/{y}.png",{maxZoom:17,attribution:'<a href="https://github.com/sletuffe/OpenTopoMap">&copy; OpenTopoMap-R</a> <a href="https://openmaps.fr/donate">Donation</a> '+osm});
 const epa="https://gis.epa.ie/geoserver/EPA/wms";
 const attr='<a href="https://gis.epa.ie/">EPA</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
 const rivers=L.tileLayer.wms(epa,{layers:"EPA:WATER_RIVNETROUTES",format:"image/png",transparent:true,version:"1.1.1",attribution:attr,opacity:0.9,zIndex:4});
 const catchments=L.tileLayer.wms(epa,{layers:"EPA:WFD_Catchments",format:"image/png",transparent:true,version:"1.1.1",attribution:attr,opacity:0.45,zIndex:3});
 const layers=[{layer:rivers,control:$("floodRivers"),name:"River flow network",id:"EPA:WATER_RIVNETROUTES"},{layer:catchments,control:$("floodCatchments"),name:"WFD catchments",id:"EPA:WFD_Catchments"}];
 const subcatchments=L.tileLayer.wms(epa,{layers:"EPA:WFD_SubCatchments",format:"image/png",transparent:true,version:"1.1.1",attribution:attr,opacity:.5,zIndex:3});
 if($("floodSubcatchments"))layers.push({layer:subcatchments,control:$("floodSubcatchments"),name:"WFD subcatchments",id:"EPA:WFD_SubCatchments"});
 // Use the documented ArcGIS ImageServer export operation, not a guessed WMS layer name.
 const lidarService="https://gsi.geodata.gov.ie/imagehost/rest/services/Lidar/IE_GSI_LiDAR_DTM_HS_OPW_2m_IE26_ITM_MH_TIFF/ImageServer/exportImage";
 const Hillshade=L.TileLayer.extend({getTileUrl(coords){
   const nw=map.options.crs.project(map.unproject(L.point(coords.x*256,coords.y*256),coords.z));
   const se=map.options.crs.project(map.unproject(L.point((coords.x+1)*256,(coords.y+1)*256),coords.z));
   const query=new URLSearchParams({bbox:[nw.x,se.y,se.x,nw.y].join(","),bboxSR:"3857",imageSR:"3857",size:"256,256",format:"png32",adjustAspectRatio:"false",f:"image"});
   return lidarService+"?"+query;
 }});
 const hillshade=new Hillshade("",{opacity:0.65,zIndex:2,maxZoom:17,minZoom:11,attribution:'<a href="https://data.gov.ie/dataset/open-topographic-lidar-data">GSI / OPW coastal LiDAR</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>'});
 if($("floodLidar"))layers.push({layer:hillshade,control:$("floodLidar"),name:"Coastal LiDAR hillshade",kind:"lidar"});
 window.ParknacrossExplorer?.prepare(map);
 const historical=window.ParknacrossExplorer?.incidentLayer()||L.layerGroup();
 if($("floodHistory"))layers.push({layer:historical,control:$("floodHistory"),name:"Documented environmental incidents",kind:"history"});
 let active=street,baseTileError=false;
 const baseStatus=()=>set("floodMapStatus",active===street?"Street map · location reference":"Topographic map · generalised terrain and contours, not flood zones");
 for(const layer of [street,topo]){
   layer.on("loading",()=>{if(active===layer){baseTileError=false;set("floodMapStatus","Loading selected basemap…");}});
   layer.on("tileload",()=>{if(active===layer&&!baseTileError)baseStatus();});
   layer.on("tileerror",()=>{if(active===layer){baseTileError=true;set("floodMapStatus","Some basemap tiles unavailable. Try the other basemap or official links.");}});
 }
 function layerStatus(){
   const selected=layers.filter(x=>x.control.checked);
   set("floodLayerStatus",selected.length?selected.map(x=>x.name+": "+(x.status||"loading")).join(" · "):"Optional layers are off.");
 }
 function legends(){
   const target=$("floodLegends");target.replaceChildren();
   for(const x of layers.filter(x=>x.control.checked)){
     if(x.kind){
       const note=document.createElement("p");
       note.textContent=x.kind==="lidar"?"Grey relief: 2 m source grid, 2006–07 coastal survey. Zoom in to level 11 or higher. Coverage is patchy and may be absent locally; blank tiles are not evidence of low risk. Shading does not represent elevation values or flood depth.":"Blue markers: documented flooding; amber: erosion; purple: historical drainage incidents. These are historical references, not incident extents or current conditions.";
       target.append(note);continue;
     }
     const label=document.createElement("span");label.textContent=x.name+" · EPA legend";
     const img=document.createElement("img");img.alt=x.name+" legend from EPA";img.loading="lazy";
     img.src=epa+"?"+new URLSearchParams({service:"WMS",version:"1.1.1",request:"GetLegendGraphic",format:"image/png",layer:x.id});
     img.addEventListener("error",()=>{img.replaceWith(document.createTextNode(" · Legend unavailable; see EPA metadata."));},{once:true});
     target.append(label,img);
   }
 }
 for(const x of layers){
   x.layer.on("loading",()=>{x.status="loading";layerStatus();});
   x.layer.on("tileload",()=>{if(x.status!=="some tiles unavailable")x.status="image received · coverage unverified";layerStatus();});
   x.layer.on("tileerror",()=>{x.status="some tiles unavailable";layerStatus();});
   x.control.addEventListener("change",()=>{if(x.control.checked){x.status=x.kind==="history"?"locality markers":x.kind==="lidar"?"requested · coverage unverified":"loading";x.layer.addTo(map);}else map.removeLayer(x.layer);layerStatus();legends();});
 }
 $("floodBase").addEventListener("change",()=>{map.removeLayer(active);active=$("floodBase").value==="terrain"?topo:street;active.addTo(map);});
 $("floodReset").addEventListener("click",()=>map.setView([52.62,-6.27],11));
 street.addTo(map);layerStatus();
 try{window.ParknacrossTerrain?.attach(map);}catch(e){set("terrainStatus","Terrain tools unavailable; the reference map remains available.");}
 try{window.ParknacrossField?.attach(map);}catch(e){set("fieldSaveStatus","Local survey tools unavailable.");}
 try{window.ParknacrossEnvironment?.attach(map);}catch(e){set("envCompareResult","Environmental reference tools unavailable.");}
 try{window.ParknacrossExplorer?.attach(map);}catch(e){set("gisMapFeedback","Some explorer controls are unavailable.");$("gisMapFeedback").hidden=false;}
 }catch(e){set("floodMapStatus","Map unavailable. Use the official map links below.");set("floodLayerStatus","Map layers unavailable.");for(const id of ["floodBase","floodRivers","floodCatchments","floodSubcatchments","floodLidar","floodHistory","floodReset","gisReference","gisMapReset","gisFullscreen","gisShare","gisCoverageToggle","gisIncidentsMap","envUseCentre","envCompare"])if($(id))$(id).disabled=true;}
}
// Read the documented OPW station-specific public CSV, on demand only.
// A browser CORS failure is reported rather than silently substituting a gauge.
function boleanyRows(csv,now=Date.now()){
 const rows=new Map();
 for(const line of String(csv||"").replace(/^\uFEFF/,"").split(/\r?\n/)){
   const cols=line.split(",").map(x=>x.trim().replace(/^"|"$/g,""));
   let m=cols[0]?.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(?:UTC|Z))?$/i);
   let t;
   if(m)t=Date.UTC(+m[1],+m[2]-1,+m[3],+m[4],+m[5],+(m[6]||0));
   else{m=cols[0]?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/);if(m)t=Date.UTC(+m[3],+m[2]-1,+m[1],+m[4],+m[5],+(m[6]||0));}
   if(!/^[+-]?\d+(?:\.\d+)?$/.test(cols[1]||""))continue;
   const v=Number(cols[1]);if(Number.isFinite(t)&&t>=now-24*3600000&&t<=now+120000&&v>=-10&&v<=30)rows.set(t,{t,v});
 }
 return [...rows.values()].sort((a,b)=>a.t-b.t);
}
// Official latest-reading fallback. Accept only the exact station and sensor.
function boleanyLatest(data,now=Date.now()){
 if(!Array.isArray(data?.features))return [];
 const rows=[];
 for(const f of data.features){
  const p=f?.properties;if(!p||String(p.station_ref).replace(/^0+/,"")!=="11001"||String(p.sensor_ref).padStart(4,"0")!=="0001")continue;
  const value=String(p.value??"").trim(),raw=String(p.datetime??"").trim();
  if(!/^[+-]?\d+(?:\.\d+)?$/.test(value))continue;
  const date=/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/i.test(raw)?Date.parse(raw):NaN;
  const parsed=Number.isFinite(date)?(date>=now-86400000&&date<=now+120000&&Number(value)>=-10&&Number(value)<=30?[{t:date,v:Number(value)}]:[]):boleanyRows(raw+","+value,now);
  rows.push(...parsed);
 }
 return [...new Map(rows.map(x=>[x.t,x])).values()].sort((a,b)=>a.t-b.t);
}
const gaugeCacheUrl="https://raw.githubusercontent.com/dublinblue70/parknacross-weather/environment-gauge-cache/public-gauge-cache/latest.json";
function gaugeCacheRows(payload,station,now=Date.now()){
 const g=payload?.stations?.[station],checked=Date.parse(payload?.checked_at||"");
 if(payload?.version!==1||g?.station_id!==Number(station)||g?.sensor_id!=="0001"||!Array.isArray(g.readings)||!Number.isFinite(checked)||checked>now+120000||g.readings.length>1000)return null;
 const rows=g.readings.filter(r=>typeof r.water_level_m==="number"&&Number.isFinite(r.water_level_m)&&r.water_level_m>=-10&&r.water_level_m<=30).map(r=>({t:Date.parse(r.observed_at),v:r.water_level_m})).filter(r=>Number.isFinite(r.t)&&r.t>=now-86400000&&r.t<=now+120000).sort((a,b)=>a.t-b.t);
 return {rows:[...new Map(rows.map(x=>[x.t,x])).values()],checked,status:g.status};
}
async function cachedGauge(station){
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),8000);
 try{const res=await fetch(gaugeCacheUrl,{cache:"no-cache",signal:c.signal});if(!res.ok)return null;const t=await res.text();if(t.length>500000)return null;return gaugeCacheRows(JSON.parse(t),station);}catch{return null;}finally{clearTimeout(timer);}
}
let riverLastAttempt=0,riverLastRows=[],riverBusy=false,riverError="",riverArchived=null,riverSource="CSV",riverCacheLast=0,riverCacheBusy=false,riverRequested=false;
async function loadCachedRiver(){
 if(riverBusy||riverCacheBusy||Date.now()-riverCacheLast<300000)return;
 riverCacheBusy=true;riverCacheLast=Date.now();
 try{const cache=await cachedGauge("11001");
  if(cache?.rows.length&&(!riverLastRows.length||cache.rows.at(-1).t>riverLastRows.at(-1).t)){
   riverLastRows=cache.rows;riverSource="scheduled OPW cache · checked "+when(cache.checked)+(cache.status!=="observed"?" · upstream "+cache.status:"");riverArchived=null;renderRiver();
  }else if(!riverLastRows.length&&!riverArchived)set("floodRiverNote","Server cache unavailable or not yet populated. Request OPW readings below.");
 }finally{riverCacheBusy=false;}
}
function showRiver(rows,now=Date.now()){
 rows=rows.filter(x=>x.t>=now-86400000&&x.t<=now+120000);
 const last=rows.at(-1),fresh=last&&now-last.t<=90*60000&&last.t<=now+120000;
 set("floodRiverLevel",last?last.v.toFixed(2)+" m"+(fresh?(riverSource.startsWith("scheduled")?" (cached)":""):" (stale)"):"Unavailable");
 set("floodRiverNote",last?(fresh?"Observed ":"Last available (stale) ")+when(last.t)+" Irish time · local staff gauge zero · "+riverSource:"No usable recent OPW observation");
 const prior=fresh?[...rows].reverse().find(x=>last.t-x.t>=30*60000&&last.t-x.t<=90*60000):null;
 set("floodRiverTrend",prior?last.v-prior.v>=.03?"Rising":last.v-prior.v<=-.03?"Falling":"Little change":"Trend unavailable");
 const chart=$("floodRiverChart");if(!chart)return;chart.replaceChildren();
 if(rows.length<2){chart.textContent="Not enough recent observations for a trend chart.";return;}
 const svgNS="http://www.w3.org/2000/svg",svg=document.createElementNS(svgNS,"svg");
 svg.setAttribute("viewBox","0 0 640 150");svg.setAttribute("role","img");svg.setAttribute("aria-label","Boleany water levels over the preceding 24 hours, metres above local gauge zero");
 const lo=Math.min(...rows.map(x=>x.v)),hi=Math.max(...rows.map(x=>x.v)),pad=Math.max(.02,(hi-lo)*.1);
 const y=v=>120-100*(v-lo+pad)/(hi-lo+2*pad),x=t=>55+565*(t-(now-86400000))/86400000;
 for(const v of [hi,lo]){const text=document.createElementNS(svgNS,"text");text.setAttribute("x","48");text.setAttribute("y",String(y(v)+4));text.setAttribute("text-anchor","end");text.setAttribute("fill","currentColor");text.setAttribute("font-size","12");text.textContent=v.toFixed(2)+" m";svg.append(text);}
 let d="",previous=null;
 for(const row of rows){d+=(previous&&row.t-previous.t<=45*60000?"L":"M")+x(row.t).toFixed(1)+" "+y(row.v).toFixed(1)+" ";previous=row;}
 const path=document.createElementNS(svgNS,"path");path.setAttribute("d",d);path.setAttribute("fill","none");path.setAttribute("stroke","#74d4e5");path.setAttribute("stroke-width","2");svg.append(path);
 const label=document.createElementNS(svgNS,"text");label.setAttribute("x","55");label.setAttribute("y","143");label.setAttribute("fill","currentColor");label.setAttribute("font-size","12");label.textContent="Past 24 hours · gaps left blank";svg.append(label);chart.append(svg);
}
// The public daily archive contains OPW's own timestamped Boleany snapshot.
// Use it only as a labelled historical observation when the direct feed fails.
async function archivedRiver(){
 const base="https://raw.githubusercontent.com/dublinblue70/parknacross-weather/main/environment-archive/";
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),10000);
 async function json(path){const r=await fetch(base+path,{signal:c.signal,cache:"no-cache"});if(!r.ok)throw Error("Archive unavailable");return r.json();}
 try{
  const index=await json("index.json");
  const names=(Array.isArray(index.records)?index.records:[]).filter(n=>typeof n==="string"&&/^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().reverse().slice(0,7);
  const items=await Promise.allSettled(names.map(json));
  return items.filter(x=>x.status==="fulfilled").map(x=>x.value.boleany).filter(g=>g?.status==="observed"&&["OPW Boleany 11001","OPW Boleany 11001 latest GeoJSON"].includes(g.source)&&typeof g.water_level_m==="number"&&Number.isFinite(g.water_level_m)&&g.water_level_m>=-10&&g.water_level_m<=30&&Number.isFinite(Date.parse(g.observed_at))&&Date.parse(g.observed_at)<=Date.now()+120000).sort((a,b)=>Date.parse(b.observed_at)-Date.parse(a.observed_at))[0]||null;
 }catch{return null;}finally{clearTimeout(timer);}
}
function renderRiver(){
 showRiver(riverLastRows);
 if(riverArchived){
  const g=riverArchived,stamp=new Date(g.observed_at).toLocaleString("en-IE",{timeZone:"Europe/Dublin",day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"});
  set("floodRiverLevel",g.water_level_m.toFixed(2)+" m (archived)");
  set("floodRiverNote","Archived OPW Boleany observation · "+stamp+" Irish time · direct feed unavailable. Not a current reading.");
  set("floodRiverTrend","Live trend unavailable");
  set("floodRiverChart","24-hour live trend unavailable. The daily environment archive contains historical snapshots.");
 }else if(riverError&&!riverLastRows.length)set("floodRiverNote",riverError);
}
async function loadRiver(){
 if(riverBusy)return;
 riverRequested=true;
 if(Date.now()-riverLastAttempt<900000){renderRiver();return;}
 riverBusy=true;riverLastAttempt=Date.now();riverError="";riverArchived=null;riverLastRows=riverLastRows.filter(x=>x.t>=Date.now()-86400000);
 const button=$("floodRiverRefresh");
 button.disabled=true;set("floodRiverNote","Checking OPW Boleany observations…");
 try{
 const cache=await cachedGauge("11001");
 if(cache?.rows.length&&(!riverLastRows.length||cache.rows.at(-1).t>riverLastRows.at(-1).t)){
  riverLastRows=cache.rows;riverSource="scheduled OPW cache · checked "+when(cache.checked)+(cache.status!=="observed"?" · upstream "+cache.status:"");
 }
 if(riverLastRows.length&&Date.now()-riverLastRows.at(-1).t<=90*60000&&riverLastRows.length>=2)return;
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),7000);
 try{
 const url="https://waterlevel.ie/data/day/11001_0001.csv?"+Math.floor(Date.now()/900000);
   const response=await fetch(url,{cache:"default",signal:controller.signal});
   if(!response.ok)throw Error("Feed unavailable");
   const csv=await response.text();if(csv.length>100000)throw Error("Unexpected data");
   const direct=boleanyRows(csv);if(direct.length&&(!riverLastRows.length||direct.at(-1).t>=riverLastRows.at(-1).t)){riverLastRows=direct;riverSource="station CSV";}
 }catch{}finally{clearTimeout(timer);}
 if(!riverLastRows.length||Date.now()-riverLastRows.at(-1).t>90*60000){
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),7000);
  try{
   const r=await fetch("https://waterlevel.ie/geojson/latest/?"+Math.floor(Date.now()/900000),{signal:c.signal,cache:"default"});
   if(!r.ok)throw Error("Latest OPW feed unavailable");
   const body=await r.text();if(body.length>2000000)throw Error("Unexpected size");
   const latest=boleanyLatest(JSON.parse(body));
   if(latest.length&&(!riverLastRows.length||latest.at(-1).t>riverLastRows.at(-1).t)){
    riverLastRows=[...new Map([...riverLastRows,...latest].map(x=>[x.t,x])).values()].sort((a,b)=>a.t-b.t);riverSource="OPW latest GeoJSON";
   }
  }catch{}finally{clearTimeout(timer);}
 }
 if(!riverLastRows.length||Date.now()-riverLastRows.at(-1).t>90*60000){
  set("floodRiverNote","Recent feeds unavailable; checking public archive…");
  const archived=await archivedRiver();
  if(archived&&(!riverLastRows.length||Date.parse(archived.observed_at)>riverLastRows.at(-1).t))riverArchived=archived;
  riverError="Direct feed unavailable. Open the official OPW station page for readings.";
 }
 }finally{renderRiver();button.disabled=false;riverBusy=false;}
}
window.ParknacrossGISContext={warningScope,boleanyLatest,boleanyRows,gaugeCacheRows,cachedGauge};
document.addEventListener("DOMContentLoaded",()=>{
 mapping();warnings();loadCachedRiver();
 $("floodExtraRain")?.addEventListener("toggle",()=>{if($("floodExtraRain").open)archive();});
 archive();
 if($("floodRiverRefresh"))$("floodRiverRefresh").addEventListener("click",loadRiver);
 setInterval(()=>{if(!document.hidden){archive();warnings();if(riverLastRows.length||riverArchived)renderRiver();loadCachedRiver();if(riverRequested&&Date.now()-riverLastAttempt>=900000&&!riverBusy)loadRiver();}},5*60000);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden){archive();warnings();loadCachedRiver();}});
});
})();
