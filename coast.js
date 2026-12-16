(() => {
 const cfg=window.PARKNACROSS_CONFIG||{},API=cfg.apiBase,$=id=>document.getElementById(id),set=(id,v)=>{const e=$(id);if(e)e.textContent=v};
 const API_TIMEOUT_MS=20000;
 const usable=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v));
 const n=(v,d=1)=>usable(v)?Number(v).toFixed(d):"--";
 const comp=d=>{if(!usable(d))return"--";const a=["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"];return a[Math.round((((Number(d)%360)+360)%360)/22.5)%16]};
 const timeOpts={timeZone:"Europe/Dublin",hour:"2-digit",minute:"2-digit"};
 const dateOpts={timeZone:"Europe/Dublin",weekday:"short",day:"numeric",month:"short"};
 let localObservationEpoch=null;
 const sourceEpoch=raw=>{if(typeof raw==="number"||(typeof raw==="string"&&/^\d{10,13}$/.test(raw))){const value=Number(raw);return value<1e12?value*1000:value;}const parsed=Date.parse(typeof raw==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(raw)?raw+"Z":raw||"");return Number.isFinite(parsed)?parsed:null;};
 const ageLabel=ms=>{const minutes=Math.max(0,Math.floor((Date.now()-ms)/60000));return minutes<2?"just now":minutes<60?`${minutes} min ago`:minutes<1440?`${Math.floor(minutes/60)} hr ago`:`${Math.floor(minutes/1440)} days ago`;};
 const formatSourceStamp=raw=>{const ms=sourceEpoch(raw);return ms===null?"time unavailable":`${new Date(ms).toLocaleString("en-IE",{timeZone:"Europe/Dublin",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})} Irish time · ${ageLabel(ms)}`;};
 function updateLocalFreshness(){const node=$("coastLocalFreshness");if(!node)return;node.textContent=localObservationEpoch===null?"Parknacross local readings · observation time unavailable":`Parknacross local readings · observed ${formatSourceStamp(localObservationEpoch)}`;}
 const duration=ms=>{if(!Number.isFinite(ms)||ms<0)return"";const mins=Math.max(0,Math.round(ms/60000));const h=Math.floor(mins/60),m=mins%60;if(h&&m)return`${h}h ${m}m`;if(h)return`${h}h`;return`${m}m`};
 const seaDataTime=item=>{const raw=item?.observation_time||item?.timestamp||item?.model_time||null;return raw?sourceEpoch(raw):null};
 const freshSeaReference=(item,hours=12)=>{const time=seaDataTime(item);return time!==null&&Date.now()-time>=-90000&&Date.now()-time<=hours*3600000};
 function localSeaEstimate(local){
   const model=usable(local?.sea_surface_temperature_c)?Number(local.sea_surface_temperature_c):null;
   if(model===null||model<2||model>25||!seaDataTime(local)||!freshSeaReference(local,24))return null;
   // The near-coast sea-temperature model is relevant to Poulshone, but it
   // is an estimate and must never be presented as a beach measurement.
   return {display:`${n(model)} °C`,summary:`estimated ${n(model)}°C`,
     confidence:"Coastal model estimate · not measured at the beach"};
 }
 const swimState={wind:null,gust:null,direction:null,exposure:null,air:null,rain:null,observedAt:null,seaText:null,tide:null,warning:null};
 function renderSwimSummary(){
   const parts=[];
   if(usable(swimState.air))parts.push(`Air ${n(swimState.air)}°C`);
   if(swimState.seaText)parts.push(`water temperature ${swimState.seaText}`);
   if(usable(swimState.wind)){const calm=Number(swimState.wind)<1,light=Number(swimState.wind)<5,direction=!light&&usable(swimState.direction)?` ${comp(swimState.direction)}`:"";const exposure=swimState.exposure?` · ${swimState.exposure.toLowerCase()}`:"";parts.push(calm?`calm wind ${n(swimState.wind)} km/h · direction unavailable`:light?`light / variable wind ${n(swimState.wind)} km/h · direction unreliable`:`wind ${n(swimState.wind)} km/h${direction}${exposure}`);}
   if(usable(swimState.rain)&&Number(swimState.rain)>0)parts.push(`rain rate ${n(swimState.rain)} mm/h`);else if(usable(swimState.rain))parts.push("no rain detected at the station");
   // The Marine Institute model is retained for comparison only; do not promote its tide times in the swim summary.
   if(swimState.warning)parts.push(swimState.warning);
   set("swimSummary",parts.length?`${parts.map(part=>part.charAt(0).toUpperCase()+part.slice(1)).join(". ")}. Check the official forecast and assess conditions at the water yourself.`:"Conditions are temporarily unavailable. Check official forecasts before travelling.");
   if(swimState.observedAt){const ms=sourceEpoch(swimState.observedAt);if(ms!==null)set("swimUpdated",`Parknacross station reading · observed ${formatSourceStamp(ms)}.`);}
 }
 async function get(p){const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),API_TIMEOUT_MS);try{const r=await fetch(`${API}${p}`,{cache:"no-store",signal:controller.signal});if(!r.ok)throw new Error(`HTTP ${r.status}`);return await r.json()}finally{clearTimeout(timer)}}
 async function loadCurrent(){try{const c=await get("/current"),at=c.received_at||c.timestamp||(usable(c.epoch)?Number(c.epoch)*1000:null);localObservationEpoch=sourceEpoch(at);updateLocalFreshness();if(!window.ParknacrossFreshness?.isFresh(at,1/6))throw Error("Stale observation");const calm=usable(c.wind_speed_kmh)&&Number(c.wind_speed_kmh)<1,light=usable(c.wind_speed_kmh)&&Number(c.wind_speed_kmh)>=1&&Number(c.wind_speed_kmh)<5,view=window.ParknacrossLocalPlanning?.coastalWind?.(c),uncertain=view?.state==="variable",averaged=view?.state==="wind"&&view.averaged,settling=view?.state==="wind"&&!view.averaged,reportedDir=averaged?view.from:c.wind_direction_deg;set("coastWind",usable(c.wind_speed_kmh)?`${n(c.wind_speed_kmh)} km/h`:"--");set("coastGust",usable(c.wind_gust_kmh)?`${n(c.wind_gust_kmh)} km/h`:"--");set("coastDir",calm?"Calm · direction unavailable":light?"Light / variable · direction unreliable":uncertain?"Variable · recent directions disagree":usable(reportedDir)?`${comp(reportedDir)} · ${Math.round(Number(reportedDir))}° · ${averaged?"5-minute average":"latest reading"}`:"--");set("coastAirTemp",usable(c.temperature_c)?`${n(c.temperature_c)} °C`:"--");set("coastAirDetail",usable(c.humidity)?`Humidity ${Math.round(Number(c.humidity))}% · Parknacross`:"Parknacross observation");set("coastRain",usable(c.rain_rate_mm_h)?`${n(c.rain_rate_mm_h)} mm/h`:"--");set("coastRainDetail",usable(c.rain_daily_mm)?`${n(c.rain_daily_mm)} mm recorded today`:"Current station rain rate");Object.assign(swimState,{wind:c.wind_speed_kmh,gust:c.wind_gust_kmh,direction:calm||light||uncertain?null:reportedDir,air:c.temperature_c,rain:c.rain_rate_mm_h,observedAt:c.received_at||c.timestamp||(usable(c.epoch)?Number(c.epoch)*1000:null)});localObservationEpoch=sourceEpoch(swimState.observedAt);updateLocalFreshness();if(calm){swimState.exposure=null;set("coastExposure","Calm");set("coastExposureDetail","No meaningful wind direction at this speed");}else if(light){swimState.exposure=null;set("coastExposure","Light / variable");set("coastExposureDetail","Below 5 km/h · no reliable coastal wind direction");}else if(uncertain){swimState.exposure=null;set("coastExposure","Variable");set("coastExposureDetail","Recent wind directions disagree · no reliable onshore/offshore reading");}else if(usable(reportedDir)){const d=((Number(reportedDir)%360)+360)%360;let label,detail;if(d>=45&&d<165){label="Onshore";detail="Wind arriving from the Irish Sea";}else if(d>=225&&d<345){label="Offshore";detail="Wind arriving from inland";}else if(d>=165&&d<225){label="Alongshore · S";detail="Southerly component along the coast";}else{label="Alongshore · N";detail="Northerly component along the coast";}swimState.exposure=settling?null:label;set("coastExposure",settling?"Direction settling":label);set("coastExposureDetail",settling?`Latest ${comp(d)} ${Math.round(d)}° · waiting for more observations`:`${detail} · ${comp(d)} ${Math.round(d)}° · ${averaged?"5-minute average":"latest reading"}`);}else{swimState.exposure=null;set("coastExposure","Unavailable");set("coastExposureDetail","Wind direction unavailable");}renderSwimSummary();}catch{set("coastWind","Unavailable");set("coastGust","Unavailable");set("coastDir","Unavailable");set("coastAirTemp","Unavailable");set("coastAirDetail","No verified station reading from the last ten minutes");set("coastRain","Unavailable");set("coastRainDetail","No verified station reading from the last ten minutes");set("coastExposure","Unavailable");swimState.wind=swimState.gust=swimState.direction=swimState.air=swimState.rain=swimState.observedAt=null;updateLocalFreshness();set("coastExposureDetail","A station observation from the last ten minutes is required.");set("swimUpdated",localObservationEpoch?`Last known station reading · ${formatSourceStamp(localObservationEpoch)}. Not current.`:"Station observation time unavailable.");renderSwimSummary();}}
 async function loadSeaTemperature(){
   try{
     const s=await get("/marine/sea-temperature");
     const local=s.local_model||(s.source_type==="model"?s:null);
     const estimate=localSeaEstimate(local);
     if(estimate){
       set("localSeaTemp",estimate.display);
       const raw=local?.model_time||local?.timestamp||null;
       set("localSeaTempTime",`${estimate.confidence}${raw?" · "+formatSourceStamp(raw):""}`);
       swimState.seaText=estimate.summary;
     }else{
       set("localSeaTemp","Unavailable");
       set("localSeaTempTime","Fresh local coastal model estimate unavailable");
       swimState.seaText=null;
     }
     window.ParknacrossFreshness?.render("localSeaFreshness",s,local?.model_time||local?.timestamp,24,"Coastal model update");
     renderSwimSummary();
   }catch(error){
     console.error("Sea temperature:",error);
     set("localSeaTemp","Unavailable");
     set("localSeaTempTime","Coastal estimate temporarily unavailable");
     set("localSeaFreshness","Feed unavailable");
     swimState.seaText=null;
     renderSwimSummary();
   }
 }
 async function loadMarine(){
   try{
     const m=await get("/met/marine");
     const available=m.local_warning_status_available===true;
     const localWarning=available&&Boolean(m.local_warning_relevant||m.local_gale_warning||m.local_small_craft_warning);
     let warningTitle="No local marine warning reported";
     if(!available)warningTitle="Marine warning status unavailable";
     else if(localWarning){
       if(m.local_gale_warning&&m.local_small_craft_warning)warningTitle="Gale and Small Craft warnings";
       else if(m.local_gale_warning)warningTitle="Gale warning";
       else if(m.local_small_craft_warning)warningTitle="Small Craft warning";
       else warningTitle="Marine warning in force";
     }
     if(localWarning&&m.local_warning_onset){
       const onset=Date.parse(m.local_warning_onset),expires=Date.parse(m.local_warning_expires);
       if(Number.isFinite(onset)&&onset>Date.now())warningTitle+=" · upcoming";
       else if(Number.isFinite(expires)&&expires<=Date.now())warningTitle="Warning validity has ended";
     }
     set("coastWarn",warningTitle);
     set("coastIssued",`${m.local_warning_sector||"Wicklow Head to Carnsore Point"} · Met Éireann${m.local_warning_issued_text?" · Issued: "+m.local_warning_issued_text:""}${m.local_warning_valid_text?" · Valid: "+m.local_warning_valid_text:""}`);
     swimState.warning=!available?"official local marine warning status unavailable":localWarning?`${warningTitle} relevant to the North Wexford coast`:"no local marine warning reported";
     renderSwimSummary();
   }catch{
     set("coastWarn","Marine warning status unavailable");
     set("coastIssued","Met Éireann · local warning feed temporarily unavailable");
     swimState.warning="official local marine warning status unavailable";
     renderSwimSummary();
   }
 }
 function renderTideFreshness(t){
   const node=$("tideFreshness");if(!node)return;
   const raw=t.issued||t.updated_at||t.freshness?.retrieved_at;
   const ms=sourceEpoch(raw),now=Date.now();
   const stale=ms===null||ms>now+90000||now-ms>86400000;
   const date=ms===null?null:new Date(ms);
   const sameDay=date&&date.toLocaleDateString("en-IE",{timeZone:"Europe/Dublin"})===new Date(now).toLocaleDateString("en-IE",{timeZone:"Europe/Dublin"});
   const stamp=date?(sameDay?"":date.toLocaleDateString("en-IE",{timeZone:"Europe/Dublin",day:"numeric",month:"short"})+", ")+date.toLocaleTimeString("en-IE",timeOpts):"";
   node.dataset.state=stale?"old":"normal";
   node.textContent=ms===null?"Prediction update time unavailable":`Updated ${stamp}${stale?" · check freshness":""}`;
 }
 // Courtown North Beach model: compute extrema from the actual sampled series.
 async function courtownTides(){
   const now=Date.now(),iso=ms=>new Date(ms).toISOString().replace(/\.\d{3}Z$/,"Z");
   const station="IESEBWC010_0000_0400_MODELLED";
   const url="https://erddap.marine.ie/erddap/tabledap/imiTidePredictionEpa.json?time,stationID,sea_surface_height&stationID="+encodeURIComponent('"'+station+'"')+"&time%3E="+iso(now-24*3600000)+"&time%3C="+iso(now+72*3600000);
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),API_TIMEOUT_MS);
   try{
     const response=await fetch(url,{cache:"no-store",signal:controller.signal});
     if(!response.ok)throw new Error("Courtown HTTP "+response.status);
     const {table}=await response.json(),cols=table?.columnNames||[],ti=cols.indexOf("time"),si=cols.indexOf("stationID"),hi=cols.indexOf("sea_surface_height");
     if(Math.min(ti,si,hi)<0||!Array.isArray(table?.rows))throw new Error("Invalid Courtown response");
     const points=table.rows.filter(r=>r[si]===station&&usable(r[hi])).map(r=>({ms:Date.parse(r[ti]),h:Number(r[hi])})).filter(p=>Number.isFinite(p.ms)).sort((a,b)=>a.ms-b.ms);
     const unique=points.filter((p,i)=>!i||p.ms!==points[i-1].ms);
     if(unique.length<3||unique[0].ms>now-12*3600000||unique[unique.length-1].ms<now+48*3600000)throw new Error("Incomplete Courtown coverage");
     const gaps=unique.slice(1).map((p,i)=>p.ms-unique[i].ms).sort((a,b)=>a-b),cadence=gaps[Math.floor(gaps.length/2)];
     if(!cadence||cadence>3600000||gaps[gaps.length-1]>cadence*1.5)throw new Error("Courtown sampling gap");
     const events=[];
     for(let i=1;i<unique.length-1;){
       let j=i;while(j+1<unique.length&&unique[j+1].h===unique[i].h)j++;
       if(j<unique.length-1){
         const before=unique[i-1].h,h=unique[i].h,after=unique[j+1].h;
         const type=h>before&&h>after?"high":h<before&&h<after?"low":null;
         if(type)events.push({time:new Date(unique[Math.floor((i+j)/2)].ms).toISOString(),type,height_m:h});
       }
       i=j+1;
     }
     if(!events.some(e=>Date.parse(e.time)<=now)||!events.some(e=>Date.parse(e.time)>now))throw new Error("Courtown tide extrema unavailable");
     return {events,updated_at:new Date().toISOString()};
   }finally{clearTimeout(timer)}
 }
 async function loadTides(){try{const t=await courtownTides(),a=(t.events||[]).filter(x=>x&&x.time&&Number.isFinite(new Date(x.time).getTime())).sort((x,y)=>new Date(x.time)-new Date(y.time));if(!a.length){set("tideFreshness","Tide predictions unavailable");$("tideFreshness").dataset.state="old";set("nextTide","Unavailable");set("nextTideTime","No Courtown tide predictions returned");$("tideList").textContent="Courtown tide predictions are temporarily unavailable.";swimState.tide="Courtown tide prediction unavailable";renderSwimSummary();return;}renderTideFreshness(t);const now=new Date(),previous=[...a].reverse().find(x=>new Date(x.time)<=now)||null,next=a.find(x=>new Date(x.time)>now)||null;let state="--";if(previous)state=previous.type==="low"?"Rising ↑":"Falling ↓";else if(next)state=next.type==="high"?"Rising ↑":"Falling ↓";set("nextTide",state);if(next){const label=next.type==="high"?"High":"Low",until=duration(new Date(next.time)-now),height=usable(next.height_m)?` · ${n(next.height_m,2)} m`:"";const time=new Date(next.time).toLocaleTimeString("en-IE",timeOpts);set("nextTideTime",`${label} ${time} · in ${until}${height}`);swimState.tide=`Courtown tide ${state.replace(/[↑↓]/g,"").trim().toLowerCase()} toward ${label.toLowerCase()} water at ${time}`;}else{set("nextTideTime","Courtown prediction · next event unavailable");swimState.tide="next tide prediction unavailable";}$("tideList").innerHTML=a.filter(x=>new Date(x.time)>now-6*3600000).slice(0,8).map(x=>`<article class="tide-item"><span>${new Date(x.time).toLocaleDateString("en-IE",dateOpts)}</span><strong>${x.type==="high"?"High tide":"Low tide"}</strong><time>${new Date(x.time).toLocaleTimeString("en-IE",timeOpts)}</time><b>${usable(x.height_m)?`${n(x.height_m,2)} m`:"--"}</b></article>`).join("")||"No recent or upcoming Courtown tide predictions returned.";renderSwimSummary();}catch{set("tideFreshness","Tide prediction feed unavailable.");$("tideFreshness").dataset.state="old";set("nextTide","Unavailable");set("nextTideTime","Courtown prediction temporarily unavailable");$("tideList").textContent="Courtown tide predictions are temporarily unavailable.";swimState.tide="tide prediction unavailable";renderSwimSummary();}}
 document.addEventListener("DOMContentLoaded",()=>{set("year",new Date().getFullYear());loadCurrent();loadMarine();loadTides();loadSeaTemperature();(window.ParknacrossRefresh?.every || setInterval)(loadCurrent,60*1000);(window.ParknacrossRefresh?.every || setInterval)(loadMarine,15*60*1000);(window.ParknacrossRefresh?.every || setInterval)(loadTides,30*60*1000);(window.ParknacrossRefresh?.every || setInterval)(loadSeaTemperature,30*60*1000);(window.ParknacrossRefresh?.every || setInterval)(updateLocalFreshness,60*1000);});
})();

