/* Local planning aids: forecast rainfall and observed coastal wind stay separate. */
(() => {
 'use strict';
 const HOUR=3600000,number=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
 const stamp=v=>typeof v==='number'?v*(v<1e12?1000:1):Date.parse(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(v)?v+'Z':v||'');
 const fresh=(t,max,now)=>Number.isFinite(t)&&t<=now+90000&&now-t<=max;
 const bearing=d=>((d%360)+360)%360;
 const compass=d=>['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'][Math.round(bearing(d)/22.5)%16];
 function rainOutlook(feed,now=Date.now()){
  if(!fresh(stamp(feed?.fetched_at),90*60000,now)||!Array.isArray(feed?.points))return null;
  const start=Math.floor(now/HOUR)*HOUR,byHour=new Map();
  for(const p of feed.points){const t=number(p.epoch),r=number(p.rain_mm);if(t!==null&&t*1000%HOUR===0)byHour.set(t*1000,r!==null&&r>=0&&r<=100?r:null);}
  const slots=Array.from({length:6},(_,i)=>({from:start+i*HOUR,to:start+(i+1)*HOUR,mm:byHour.get(start+i*HOUR)??null}));
  if(slots.every(s=>s.mm===null))return null;
  const wet=slots.find(s=>s.mm!==null&&s.mm>=.1),complete=slots.every(s=>s.mm!==null),covered=slots.filter(s=>s.mm!==null).length;
  return {slots,wet,complete,covered,retrieved:stamp(feed.fetched_at)};
 }
 function observedRain(c,now=Date.now()){
  const at=c?.received_at?stamp(c.received_at):c?.epoch?stamp(Number(c.epoch)):NaN,rate=number(c?.rain_rate_mm_h);
  if(!fresh(at,10*60000,now)||rate===null||rate<0||rate>500)return null;
  return {rate,time:at,detected:rate>0};
 }
 function rainHeadline(view,observed,now=Date.now()){
  if(observed?.detected)return 'Rain detected at Parknacross now';
  if(!view)return 'Hourly rain outlook unavailable';
  return view.wet?(view.wet.from<=now?'Rain forecast this hour':`Rain forecast around ${new Date(view.wet.from).toLocaleTimeString('en-IE',{timeZone:'Europe/Dublin',hour:'2-digit',minute:'2-digit'})}`):view.complete?'Forecast shows little rain · local showers remain possible':'Limited rainfall forecast · local showers remain possible';
 }
 // Five-minute speed-weighted vector mean. Samples are keyed by actual observation
 // time so two page components cannot count the same GW3001 packet twice.
 const WIND_DIRECTION_MIN_KMH=5,WIND_AVERAGE_MS=5*60000,windSamples=new Map();
 function coastalWind(c,now=Date.now()){
  const time=c?.received_at?stamp(c.received_at):c?.epoch?stamp(Number(c.epoch)):NaN;
  if(!fresh(time,10*60000,now))return {state:'unavailable'};
  const speed=number(c?.wind_speed_kmh),gust=number(c?.wind_gust_kmh),raw=number(c?.wind_direction_deg);
  if(speed===null||speed<0||speed>250)return {state:'unavailable'};
  // Never carry a previous strong-wind bearing through a calm/variable spell.
  if(speed<1){windSamples.clear();return {state:'calm',speed,gust,time};}
  if(speed<WIND_DIRECTION_MIN_KMH){windSamples.clear();return {state:'light-variable',speed,gust,time};}
  if(raw===null||raw<0||raw>360)return {state:'direction-unavailable',speed,gust,time};
  for(const epoch of windSamples.keys()){
   if(epoch<now-WIND_AVERAGE_MS||epoch>now+90000)windSamples.delete(epoch);
  }
  if(time>=now-WIND_AVERAGE_MS)windSamples.set(time,{speed,from:bearing(raw)});
  const samples=[...windSamples.entries()].filter(([t])=>t>=now-WIND_AVERAGE_MS&&t<=now+90000);
  let north=0,east=0,weight=0;
  for(const [,s] of samples){
   const angle=s.from*Math.PI/180;
   north+=s.speed*Math.cos(angle);east+=s.speed*Math.sin(angle);weight+=s.speed;
  }
  const count=samples.length,resultant=weight>0?Math.hypot(north,east)/weight:0;
  // Opposing directions cancel: a numerical mean would be misleading.
  if(count>=2&&resultant<0.45)return {state:'variable',speed,gust,time,sampleCount:count};
  const from=count>=2?bearing(Math.atan2(east,north)*180/Math.PI):bearing(raw),to=bearing(from+180);
  const exposure=from>=45&&from<165?'Onshore':from>=225&&from<345?'Offshore':'Alongshore';
  return {state:'wind',speed,gust,time,from,to,exposure,fromName:compass(from),toName:compass(to),
   averaged:count>=2,sampleCount:count};
 }
 function laundryDryingWindows(feed,now=Date.now()){
  const fetched=stamp(feed?.fetched_at);
  if(!fresh(fetched,90*60000,now)||!Array.isArray(feed?.points))return {state:'unavailable'};
  const start=Math.ceil(now/HOUR)*HOUR,end=now+24*HOUR;
  const rows=feed.points.map(p=>({
   epoch:number(p?.epoch),temperature:number(p?.temperature_c),wind:number(p?.wind_kmh),
   rain:number(p?.rain_mm),daylight:typeof p?.daylight==='boolean'?p.daylight:null
  })).filter(p=>p.epoch!==null&&p.epoch*1000>=start&&p.epoch*1000<end
   &&p.epoch*1000%HOUR===0).sort((a,b)=>a.epoch-b.epoch);
  const complete=rows.filter(p=>p.temperature!==null&&p.temperature>=-30&&p.temperature<=45
   &&p.wind!==null&&p.wind>=0&&p.wind<=150&&p.rain!==null&&p.rain>=0&&p.rain<=100
   &&p.daylight!==null);
  const runs=[];let run=[];
  function finish(){
   if(run.length>=2){
    const temperature=run.reduce((sum,p)=>sum+p.temperature,0)/run.length;
    const wind=run.reduce((sum,p)=>sum+p.wind,0)/run.length;
    const hours=run.length;
    const quality=temperature>=13&&wind>=6&&wind<=25?'Good'
     :temperature>=8&&wind>=4&&wind<=32?'Fair'
     :temperature>=5&&wind>=2?'Limited':null;
    if(quality)runs.push({from:run[0].epoch*1000,to:(run[run.length-1].epoch+3600)*1000,
     hours,temperature,wind,quality});
   }
   run=[];
  }
  for(const p of rows){
   const valid=p.temperature!==null&&p.temperature>=-30&&p.temperature<=45
    &&p.wind!==null&&p.wind>=0&&p.wind<=150&&p.rain!==null&&p.rain>=0&&p.rain<0.1
    &&p.daylight===true;
   if(valid&&(!run.length||p.epoch===run[run.length-1].epoch+3600))run.push(p);
   else{finish();if(valid)run.push(p);}
  }
  finish();
  const rank={Good:3,Fair:2,Limited:1};
  runs.sort((a,b)=>rank[b.quality]-rank[a.quality]||b.hours-a.hours||a.from-b.from);
  return {state:complete.length>=2?'available':'sparse',windows:runs.slice(0,3),
   covered:complete.length,receivedAt:fetched};
 }
 window.ParknacrossLocalPlanning={rainOutlook,observedRain,rainHeadline,coastalWind,laundryDryingWindows};
 document.addEventListener('DOMContentLoaded',()=>{
  const rain=document.querySelector('[data-rain-outlook]'),wind=document.querySelector('[data-coastal-compass]'),laundry=document.querySelector('[data-laundry-window]');if(!rain&&!wind&&!laundry)return;
  const base=(window.PARKNACROSS_CONFIG?.apiBase||window.PARKNACROSS_API_BASE||'https://parknacross-weather.dave-s-carter.workers.dev').replace(/\/$/,'');
  const text=(host,key,value)=>{const el=host?.querySelector(`[data-${key}]`);if(el)el.textContent=value;};
  const time=t=>new Date(t).toLocaleTimeString('en-IE',{timeZone:'Europe/Dublin',hour:'2-digit',minute:'2-digit'});
  let forecast=null,current=null,rainLoading=false,windLoading=false;
  const forecastSource=()=>forecast?.fallback===true?'Open-Meteo forecast (backup)':'Met Éireann point forecast';
  function renderRain(){if(!rain)return;const view=rainOutlook(forecast),observed=observedRain(current),list=rain.querySelector('[data-rain-slots]');list.replaceChildren();
   text(rain,'rain-summary',rainHeadline(view,observed));
   text(rain,'rain-observed',observed?`Station observation · ${time(observed.time)} Irish time · ${observed.rate.toFixed(1)} mm/h${observed.detected?' detected.':'. Light rain may not register on the sensor.'}`:'Current station rain reading unavailable. Forecast amounts below do not confirm whether it is raining now.');
   if(!view){text(rain,'rain-context','Try Refresh, or open the radar for the latest rain picture.');text(rain,'rain-source','Forecast data is missing or too old to use.');return;}
   text(rain,'rain-context',`${view.complete?'Six forecast hours':`${view.covered} of 6 forecast hours available`} · ${observed?.detected&&!view.wet?'The forecast is missing the rain detected locally. ':''}Forecasts can miss light rain and local showers; 0 mm does not mean it is dry now.`);
   for(const s of view.slots){const item=document.createElement('li');item.dataset.level=s.mm===null?'missing':s.mm>=1?'wet':s.mm>=.1?'light':'dry';const label=document.createElement('span'),value=document.createElement('strong');label.textContent=`${time(s.from)}–${time(s.to)}`;value.textContent=s.mm===null?'Unavailable':s.mm===0?'0.0 mm':s.mm<.1?'<0.1 mm':`${s.mm.toFixed(1)} mm`;item.append(label,value);list.append(item);}
   text(rain,'rain-source',`${forecastSource()} · retrieved ${time(view.retrieved)} Irish time. Amounts cover whole forecast hours, including the current hour; this is forecast rain, not detected rain or a radar arrival estimate.`);
  }
  function renderLaundry(){
   if(!laundry)return;
   const view=laundryDryingWindows(forecast);
   const list=laundry.querySelector('[data-laundry-windows]');list.replaceChildren();
   if(view.state==='unavailable'){
    text(laundry,'laundry-summary','Laundry forecast unavailable');
    text(laundry,'laundry-source','A fresh hourly forecast is not available right now.');
    return;
   }
   if(view.state==='sparse'){
    text(laundry,'laundry-summary','Not enough complete hourly data');
    text(laundry,'laundry-source',`${forecastSource()} · ${view.covered} complete hours available. Rain, temperature, wind and daylight are all required for a window.`);
    return;
   }
   if(!view.windows.length){
    text(laundry,'laundry-summary','No promising drying window in the next 24 hours');
    text(laundry,'laundry-source',`${forecastSource()} · ${view.covered} complete forecast hours. No two-hour rain-free daylight period with useful warmth and airflow was found.`);
    return;
   }
   text(laundry,'laundry-summary',view.windows.length===1?'A possible outdoor drying window':'Best outdoor drying windows');
   const todayKey=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Dublin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   const dateKey=t=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Dublin',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
   const time=t=>new Date(t).toLocaleTimeString('en-IE',{timeZone:'Europe/Dublin',hour:'2-digit',minute:'2-digit'});
   for(const window of view.windows){
    const item=document.createElement('li'),detail=document.createElement('div'),range=document.createElement('strong'),meta=document.createElement('span');
    const firstDay=dateKey(window.from),lastDay=dateKey(window.to-1);
    const day=firstDay===todayKey?'Today':firstDay===dateKey(Date.now()+24*HOUR)?'Tomorrow':new Date(window.from).toLocaleDateString('en-IE',{timeZone:'Europe/Dublin',weekday:'short',day:'numeric',month:'short'});
    const endDay=lastDay!==firstDay?new Date(window.to-1).toLocaleDateString('en-IE',{timeZone:'Europe/Dublin',weekday:'short',day:'numeric',month:'short'}):'';
    range.textContent=`${day}${endDay?' – '+endDay:''} · ${time(window.from)}–${time(window.to)}`;
    meta.textContent=`${window.quality} · ${window.hours} hours · ${window.temperature.toFixed(0)}°C · ${window.wind.toFixed(0)} km/h wind`;
    detail.append(range,meta);const badge=document.createElement('span');badge.className='laundry-quality';badge.textContent=window.quality;item.append(detail,badge);list.append(item);
   }
   text(laundry,'laundry-source',`${forecastSource()} · ${view.covered} complete hours checked. Estimated from forecast rain, temperature, wind and daylight; humidity is not forecast in this feed, and drying time varies by fabric, shade and how items are hung.`);
  }
  function renderWind(){if(!wind)return;const v=coastalWind(current),arrow=wind.querySelector('[data-wind-arrow]');arrow.hidden=v.state!=='wind';arrow.style.display=v.state==='wind'?'':'none';
   if(v.state==='unavailable'){text(wind,'wind-summary','Live wind unavailable');text(wind,'wind-detail','A fresh station reading is needed to show the wind direction.');text(wind,'wind-source','Station data is missing or over 10 minutes old.');return;}
   text(wind,'wind-source',`Parknacross observation · ${time(v.time)} Irish time. Coastal orientation is approximate; this is not a swimming-safety assessment.`);
   const speed=`${v.speed.toFixed(1)} km/h${v.gust!==null&&v.gust>=0?` · gust ${v.gust.toFixed(1)} km/h`:''}`;
   if(v.state==='calm'){text(wind,'wind-summary','Calm at the station');text(wind,'wind-detail',`${speed} · no meaningful wind direction.`);return;}
   if(v.state==='light-variable'){text(wind,'wind-summary','Light / variable wind');text(wind,'wind-detail',`${speed} · below 5 km/h; direction is unreliable.`);return;}
   if(v.state==='direction-unavailable'){text(wind,'wind-summary','Wind direction unavailable');text(wind,'wind-detail',speed);return;}
   if(v.state==='variable'){text(wind,'wind-summary','Variable wind direction');text(wind,'wind-detail',`${speed} · recent bearings disagree; no reliable onshore/offshore direction.`);return;}
   arrow.setAttribute('transform',`rotate(${v.to} 90 90)`);
   text(wind,'wind-summary',v.averaged?`${v.exposure} wind · from ${v.fromName} (${Math.round(v.from)}°)`:`Wind from ${v.fromName} (${Math.round(v.from)}°) · latest reading`);
   text(wind,'wind-detail',`${speed}. Blowing towards ${v.toName} (${Math.round(v.to)}°). ${v.averaged?`5-minute average · ${v.sampleCount} readings.`:'Averaging as new readings arrive.'}`);
  }
  async function get(path){const r=await fetch(base+path,{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Feed unavailable');return r.json();}
  async function loadRain(){if((!rain&&!laundry)||rainLoading)return;rainLoading=true;const buttons=[rain?.querySelector('button'),laundry?.querySelector('button')].filter(Boolean);buttons.forEach(b=>b.disabled=true);try{forecast=await (window.ParknacrossForecastService?.get?.()||get('/outdoor-outlook'));}catch{forecast=null;}finally{rainLoading=false;buttons.forEach(b=>b.disabled=false);renderRain();renderLaundry();}}
  async function loadWind(){if((!wind&&!rain)||windLoading)return;windLoading=true;try{current=await get('/current');}catch{current=null;}finally{windLoading=false;renderWind();renderRain();}}
  rain?.querySelector('button').addEventListener('click',()=>{loadRain();loadWind();});
  laundry?.querySelector('button')?.addEventListener('click',loadRain);
  window.addEventListener('parknacross:current-observation',e=>{current=e.detail?.current||null;renderWind();renderRain();});
  window.addEventListener('parknacross:local-forecast',e=>{if(e.detail?.points){forecast=e.detail;renderRain();renderLaundry();}});
  loadRain();loadWind();
  (window.ParknacrossRefresh?.every||setInterval)(()=>{renderRain();renderWind();renderLaundry();},60000);
  (window.ParknacrossRefresh?.every||setInterval)(loadRain,15*60000);
  if((wind||rain)&&!document.querySelector('#heroTemp'))(window.ParknacrossRefresh?.every||setInterval)(loadWind,60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){renderRain();renderWind();renderLaundry();loadRain();loadWind();}});
 });
})();
