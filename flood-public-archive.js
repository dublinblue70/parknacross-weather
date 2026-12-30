/* Public daily archive: trends and the original source table. Requests occur on demand. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const base="https://raw.githubusercontent.com/dublinblue70/parknacross-weather/main/environment-archive/";
const validNum=v=>typeof v==="number"&&Number.isFinite(v);
let loadedAt=0,busy=false,records=[],loadedRange=0,expectedDays=[],recordCache=new Map();
async function get(path){
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),15000);
 try{const r=await fetch(base+path,{cache:"no-cache",signal:c.signal});if(!r.ok)throw Error("Unavailable");
 const text=await r.text();if(text.length>1000000)throw Error("Unexpected size");return JSON.parse(text);}finally{clearTimeout(timer);}
}
function gauge(v){return v?.status==="observed"&&validNum(v.water_level_m)?v.water_level_m.toFixed(2)+" m":"Unavailable";}
function num(v){return validNum(v)?v.toFixed(1)+" mm":"Unavailable";}
function when(v){const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString("en-IE",{timeZone:"Europe/Dublin",dateStyle:"medium",timeStyle:"short"}):"Unknown";}
function localDay(v){
 const d=new Date(v);if(!Number.isFinite(d.getTime()))return null;
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Dublin",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).map(x=>[x.type,x.value]));
 return p.year+"-"+p.month+"-"+p.day;
}
function shift(key,n){const d=new Date(key+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
function isDay(v){return typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"));}
function series(rows,days,key){
 const values=new Map();
 for(const r of rows){
  if(key==="rain"){
   if(r.daily_status!=="observed"||!validNum(r.daily_rain_mm)||r.daily_rain_mm<0||!isDay(r.station_day))continue;
   const candidate={day:r.station_day,value:r.daily_rain_mm,time:r.sampled_at};
   if(!values.has(candidate.day)||Date.parse(candidate.time)>Date.parse(values.get(candidate.day).time))values.set(candidate.day,candidate);
  }else{
   const g=r[key],d=localDay(g?.observed_at);
   if(g?.status!=="observed"||!validNum(g.water_level_m)||!d)continue;
   const candidate={day:d,value:g.water_level_m,time:g.observed_at};
   if(!values.has(d)||Date.parse(candidate.time)>Date.parse(values.get(d).time))values.set(d,candidate);
  }
 }
 return days.map(day=>values.get(day)||{day,value:null,time:null});
}
function node(tag,text){const e=document.createElement(tag);if(text!=null)e.textContent=text;return e;}
function svgNode(tag,attrs={},text){const e=document.createElementNS("http://www.w3.org/2000/svg",tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));if(text!=null)e.textContent=text;return e;}
function chart(title,data,unit,bars,color){
 const card=node("article");card.className="gis-trend-chart";card.append(node("h3",title));
 const points=data.filter(d=>validNum(d.value));if(!points.length){card.append(node("p","No observed values in this period."));return card;}
 const w=340,h=184,m={l:42,r:12,t:23,b:34},pw=w-m.l-m.r,ph=h-m.t-m.b;
 const low=bars?0:Math.min(...points.map(d=>d.value)),high=Math.max(...points.map(d=>d.value));
 const pad=bars?Math.max(.5,high*.08):Math.max(.02,(high-low)*.12);
 const min=bars?0:low-pad,max=high+pad;
 const y=v=>m.t+ph*(1-(v-min)/(max-min||1));
 const step=pw/data.length,x=i=>m.l+(i+.5)*step;
 const svg=svgNode("svg",{viewBox:"0 0 "+w+" "+h,role:"img","aria-label":title+" in "+unit+", "+points.length+" observed days of "+data.length+". Missing days are blank. See the table for exact values."});
 svg.append(svgNode("text",{x:m.l,y:12,fill:"currentColor","font-size":10},unit));
 for(let i=0;i<3;i++){const value=min+(max-min)*i/2,yy=y(value);svg.append(svgNode("line",{x1:m.l,x2:w-m.r,y1:yy,y2:yy,stroke:"#587382","stroke-opacity":.38}),svgNode("text",{x:m.l-5,y:yy+4,"text-anchor":"end",fill:"currentColor","font-size":10},value.toFixed(bars?1:2)));}
 let previous=null;
 for(let i=0;i<data.length;i++){
  const d=data[i];if(!validNum(d.value)){previous=null;continue;}
  const yy=y(d.value),xx=x(i),description=d.day+": "+d.value.toFixed(bars?1:2)+" "+unit;
  if(bars){const rect=svgNode("rect",{x:xx-Math.max(2,step*.68)/2,y:yy,width:Math.max(2,step*.68),height:Math.max(1,y(0)-yy),rx:1,fill:color});rect.append(svgNode("title",{},description));svg.append(rect);}
  else{if(previous!==null)svg.append(svgNode("line",{x1:x(previous),x2:xx,y1:y(data[previous].value),y2:yy,stroke:color,"stroke-width":2}));const dot=svgNode("circle",{cx:xx,cy:yy,r:3,fill:color});dot.append(svgNode("title",{},description));svg.append(dot);previous=i;}
 }
 const ticks=[0,Math.floor((data.length-1)/2),data.length-1];
 for(const i of [...new Set(ticks)]){const d=data[i];svg.append(svgNode("text",{x:x(i),y:h-12,fill:"currentColor","font-size":10,"text-anchor":i===0?"start":i===data.length-1?"end":"middle"},d.day.slice(8)+"/"+d.day.slice(5,7)));}
 card.append(svg,node("p",points.length+"/"+data.length+" days with observations · "+unit+(bars?" · civil-day rainfall":" · snapshot above own gauge zero")));
 return card;
}
function archiveDay(r){return isDay(r.archive_day)?r.archive_day:localDay(r.sampled_at);}
function render(){
 const box=$("envDailyRows"),charts=$("envDailyCharts");box.replaceChildren();charts.replaceChildren();
 if(!records.length){box.textContent="No daily observations loaded for this period.";charts.textContent="Trend data unavailable.";return;}
 const rainfallDays=expectedDays.map(d=>shift(d,-1));
 charts.append(chart("Daily rainfall",series(records,rainfallDays,"rain"),"mm",true,"#75cbe9"),chart("Cahore Pier",series(records,expectedDays,"cahore"),"m",false,"#64ccbd"),chart("Boleany River",series(records,expectedDays,"boleany"),"m",false,"#d4b87b"));
 const wrap=node("div");wrap.className="env-table-wrap";const t=node("table"),head=node("thead"),tr=node("tr"),body=node("tbody");
 for(const v of ["Archive date / retrieval","Rainfall day / total / samples","7 days before rainfall day","Cahore level / observed","Boleany level / observed","Selected rain events","Warning feed"]){const th=node("th",v);th.scope="col";tr.append(th);}
 head.append(tr);t.append(head,body);
 const seenEvents=new Set();
 for(const d of records){
 const row=node("tr");
 const events=Array.isArray(d.rain_events)?d.rain_events.filter(x=>validNum(x.total_mm)&&validNum(x.peak_rate_mm_h)&&validNum(x.duration_minutes)):null;
 const details=events?events.map(e=>{const key=[e.start_at,e.end_at,e.total_mm,e.peak_rate_mm_h,e.duration_minutes].join("|");if(seenEvents.has(key))return "Same event also listed in a later snapshot";seenEvents.add(key);return when(e.start_at)+": "+e.total_mm+" mm / "+e.peak_rate_mm_h+" mm/h / "+e.duration_minutes+" min"+(e.active?" (active)":"");}).join("; "):"Unavailable";
 for(const v of [archiveDay(d)+" · "+(d.record_kind==="recovered_rainfall_only"?"rainfall recovered ":"snapshot ")+when(d.sampled_at),(d.station_day||"Unknown")+" · "+num(d.daily_status==="observed"?d.daily_rain_mm:null)+(Number.isInteger(d.daily_sample_count)?" · "+d.daily_sample_count+" samples (continuity unverified)":" · sample count unknown"),num(d.antecedent_7_completed_days_mm)+(d.antecedent_days_with_data===7?"":" · coverage not complete"),gauge(d.cahore)+(d.cahore?.observed_at?" · "+when(d.cahore.observed_at):""),gauge(d.boleany)+(d.boleany?.observed_at?" · "+when(d.boleany.observed_at):""),d.rain_events_status==="available"?(details||"None meeting filter"):"Unavailable",d.warnings?.status==="feed_observed"?(d.warnings.items?.length||0)+" feed entries · "+(d.warnings.scope||"historical scope unverified")+(d.warnings.checked_at?" · checked "+when(d.warnings.checked_at):""):"Unavailable"])row.append(node("td",v));
 body.append(row);
 }
 wrap.append(t);box.append(wrap);
}
async function load(){
 const range=Number($("envDailyRange")?.value||14);
 if(busy||Date.now()-loadedAt<300000&&records.length&&range===loadedRange)return;
 busy=true;$("envDailyLoad").disabled=true;$("envDailyRange").disabled=true;$("envDailyStatus").textContent="Checking public archive…";
 try{
 const index=await get("index.json");if(index.version!==1||!Array.isArray(index.records))throw Error("Invalid index");
 const paths=[...new Set(index.records.filter(x=>typeof x==="string"&&/^\d{4}-\d{2}-\d{2}\.json$/.test(x)&&isDay(x.slice(0,10))))].sort().reverse();
 const last=paths[0]?.slice(0,10);if(!last){records=[];expectedDays=[];render();$("envDailyStatus").textContent="No observations published yet.";return;}
 expectedDays=Array.from({length:range},(_,i)=>shift(last,i-range+1));
 const wanted=expectedDays.map(d=>d+".json").filter(d=>paths.includes(d));
 // Limit concurrent requests and reuse already retrieved immutable snapshots within the session.
 const result=[];
 for(let i=0;i<wanted.length;i+=6){
   result.push(...await Promise.allSettled(wanted.slice(i,i+6).map(async path=>{
    const cached=recordCache.get(path);if(cached&&Date.now()-cached.at<300000)return cached.data;
    const data=await get(path);if(data?.version!==1||!Number.isFinite(Date.parse(data.sampled_at)))throw Error("Invalid snapshot");
    recordCache.set(path,{data,at:Date.now()});return data;
   })));
 }
 records=result.filter(x=>x.status==="fulfilled").map(x=>x.value).sort((a,b)=>archiveDay(b).localeCompare(archiveDay(a)));
 loadedAt=Date.now();loadedRange=range;
 render();
 const today=localDay(Date.now()),age=Math.round((Date.parse(today+"T12:00:00Z")-Date.parse(last+"T12:00:00Z"))/86400000);
 const latest=records.find(r=>r.record_kind!=="recovered_rainfall_only")?.sampled_at;const recovered=records.filter(r=>r.record_kind==="recovered_rainfall_only").length;
 $("envDailyStatus").textContent=records.length+"/"+range+" archive dates loaded"+(recovered?" ("+recovered+" rainfall-only recoveries; no gauge/warning snapshot)":"")+" · "+expectedDays[0]+" to "+last+(age>1?" · archive delayed "+age+" days":age===1?" · latest snapshot yesterday":" · latest snapshot today")+(latest?" · last loaded "+when(latest):"")+". Rainfall uses completed Irish calendar days; gauge charts use observation dates. Missing days stay blank.";
 const totals=["rain","cahore","boleany"].map((key,i)=>series(records,key==="rain"?expectedDays.map(d=>shift(d,-1)):expectedDays,key).filter(x=>validNum(x.value)).length);
 $("envDailyStatus").textContent+=" Coverage: rainfall "+totals[0]+"/"+range+", Cahore "+totals[1]+"/"+range+", Boleany "+totals[2]+"/"+range+".";
 }catch(e){records=[];expectedDays=[];render();$("envDailyStatus").textContent="Public archive unavailable; existing station archive remains available.";}
 finally{busy=false;$("envDailyLoad").disabled=false;$("envDailyRange").disabled=false;$("envDailyExport").disabled=!records.length;}
}
document.addEventListener("DOMContentLoaded",()=>{
 $("envDailyLoad")?.addEventListener("click",load);
 $("envDailyRange")?.addEventListener("change",()=>{if(loadedAt)load();});
 $("envDailyExport")?.addEventListener("click",()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(records,null,2)+"\n"],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="parknacross-daily-environment.json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);});
});
window.ParknacrossEnvironmentalArchive={series,shift,localDay};
})();
