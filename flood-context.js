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
async function archive(){
 const results=await Promise.allSettled([get("/history?hours=74"),get("/daily?days=30")]);
 const rows=results[0].status==="fulfilled"?results[0].value.readings:[];
 for(const hours of [24,72]){
   const result=rolling(rows,hours,Date.now(),window.PARKNACROSS_DATA_CORRECTIONS?.dailyRainMm||{});
   set("flood"+hours,number(result.total)?result.total.toFixed(1)+" mm":"Unavailable");
   set("flood"+hours+"Note",number(result.total)?"Estimate · to "+when(result.end):result.reason);
 }
 const result=calendarTotal(results[1].status==="fulfilled"?results[1].value.days:[]);
 set("flood30",result.count?result.total.toFixed(1)+" mm":"Unavailable");
 set("flood30Note",result.count===30?"30 calendar days · includes today":result.count?"Partial archive · "+result.count+"/30 days":"Daily archive unavailable");
}
let warnBusy=false;
async function warnings(){
 if(warnBusy)return;warnBusy=true;
 const list=$("floodWarningList");
 try{
   let data;
   try{data=await get("/met/warnings");}catch(e){
     const c=new AbortController(),timer=setTimeout(()=>c.abort(),12000);
     try{data=await window.ParknacrossWarnings.fetchOfficial(c.signal);}finally{clearTimeout(timer);}
   }
   const t=Date.parse(data.checked_at||"");
   if(data.county!=="Wexford"||!Array.isArray(data.warnings)||!Number.isFinite(t)||Date.now()-t>15*60000||t>Date.now()+90000)throw Error("Unverified bulletin");
   if(data.warnings.some(w=>!w||typeof w!=="object"))throw Error("Invalid warning");
   const items=window.ParknacrossWarnings.select(data.warnings);
   list.replaceChildren();
   set("floodWarningStatus",items.length?"Official warnings · checked "+when(t):"No active or upcoming weather warnings reported in the Wexford feed · checked "+when(t));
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
 const osm='<a href="https://www.openstreetmap.org/copyright">&copy; OpenStreetMap contributors</a>';
 const street=L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:17,attribution:osm});
 const topo=L.tileLayer("https://tile.openmaps.fr/opentopomap/{z}/{x}/{y}.png",{maxZoom:17,attribution:'<a href="https://github.com/sletuffe/OpenTopoMap">&copy; OpenTopoMap-R</a> <a href="https://openmaps.fr/donate">Donation</a> '+osm});
 const epa="https://gis.epa.ie/geoserver/EPA/wms";
 const attr='<a href="https://gis.epa.ie/">EPA</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
 const rivers=L.tileLayer.wms(epa,{layers:"EPA:WATER_RIVNETROUTES",format:"image/png",transparent:true,version:"1.1.1",attribution:attr,opacity:0.9,zIndex:4});
 const catchments=L.tileLayer.wms(epa,{layers:"EPA:WFD_Catchments",format:"image/png",transparent:true,version:"1.1.1",attribution:attr,opacity:0.45,zIndex:3});
 const layers=[{layer:rivers,control:$("floodRivers"),name:"River flow network",id:"EPA:WATER_RIVNETROUTES"},{layer:catchments,control:$("floodCatchments"),name:"WFD catchments",id:"EPA:WFD_Catchments"}];
 let active=street;
 const baseStatus=()=>set("floodMapStatus",active===street?"Street map · location reference":"Topographic map · generalised terrain and contours, not flood zones");
 for(const layer of [street,topo]){
   layer.on("loading",()=>{if(active===layer)set("floodMapStatus","Loading selected basemap…");});
   layer.on("tileload",()=>{if(active===layer)baseStatus();});
   layer.on("tileerror",()=>{if(active===layer)set("floodMapStatus","Some basemap tiles unavailable. Try the other basemap or official links.");});
 }
 function layerStatus(){
   const selected=layers.filter(x=>x.control.checked);
   set("floodLayerStatus",selected.length?selected.map(x=>x.name+": "+(x.status||"loading")).join(" · "):"Optional layers are off.");
 }
 function legends(){
   const target=$("floodLegends");target.replaceChildren();
   for(const x of layers.filter(x=>x.control.checked)){
     const label=document.createElement("span");label.textContent=x.name+" · EPA legend";
     const img=document.createElement("img");img.alt=x.name+" legend from EPA";img.loading="lazy";
     img.src=epa+"?"+new URLSearchParams({service:"WMS",version:"1.1.1",request:"GetLegendGraphic",format:"image/png",layer:x.id});
     img.addEventListener("error",()=>{img.replaceWith(document.createTextNode(" · Legend unavailable; see EPA metadata."));},{once:true});
     target.append(label,img);
   }
 }
 for(const x of layers){
   x.layer.on("loading",()=>{x.status="loading";layerStatus();});
   x.layer.on("tileload",()=>{if(x.status!=="some tiles unavailable")x.status="displaying";layerStatus();});
   x.layer.on("tileerror",()=>{x.status="some tiles unavailable";layerStatus();});
   x.control.addEventListener("change",()=>{if(x.control.checked){x.status="loading";x.layer.addTo(map);}else map.removeLayer(x.layer);layerStatus();legends();});
 }
 $("floodBase").addEventListener("change",()=>{map.removeLayer(active);active=$("floodBase").value==="terrain"?topo:street;active.addTo(map);});
 $("floodReset").addEventListener("click",()=>map.setView([52.62,-6.27],11));
 street.addTo(map);layerStatus();
 }catch(e){set("floodMapStatus","Map unavailable. Use the official map links below.");set("floodLayerStatus","Map layers unavailable.");for(const id of ["floodBase","floodRivers","floodCatchments","floodReset"])if($(id))$(id).disabled=true;}
}
document.addEventListener("DOMContentLoaded",()=>{
 mapping();archive();warnings();
 setInterval(()=>{if(!document.hidden){archive();warnings();}},15*60000);
 document.addEventListener("visibilitychange",()=>{if(!document.hidden){archive();warnings();}});
});
})();
