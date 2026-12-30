/* Local survey and environmental archive. No upload or server writes. */
(()=>{
"use strict";
const $=id=>document.getElementById(id),set=(id,s)=>{if($(id))$(id).textContent=s;};
const fieldKey="parknacross.flood.survey.v1",eventKey="parknacross.flood.event-notes.v1";
let map,points,position=null,observations=[],snapshots=[],rainRows=[],lastRainLoad=0,rainBusy=false;
const validNum=v=>v!==null&&v!==""&&v!==undefined&&Number.isFinite(Number(v));
const fmtDate=v=>new Date(v).toLocaleString("en-IE",{timeZone:"Europe/Dublin",dateStyle:"medium",timeStyle:"short"});
const dayKey=t=>{const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Dublin",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(t)).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;};
const shiftDay=(d,n)=>new Date(Date.parse(d+"T12:00:00Z")+n*86400000).toISOString().slice(0,10);
function read(key){try{const v=JSON.parse(localStorage.getItem(key)||"[]");return Array.isArray(v)?v.slice(0,500):[];}catch{return [];}}
function store(key,rows){try{localStorage.setItem(key,JSON.stringify(rows));return true;}catch{return false;}}
function download(name,data,type){
 const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement("a");
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function csvCell(value){
 let s=String(value??"");if(/^[\s]*[=+@\-]/.test(s)&&!/^[-+]?\d+(\.\d+)?$/.test(s))s="'"+s;
 return '"'+s.replace(/"/g,'""')+'"';
}
function csv(rows,headers){return [headers,...rows.map(r=>headers.map(k=>r[k]??""))].map(row=>row.map(csvCell).join(",")).join("\r\n")+"\r\n";}
const types=["Standing water","Dry comparison site","Blocked drain","Drainage channel","Culvert inlet","Culvert outlet","Road drainage","Stream overflow","Shoreline reference","Cliff or dune erosion","Sediment deposition","Other"];
const waterStates=["Standing water","Flowing water","Dry","Not assessed"];
const inBounds=(lat,lon)=>validNum(lat)&&validNum(lon)&&Number(lat)>=52.35&&Number(lat)<=52.95&&Number(lon)>=-6.65&&Number(lon)<=-5.95;
function setPosition(lat,lon,accuracy,method){
 if(!inBounds(lat,lon)){position=null;set("fieldLocationStatus","Location is outside the North Wexford study area.");return;}
 position={latitude:Number(lat),longitude:Number(lon),gps_accuracy_m:validNum(accuracy)?Math.round(Number(accuracy)*10)/10:null,location_method:method};
 $("fieldLat").value=position.latitude.toFixed(7);$("fieldLon").value=position.longitude.toFixed(7);
 set("fieldLocationStatus",method+" · "+position.latitude.toFixed(6)+", "+position.longitude.toFixed(6)+(position.gps_accuracy_m!==null?" · reported accuracy ±"+position.gps_accuracy_m+" m":" · accuracy unknown"));
}
function table(container,headers,rows,empty){
 container.replaceChildren();if(!rows.length){container.textContent=empty;return;}
 const wrap=document.createElement("div");wrap.className="env-table-wrap";const t=document.createElement("table"),head=document.createElement("thead"),tr=document.createElement("tr"),body=document.createElement("tbody");
 for(const h of headers){const th=document.createElement("th");th.scope="col";th.textContent=h;tr.append(th);}
 head.append(tr);t.append(head,body);
 for(const row of rows){const tr=document.createElement("tr");for(const value of row){const td=document.createElement("td");if(value instanceof Node)td.append(value);else td.textContent=String(value??"—");tr.append(td);}body.append(tr);}
 wrap.append(t);container.append(wrap);
}
function button(label,fn){const b=document.createElement("button");b.type="button";b.className="button";b.textContent=label;b.addEventListener("click",fn);return b;}
function observationFeature(o){return {type:"Feature",geometry:{type:"Point",coordinates:[o.longitude,o.latitude]},properties:{...o}};}
function validObservation(o){
 return o&&typeof o.observation_id==="string"&&inBounds(o.latitude,o.longitude)&&types.includes(o.feature_type)&&waterStates.includes(o.water_presence)&&Number.isFinite(Date.parse(o.observed_at_utc));
}
function renderField(){
 observations=observations.filter(validObservation);if(points)points.clearLayers();
 for(const o of observations){
 if(points){
 const shoreline=["Shoreline reference","Cliff or dune erosion","Sediment deposition"].includes(o.feature_type);
 const note=document.createElement("div");note.textContent=o.feature_type+" · "+fmtDate(o.observed_at_utc)+(o.site_id?" · site "+o.site_id:"")+(o.gps_accuracy_m!==null?" · GPS ±"+o.gps_accuracy_m+" m":" · accuracy unknown");
 L.circleMarker([o.latitude,o.longitude],{radius:6,color:"#fff",weight:1.5,fillColor:shoreline?"#d39745":"#5cbfc2",fillOpacity:.9}).bindPopup(note).addTo(points);
 }}
 table($("fieldList"),["Observed","Feature / site","Water","Position","Action"],observations.slice().reverse().map(o=>[fmtDate(o.observed_at_utc),o.feature_type+(o.site_id?" · "+o.site_id:""),o.water_presence,o.latitude.toFixed(5)+", "+o.longitude.toFixed(5),button("Delete",()=>{if(!confirm("Delete this local observation?"))return;observations=observations.filter(x=>x.observation_id!==o.observation_id);const ok=store(fieldKey,observations);renderField();set("fieldSaveStatus",ok?"Observation deleted.":"Storage unavailable; export remaining records.")})]),"No local survey observations saved.");
 $("fieldExport").disabled=!observations.length;$("fieldExportGeo").disabled=!observations.length;
 const sites=[...new Set(observations.filter(o=>o.feature_type==="Shoreline reference"&&o.site_id).map(o=>o.site_id))];
 const comparisons=[];
 for(const site of sites){
 const visits=observations.filter(o=>o.feature_type==="Shoreline reference"&&o.site_id===site).sort((a,b)=>a.observed_at_utc.localeCompare(b.observed_at_utc));
 if(visits.length<2)continue;
 const a=visits[0],b=visits.at(-1),distance=L.latLng(a.latitude,a.longitude).distanceTo(L.latLng(b.latitude,b.longitude));
 const accuracy=a.gps_accuracy_m!==null&&b.gps_accuracy_m!==null?a.gps_accuracy_m+b.gps_accuracy_m:null;
 comparisons.push([site,fmtDate(a.observed_at_utc),fmtDate(b.observed_at_utc),distance.toFixed(1)+" m",accuracy===null?"GPS accuracy unknown":distance<=accuracy?"Within combined reported GPS uncertainty":"Exceeds combined reported GPS accuracy; repeat/verify"]);
 }
 table($("shoreComparisons"),["Reference site","First visit","Latest visit","Point separation","Interpretation"],comparisons,"Add two shoreline reference observations with the same site ID to compare positions.");
}
function saveField(e){
 e.preventDefault();
 if(observations.length>=500){set("fieldSaveStatus","Local record limit reached. Export records before deleting older observations.");return;}
 const lat=Number($("fieldLat").value),lon=Number($("fieldLon").value);
 if(!$("fieldLat").value||!$("fieldLon").value||!inBounds(lat,lon)){set("fieldSaveStatus","Choose valid North Wexford coordinates.");return;}
 const same=position&&Math.abs(position.latitude-lat)<.0000001&&Math.abs(position.longitude-lon)<.0000001;
 const type=$("fieldType").value,water=$("fieldWater").value,depth=$("fieldDepth").value;
 if(!types.includes(type)||!waterStates.includes(water)||depth!==""&&(!validNum(depth)||Number(depth)<0||Number(depth)>1000)){set("fieldSaveStatus","Check the observation fields.");return;}
 const o={observation_id:crypto.randomUUID?.()||Date.now()+"-"+Math.random().toString(36).slice(2),
 observed_at_utc:new Date().toISOString(),latitude:lat,longitude:lon,gps_accuracy_m:same?position.gps_accuracy_m:null,location_method:same?position.location_method:"Manual coordinates",
 feature_type:type,water_presence:water,estimated_depth_cm:depth===""?null:Number(depth),site_id:$("fieldSite").value.trim().slice(0,60),
 recent_rain_context:$("fieldRainContext").value.trim().slice(0,200),public_access:$("fieldAccess").value,notes:$("fieldNotes").value.trim().slice(0,800),
 photo_reference:$("fieldPhoto").value.trim().slice(0,200),verification_status:"Unverified field observation"};
 observations.push(o);const ok=store(fieldKey,observations);renderField();
 set("fieldSaveStatus",ok?"Observation saved on this device only. Export a backup.":"Saved for this session only; browser storage unavailable. Export now.");
 $("fieldNotes").value="";$("fieldPhoto").value="";$("fieldDepth").value="";
}
function gps(){
 if(!navigator.geolocation){set("fieldLocationStatus","GPS not supported. Use map centre or manual coordinates.");return;}
 const b=$("fieldGPS");b.disabled=true;set("fieldLocationStatus","Requesting device location…");
 navigator.geolocation.getCurrentPosition(p=>{b.disabled=false;setPosition(p.coords.latitude,p.coords.longitude,p.coords.accuracy,"Device GPS");if(position)map.setView([position.latitude,position.longitude],Math.max(map.getZoom(),15));},()=>{b.disabled=false;set("fieldLocationStatus","Location unavailable or permission denied. Use map centre or manual coordinates.");},{enableHighAccuracy:true,timeout:15000,maximumAge:0});
}
function wetPeriods(rows,threshold,today){
 const valid=new Map();
 for(const row of Array.isArray(rows)?rows:[]){
 if(!row||!/^\d{4}-\d{2}-\d{2}$/.test(row.day)||row.day>=today||!validNum(row.rain_mm)||Number(row.rain_mm)<0||!validNum(row.sample_count)||Number(row.sample_count)<=0)continue;
 valid.set(row.day,Number(row.rain_mm));
 }
 const result=[];let event=null;
 for(const [date,mm] of [...valid].sort((a,b)=>a[0].localeCompare(b[0]))){
 if(mm<threshold){event=null;continue;}
 if(!event||shiftDay(event.end,1)!==date){event={start:date,end:date,days:1,rain_mm:mm,peak_day_mm:mm};result.push(event);}
 else{event.end=date;event.days++;event.rain_mm+=mm;event.peak_day_mm=Math.max(event.peak_day_mm,mm);}
 }
 return {periods:result.reverse(),validDays:valid.size};
}
function renderRain(){
 const threshold=Number($("eventThreshold").value);
 if(![5,10,20,30].includes(threshold))return;
 const result=wetPeriods(rainRows,threshold,dayKey(Date.now()));
 table($("rainArchiveList"),["Start","End","Days","Rain total","Wettest day"],result.periods.map(x=>[x.start,x.end,x.days,x.rain_mm.toFixed(1)+" mm",x.peak_day_mm.toFixed(1)+" mm"]),"No matching observed days in the loaded archive.");
 set("rainArchiveStatus",result.validDays+" completed calendar days with data in the requested 90-day window · "+result.periods.length+" wet-day periods ≥ "+threshold+" mm/day. Missing days break periods; today's incomplete total excluded. These are rainfall periods, not verified floods.");
 $("rainArchiveExport").disabled=!result.periods.length;
}
async function loadRain(){
 if(rainBusy)return;
 if(lastRainLoad&&Date.now()-lastRainLoad<900000){if(rainRows.length)renderRain();return;}
 rainBusy=true;lastRainLoad=Date.now();$("rainArchiveLoad").disabled=true;
 set("rainArchiveStatus","Loading station daily archive…");
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),18000);
 try{
 const api=window.PARKNACROSS_CONFIG?.apiBase;if(!api)throw Error("Station API unavailable");
 const res=await fetch(api.replace(/\/$/,"")+"/daily?days=90",{signal:c.signal});if(!res.ok)throw Error("Archive unavailable");
 const d=await res.json();if(!Array.isArray(d.days))throw Error("Unexpected archive format");
 rainRows=d.days;renderRain();
 }catch(e){set("rainArchiveStatus","Station archive unavailable. Try again after 15 minutes.");}
 finally{clearTimeout(timer);$("rainArchiveLoad").disabled=false;rainBusy=false;}
}
function currentText(id){return $(id)?.textContent?.trim().slice(0,1000)||"Unavailable";}
function capture(){
 if(snapshots.length>=500){set("eventSnapshotStatus","Record limit reached. Export before deleting records.");return;}
 const entry={id:crypto.randomUUID?.()||Date.now().toString(),recorded_at_utc:new Date().toISOString(),label:$("eventLabel").value.trim().slice(0,100)||"Environmental observation",
 rainfall_today:currentText("floodToday"),rainfall_today_note:currentText("floodTodayNote"),rainfall_intensity:currentText("floodRate"),rainfall_intensity_note:currentText("floodRateNote"),
 cahore_water_level:currentText("cahoreWaterLevel"),cahore_note:currentText("cahoreWaterUpdated"),boleany_water_level:currentText("floodRiverLevel"),boleany_note:currentText("floodRiverNote"),
 weather_warning_status:currentText("floodWarningStatus"),warning_details:currentText("floodWarningList"),notes:$("eventNotes").value.trim().slice(0,800)};
 snapshots.push(entry);const ok=store(eventKey,snapshots);renderSnapshots();set("eventSnapshotStatus",ok?"Snapshot saved locally. Values are the displayed observations, not simultaneous readings.":"Session only; export now to avoid losing the record.");
 $("eventLabel").value="";$("eventNotes").value="";
}
function renderSnapshots(){
 table($("eventSnapshotList"),["Recorded","Label","Rain today","Cahore","Boleany","Action"],snapshots.slice().reverse().map(o=>[fmtDate(o.recorded_at_utc),o.label,o.rainfall_today,o.cahore_water_level,o.boleany_water_level,button("Delete",()=>{if(!confirm("Delete this local snapshot?"))return;snapshots=snapshots.filter(x=>x.id!==o.id);const ok=store(eventKey,snapshots);renderSnapshots();set("eventSnapshotStatus",ok?"Snapshot deleted.":"Storage unavailable; export remaining records.")})]),"No local environmental snapshots saved.");
 $("eventSnapshotExport").disabled=!snapshots.length;
}
/* Portable private backups. The passphrase never leaves the browser. */
function encode64(a){let s="";for(let i=0;i<a.length;i+=8192)s+=String.fromCharCode(...a.subarray(i,i+8192));return btoa(s);}
function decode64(s){return Uint8Array.from(atob(s),x=>x.charCodeAt(0));}
async function backupKey(pass,salt){
 const base=await crypto.subtle.importKey("raw",new TextEncoder().encode(pass),"PBKDF2",false,["deriveKey"]);
 return crypto.subtle.deriveKey({name:"PBKDF2",salt,iterations:600000,hash:"SHA-256"},base,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
}
async function exportBackup(){
 const pass=$("fieldBackupPass").value;
 if(pass.length<12){set("fieldBackupStatus","Use a passphrase of at least 12 characters. Keep it safe; lost passphrases cannot be recovered.");return;}
 try{
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12)),key=await backupKey(pass,salt);
 const plain=new TextEncoder().encode(JSON.stringify({version:1,observations,snapshots}));
 const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},key,plain));
 download("parknacross-private-survey-"+dayKey(Date.now())+".json",JSON.stringify({format:"parknacross-encrypted-survey",version:1,salt:encode64(salt),iv:encode64(iv),ciphertext:encode64(ciphertext)})+"\n","application/json");
 set("fieldBackupStatus","Encrypted backup downloaded. Store it in your private cloud folder; it is not uploaded automatically.");
 }catch(e){set("fieldBackupStatus","Backup encryption failed. Use a secure browser over HTTPS.");}
 finally{$("fieldBackupPass").value="";}
}
function cleanObservation(o){
 if(!validObservation(o))return null;
 const txt=(v,n)=>String(v??"").slice(0,n);
 return {observation_id:txt(o.observation_id,100),observed_at_utc:new Date(o.observed_at_utc).toISOString(),
 latitude:Number(o.latitude),longitude:Number(o.longitude),gps_accuracy_m:validNum(o.gps_accuracy_m)&&Number(o.gps_accuracy_m)>=0?Number(o.gps_accuracy_m):null,
 location_method:txt(o.location_method,60),feature_type:o.feature_type,water_presence:o.water_presence,estimated_depth_cm:validNum(o.estimated_depth_cm)&&Number(o.estimated_depth_cm)>=0&&Number(o.estimated_depth_cm)<=1000?Number(o.estimated_depth_cm):null,
 site_id:txt(o.site_id,60),recent_rain_context:txt(o.recent_rain_context,200),public_access:txt(o.public_access,60),notes:txt(o.notes,800),photo_reference:txt(o.photo_reference,200),verification_status:"Unverified field observation"};
}
function cleanSnapshot(o){
 if(!o||typeof o.id!=="string"||!Number.isFinite(Date.parse(o.recorded_at_utc)))return null;
 const keys=["id","recorded_at_utc","label","rainfall_today","rainfall_today_note","rainfall_intensity","rainfall_intensity_note","cahore_water_level","cahore_note","boleany_water_level","boleany_note","weather_warning_status","warning_details","notes"];
 return Object.fromEntries(keys.map(k=>[k,String(o[k]??"").slice(0,k==="id"?100:1000)]));
}
async function importBackup(){
 const f=$("fieldBackupFile").files[0],pass=$("fieldBackupPass").value;
 if(!f||!pass){set("fieldBackupStatus","Choose an encrypted backup and enter its passphrase.");return;}
 if(f.size>8000000){set("fieldBackupStatus","Backup exceeds 8 MB.");return;}
 try{
 const pack=JSON.parse(await f.text());
 if(pack.format!=="parknacross-encrypted-survey"||pack.version!==1)throw Error("Unsupported backup");
 const salt=decode64(pack.salt),iv=decode64(pack.iv);if(salt.length!==16||iv.length!==12)throw Error("Invalid backup");
 const key=await backupKey(pass,salt),raw=await crypto.subtle.decrypt({name:"AES-GCM",iv},key,decode64(pack.ciphertext));
 const d=JSON.parse(new TextDecoder().decode(raw));if(d.version!==1||!Array.isArray(d.observations)||!Array.isArray(d.snapshots)||d.observations.length>500||d.snapshots.length>500)throw Error("Invalid records");
 const a=d.observations.map(cleanObservation),b=d.snapshots.map(cleanSnapshot);if(a.some(x=>!x)||b.some(x=>!x))throw Error("Invalid records");
 const newObs=[...new Map([...a,...observations].map(x=>[x.observation_id,x])).values()],newSnapshots=[...new Map([...b,...snapshots].map(x=>[x.id,x])).values()];
 if(newObs.length>500||newSnapshots.length>500)throw Error("Merged record limit exceeded");
 if(!confirm("Merge these private records into this device? Existing local records with the same IDs are kept."))return;
 observations=newObs;snapshots=newSnapshots;const fieldOK=store(fieldKey,observations),eventOK=store(eventKey,snapshots),ok=fieldOK&&eventOK;renderField();renderSnapshots();
 set("fieldBackupStatus",ok?"Backup merged and saved locally. Re-export to update the private central backup.":"Merged in memory; one or both local stores could not be saved. Export now.");
 }catch(e){set("fieldBackupStatus","Unable to import. Check the passphrase, backup format and record limits.");}
 finally{$("fieldBackupPass").value="";$("fieldBackupFile").value="";}
}
function attach(m){
 if(map)return;map=m;points=L.layerGroup();observations=read(fieldKey).map(cleanObservation).filter(Boolean);snapshots=read(eventKey).map(cleanSnapshot).filter(Boolean);
 $("fieldMapShow").addEventListener("change",()=>{$("fieldMapShow").checked?points.addTo(map):map.removeLayer(points);});
 $("fieldGPS").addEventListener("click",gps);
 $("fieldUseCentre").addEventListener("click",()=>{const p=map.getCenter();setPosition(p.lat,p.lng,null,"Map centre");});
 $("fieldForm").addEventListener("submit",saveField);
 $("fieldBackupSave").addEventListener("click",exportBackup);
 $("fieldBackupRestore")?.addEventListener("click",importBackup);
 $("fieldExport").addEventListener("click",()=>download("parknacross-field-survey.csv",csv(observations,["observation_id","observed_at_utc","latitude","longitude","gps_accuracy_m","location_method","feature_type","water_presence","estimated_depth_cm","site_id","recent_rain_context","public_access","notes","photo_reference","verification_status"]),"text/csv;charset=utf-8"));
 $("fieldExportGeo").addEventListener("click",()=>download("parknacross-field-survey.geojson",JSON.stringify({type:"FeatureCollection",features:observations.map(observationFeature)},null,2),"application/geo+json"));
 renderField();renderSnapshots();
 $("rainArchiveLoad").addEventListener("click",loadRain);
 $("eventThreshold").addEventListener("change",()=>{if(rainRows.length)renderRain();});
 $("rainArchiveExport").addEventListener("click",()=>download("parknacross-wet-day-periods.csv",csv(wetPeriods(rainRows,Number($("eventThreshold").value),dayKey(Date.now())).periods,["start","end","days","rain_mm","peak_day_mm"]),"text/csv;charset=utf-8"));
 $("eventSnapshotSave").addEventListener("click",capture);
 $("eventSnapshotExport").addEventListener("click",()=>download("parknacross-environmental-snapshots.csv",csv(snapshots,["id","recorded_at_utc","label","rainfall_today","rainfall_today_note","rainfall_intensity","rainfall_intensity_note","cahore_water_level","cahore_note","boleany_water_level","boleany_note","weather_warning_status","warning_details","notes"]),"text/csv;charset=utf-8"));
}
window.ParknacrossField={attach,wetPeriods,csv};
})();
