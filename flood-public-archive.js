/* Public daily archive. Fetch only when the visitor asks. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const base="https://raw.githubusercontent.com/dublinblue70/parknacross-weather/main/environment-archive/";
const validNum=v=>typeof v==="number"&&Number.isFinite(v);
let loadedAt=0,busy=false,records=[];
async function get(path){
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),15000);
 try{const r=await fetch(base+path,{cache:"no-cache",signal:c.signal});if(!r.ok)throw Error("Unavailable");
 const text=await r.text();if(text.length>1000000)throw Error("Unexpected size");return JSON.parse(text);}finally{clearTimeout(timer);}
}
function gauge(v){return v?.status==="observed"&&validNum(v.water_level_m)?v.water_level_m.toFixed(2)+" m":"Unavailable";}
function num(v){return validNum(v)?v.toFixed(1)+" mm":"Unavailable";}
function when(v){const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString("en-IE",{timeZone:"Europe/Dublin",dateStyle:"medium",timeStyle:"short"}):"Unknown";}
function render(){
 const box=$("envDailyRows");box.replaceChildren();
 if(!records.length){box.textContent="No daily observations have been published yet.";return;}
 const wrap=document.createElement("div");wrap.className="env-table-wrap";const t=document.createElement("table"),head=document.createElement("thead"),tr=document.createElement("tr"),body=document.createElement("tbody");
 for(const v of ["Sample time","Previous calendar day rainfall","7-day antecedent rain","Cahore","Boleany","Selected rain events","Warning feed"]){const th=document.createElement("th");th.textContent=v;th.scope="col";tr.append(th);}
 head.append(tr);t.append(head,body);
 for(const d of records){
 const row=document.createElement("tr");
 const events=Array.isArray(d.rain_events)?d.rain_events.filter(x=>validNum(x.total_mm)&&validNum(x.peak_rate_mm_h)&&validNum(x.duration_minutes)):null;
 const details=events?events.map(e=>when(e.start_at)+": "+e.total_mm+" mm / "+e.peak_rate_mm_h+" mm/h / "+e.duration_minutes+" min"+(e.active?" (active)":"")).join("; "):"Unavailable";
 for(const v of [when(d.sampled_at),num(d.daily_rain_mm),num(d.antecedent_7_completed_days_mm),gauge(d.cahore),gauge(d.boleany),d.rain_events_status==="available"?(details||"None meeting filter"):"Unavailable",d.warnings?.status==="feed_observed"?(d.warnings.items?.length||0)+" feed entries · applicability unverified":"Unavailable"]){const td=document.createElement("td");td.textContent=v;row.append(td);}
 body.append(row);
 }
 wrap.append(t);box.append(wrap);
}
async function load(){
 if(busy||Date.now()-loadedAt<300000&&records.length)return;busy=true;$("envDailyLoad").disabled=true;$("envDailyStatus").textContent="Checking public archive…";
 try{
 const index=await get("index.json");if(index.version!==1||!Array.isArray(index.records))throw Error("Invalid index");
 const paths=[...new Set(index.records.filter(x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}\.json$/.test(x)))].sort().reverse().slice(0,7);
 if(!paths.length){records=[];render();$("envDailyStatus").textContent="Archive configured; no observations published yet. The workflow must complete its first run.";return;}
 const result=await Promise.allSettled(paths.map(get));records=result.filter(x=>x.status==="fulfilled"&&x.value?.version===1&&Number.isFinite(Date.parse(x.value.sampled_at))).map(x=>x.value).sort((a,b)=>b.sampled_at.localeCompare(a.sampled_at));loadedAt=Date.now();
 render();$("envDailyStatus").textContent=records.length+"/"+paths.length+" recent daily snapshots loaded. Each gauge has its own observation time; not event peaks or a continuous record.";
 }catch(e){$("envDailyStatus").textContent="Public archive unavailable; existing station archive remains available.";}
 finally{busy=false;$("envDailyLoad").disabled=false;$("envDailyExport").disabled=!records.length;}
}
document.addEventListener("DOMContentLoaded",()=>{
 $("envDailyLoad")?.addEventListener("click",load);
 $("envDailyExport")?.addEventListener("click",()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(records,null,2)+"\n"],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="parknacross-daily-environment.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);});
});
})();
