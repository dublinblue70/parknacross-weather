/* Local, time-bounded summaries of the existing Ardamine hourly forecast. */
(() => {
 'use strict';
 const HOUR=3600000,TZ='Europe/Dublin',$=id=>document.getElementById(id);
 const parts=ms=>Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms)).map(p=>[p.type,p.value]));
 const key=p=>`${p.year}-${p.month}-${p.day}`;
 const bounded=(raw,min,max)=>raw!==null&&raw!==undefined&&String(raw).trim()!==''&&Number.isFinite(Number(raw))&&Number(raw)>=min&&Number(raw)<=max?Number(raw):null;
 const number=n=>n.toLocaleString('en-IE',{maximumFractionDigits:1});
 const range=(values,unit)=>values.length?`${number(Math.min(...values))}${Math.min(...values)===Math.max(...values)?'':'–'+number(Math.max(...values))} ${unit}`:'Not available';
 const stamp=ms=>new Date(ms).toLocaleString('en-IE',{timeZone:TZ,day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 function narrative(rows,i,complete){
  const rains=rows.filter(r=>r.rain!==null),temps=rows.filter(r=>r.temp!==null),winds=rows.filter(r=>r.wind!==null),bits=[];
  const time=ms=>new Date(ms).toLocaleTimeString('en-IE',{timeZone:TZ,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  if(rains.length){
   const wet=rains.filter(r=>r.rain>0),total=rains.reduce((sum,r)=>sum+r.rain,0);
   const covered=rains.every((r,j)=>!j||r.ms===rains[j-1].ms+HOUR);
   const window=complete?'':covered?' ('+time(rains[0].ms)+'–'+time(rains.at(-1).ms+HOUR)+')':' (available hours)';
   if(!wet.length)bits.push('Dry'+window);
   else{
    const peak=wet.reduce((a,b)=>a.rain>=b.rain?a:b);
    const pattern=wet.length===rains.length?'Rain':wet.length<=rains.length/3?'Occasional rain':'Periods of rain';
    bits.push(pattern+window+' · Around '+number(total)+' mm'+(wet.length>1?' · Heaviest around '+time(peak.ms):' · Around '+time(peak.ms)));
   }
  }
  if(temps.length)bits.push(range(temps.map(r=>r.temp),'°C'));
  if(winds.length)bits.push('Wind '+range(winds.map(r=>r.wind),'km/h'));
  return bits.length?bits.join(' · ')+'.':'Local forecast temporarily unavailable.';
 }
 // Plain-language outlooks use only the same hourly values as the figures.
 function outlook(rows,i,complete){
  if(!rows.length)return '';
  const rains=rows.filter(r=>r.rain!==null),temps=rows.filter(r=>r.temp!==null),winds=rows.filter(r=>r.wind!==null),bits=[];
  const partial=!complete||temps.length!==rows.length||winds.length!==rows.length;
  const night=i===1||i===3;
  const mean=values=>values.reduce((sum,value)=>sum+value,0)/values.length;
  if(rains.length){
   const wet=rains.filter(r=>r.rain>0),total=wet.reduce((sum,r)=>sum+r.rain,0);
   if(!wet.length)bits.push('dry conditions');
   else{
    const peak=Math.max(...wet.map(r=>r.rain)),light=peak<=1;
    let rain=complete&&wet.length===rains.length?(light?'light rain throughout':'rain throughout')
      :complete&&wet.length<=rains.length/3?(total<=1?'mostly dry weather with a little rain':light?'occasional light rain':'occasional rain')
      :light?'light rain at times':'rain at times';
    // Mention timing only if all wet hours share the same local part of day.
    if(wet.length<rains.length){
     const phases=wet.map(r=>{const hour=Number(parts(r.ms).hour);return hour<6?'overnight':hour<12?'in the morning':hour<16?'in the afternoon':hour<18?'late in the afternoon':'in the evening';});
     if(phases.every(phase=>phase===phases[0]))rain+=' '+phases[0];
    }
    bits.push(rain);
   }
  }
  if(temps.length){
   const values=temps.map(r=>r.temp),typical=night?mean(values):Math.max(...values);
   bits.push(typical<=3?'cold temperatures':typical<=7?'chilly temperatures':typical<=12?'cool temperatures':typical<=18?'mild temperatures':typical<=24?'warm temperatures':'very warm temperatures');
  }
  if(winds.length){
   const values=winds.map(r=>r.wind),peak=Math.max(...values);
   let wind=peak<=5?'calm or light winds':peak<20?'light winds':peak<33?'breezy spells':peak<50?'strong winds at times':'very strong winds at times';
   if(!partial&&values.length>=6&&peak>=20){
    const first=mean(values.slice(0,3)),last=mean(values.slice(-3));
    if(first-last>=8)wind=peak>=33?'strong but easing winds':'easing winds';
    else if(last-first>=8)wind=peak>=33?'strengthening winds':'winds picking up';
   }
   bits.push(wind);
  }
  const phrase=bits.length>1?bits.slice(0,-1).join(', ')+' and '+bits.at(-1):bits[0];
  return (partial?'The available forecast suggests ':'Expect ')+phrase+'.'+(!rains.length?' Rainfall is uncertain.':'');
 }
 function describe(feed,now=Date.now()){
  const fetched=Date.parse(feed?.fetched_at||'');
  if(!Number.isFinite(fetched)||fetched>now+90000||now-fetched>90*60000||!Array.isArray(feed?.points))return null;
  const today=parts(now),todayKey=key(today),tomorrowKey=new Date(Date.UTC(Number(today.year),Number(today.month)-1,Number(today.day)+1,12)).toISOString().slice(0,10);
  const slots=new Map(),start=Math.ceil(now/HOUR)*HOUR;
  for(const raw of feed.points){
   const epoch=bounded(raw?.epoch,0,1e11),ms=epoch===null?NaN:epoch*1000;
   if(!Number.isFinite(ms)||ms%HOUR!==0||ms<start||ms>now+48*HOUR)continue;
   const temp=bounded(raw.temperature_c,-40,50),wind=bounded(raw.wind_kmh,0,200),rain=bounded(raw.rain_mm,0,100);
   if(temp!==null||wind!==null||rain!==null)slots.set(ms,{ms,temp,wind,rain});
  }
  if(!slots.size)return null;
  const groups=[[],[],[]],overnight=[];
  for(const row of [...slots.values()].sort((a,b)=>a.ms-b.ms)){
   const local=parts(row.ms),date=key(local),hour=Number(local.hour);
   if(date===todayKey&&hour<6)overnight.push(row);
   else if(date===todayKey&&hour<18)groups[0].push(row);
   else if((date===todayKey&&hour>=18)||(date===tomorrowKey&&hour<6))groups[1].push(row);
   else if(date===tomorrowKey&&hour>=6&&hour<18)groups[2].push(row);
  }
  const periods=groups.map((rows,i)=>{
   if(!rows.length)return {label:['Today · remaining hours','Tonight','Tomorrow · available hours'][i],coverage:'No hourly coverage',summary:'',outlook:'',hours:[],rainHours:0,rainTotalMm:null,complete:false,text:i===0&&Number(today.hour)>=18?'Daytime has ended. See tonight’s forecast.':'Hourly forecast temporarily unavailable for this period.'};
   const first=rows[0].ms,end=rows.at(-1).ms+HOUR,temps=rows.map(r=>r.temp).filter(v=>v!==null),winds=rows.map(r=>r.wind).filter(v=>v!==null),rains=rows.map(r=>r.rain).filter(v=>v!==null);
   const contiguous=rows.every((r,index)=>index===0||r.ms===rows[index-1].ms+HOUR);
   // Never call a partial night or day a complete precipitation total.
   const firstLocal=parts(first),endLocal=parts(end);
   const firstDayHour=parts(start);
   const fullWindow=i===0?((first===start||(key(firstDayHour)===todayKey&&Number(firstDayHour.hour)<6&&key(firstLocal)===todayKey&&Number(firstLocal.hour)===6))&&key(endLocal)===todayKey&&Number(endLocal.hour)===18)
     :i===1?(key(firstLocal)===todayKey&&Number(firstLocal.hour)===18&&key(endLocal)===tomorrowKey&&Number(endLocal.hour)===6)
     :(key(firstLocal)===tomorrowKey&&Number(firstLocal.hour)===6&&key(endLocal)===tomorrowKey&&Number(endLocal.hour)===18);
   const complete=contiguous&&rains.length===rows.length&&fullWindow;
   const total=rains.reduce((sum,r)=>sum+r,0),rain=rains.length?`${complete?'Rain forecast':'Rain in available hours'}: ${number(total)} mm${complete&&total===0?' · Dry':''}`:'Rain forecast: Not available';
   const label=['Today','Tonight','Tomorrow'][i];
   const partial=!complete||temps.length!==rows.length||winds.length!==rows.length;
   return {label,summary:narrative(rows,i,complete),outlook:outlook(rows,i,complete),coverage:`${stamp(first)} – ${stamp(end)} · Irish time${partial?' · partial coverage':''}`,text:`Temperature: ${range(temps,'°C')}\nWind (sustained): ${range(winds,'km/h')}\n${rain}`,hours:rows.map(r=>r.ms),rainHours:rains.length,rainTotalMm:complete?total:null,complete};
  });
  let restOfNight=null;
  if(overnight.length){const first=overnight[0].ms,end=overnight.at(-1).ms+HOUR,complete=first===start&&key(parts(end))===todayKey&&Number(parts(end).hour)===6&&overnight.every((r,i)=>r.rain!==null&&(!i||r.ms===overnight[i-1].ms+HOUR));restOfNight={label:'Rest of tonight',summary:narrative(overnight,3,complete),outlook:outlook(overnight,3,complete),coverage:`${stamp(first)} – ${stamp(end)} · Irish time`};}
  return {periods,fetched,restOfNight};
 }
 function compare(primary,secondary,now=Date.now()){
  const shown=describe(primary,now),other=describe(secondary,now);
  if(!shown||!other||primary?.fallback===true||secondary?.source!=='Open-Meteo'||secondary?.fallback!==true)return null;
  const alternative=new Map();
  for(const row of secondary.points){
   const seconds=bounded(row?.epoch,0,1e11),rain=bounded(row?.rain_mm,0,100);
   if(seconds!==null&&seconds*1000%HOUR===0&&rain!==null)alternative.set(seconds*1000,rain);
  }
  return shown.periods.map(period=>{
   if(!period.complete||!period.hours?.length||period.rainTotalMm===null)return null;
   const values=period.hours.map(hour=>alternative.get(hour));
   if(values.some(v=>v===undefined))return null;
   const primaryMm=period.rainTotalMm,otherMm=values.reduce((a,b)=>a+b,0);
   const diff=Math.abs(primaryMm-otherMm),high=Math.max(primaryMm,otherMm),low=Math.min(primaryMm,otherMm);
   const disagree=(diff>=5&&diff>=high*.20)||(low<.5&&high>=3&&diff>=2);
   return {primaryMm,otherMm,disagree,hours:values.length};
  });
 }
 function renderComparison(primary,secondary,now=Date.now()){
  const first=describe(primary,now);
  const backup=secondary?.fallback===true&&secondary?.source==='Open-Meteo'?describe(secondary,now):null;
  const results=secondary?compare(primary,secondary,now):null;
  if(!first)return;
  ['Today','Tonight','Tomorrow'].forEach((name,i)=>{
   const node=$('forecast'+name+'Comparison'),summary=$('forecast'+name+'Summary');
   if(!node)return;
   const period=first.periods[i],match=results?.[i],alternative=backup?.periods[i];
   // Prefer the official forecast; use a clearly attributed backup for a more complete period only.
   const useBackup=primary?.fallback!==true&&alternative?.rainHours>0&&!period.complete&&(alternative.complete||alternative.rainHours>(period.rainHours||0));
   if(summary)summary.textContent=useBackup?alternative.summary:period.summary;
   const description=$('forecast'+name+'Outlook');
   if(description)description.textContent=useBackup?alternative.outlook:period.outlook;
   if($('forecast'+name+'Coverage'))$('forecast'+name+'Coverage').textContent=(useBackup?alternative.coverage+' · Open-Meteo backup':period.coverage);
   if($('forecast'+name))$('forecast'+name).textContent=useBackup?alternative.text:period.text;
   node.hidden=true;node.textContent='';node.dataset.level='neutral';
   if(useBackup){node.hidden=false;node.textContent='Open-Meteo backup forecast for this period.';return;}
   if(match){
    node.hidden=false;
    node.textContent=`Rain model cross-check: Met Éireann ${number(match.primaryMm)} mm · Open-Meteo ${number(match.otherMm)} mm (same hours).`;
   }
  });
 }
 function unavailable(){
  if($("forecastRestOfNight"))$("forecastRestOfNight").hidden=true;
  for(const name of ['Today','Tonight','Tomorrow']){
   if($('forecast'+name+'Comparison'))$('forecast'+name+'Comparison').hidden=true;
   if($('forecast'+name))$('forecast'+name).textContent='Local hourly forecast temporarily unavailable.';
   if($('forecast'+name+'Summary'))$('forecast'+name+'Summary').textContent='';
   if($('forecast'+name+'Outlook'))$('forecast'+name+'Outlook').textContent='';
   if($('forecast'+name+'Coverage'))$('forecast'+name+'Coverage').textContent='No verified hourly coverage';
  }
  if($('forecastFreshness'))$('forecastFreshness').textContent='Hourly forecast unavailable from both providers. Try refreshing shortly.';
  if($('forecastProvider'))$('forecastProvider').textContent='Ardamine hourly forecast · temporarily unavailable';
 }
 function render(feed,now=Date.now()){
  const result=describe(feed,now);if(!result){unavailable();return;}
  const backup = feed?.fallback === true && feed?.source === 'Open-Meteo';
  const provider = $('forecastProvider');
  if (provider) provider.textContent = backup
    ? 'Open-Meteo hourly forecast (backup) for Ardamine · 52.6247°N, 6.25°W'
    : 'Met Éireann hourly point forecast for Ardamine · 52.6247°N, 6.25°W';
  const note = document.querySelector('.forecast-local-note');
  if (note) note.textContent = backup
    ? 'Open-Meteo backup forecast. Only available hours are shown.'
    : 'Met Éireann is the main forecast. Open-Meteo fills periods with better hourly coverage, where available.';
  window.dispatchEvent(new CustomEvent("parknacross:local-forecast",{detail:feed}));
  ['Today','Tonight','Tomorrow'].forEach((name,i)=>{
   $('forecast'+name+'Label').textContent=result.periods[i].label;
   $('forecast'+name+'Coverage').textContent=result.periods[i].coverage;
   $('forecast'+name).textContent=result.periods[i].text;
   $('forecast'+name+'Summary').textContent=result.periods[i].summary;
   if($('forecast'+name+'Outlook'))$('forecast'+name+'Outlook').textContent=result.periods[i].outlook;
  });
  renderComparison(feed,null,now);
  let rest=$('forecastRestOfNight');
  // Only mount an extra forecast article when overnight hours really exist.
  // A permanently hidden first article confuses both visitors' accessibility
  // tree and generic first-card selection in mobile regression tests.
  if(result.restOfNight){
   if(!rest){rest=document.createElement('article');rest.id='forecastRestOfNight';rest.className='forecast-card';$('forecastTodayLabel')?.closest('article,.forecast-card')?.before(rest);}
   rest.replaceChildren();rest.hidden=false;
   for(const [tag,value,style] of [['h3',result.restOfNight.label],['small',result.restOfNight.coverage,'forecast-coverage'],['p',result.restOfNight.outlook,'forecast-outlook'],['p',result.restOfNight.summary,'forecast-description']]){const node=document.createElement(tag);if(style)node.className=style;node.textContent=value;rest.append(node);}
  }else if(rest){rest.hidden=true;rest.replaceChildren();}
  $('forecastFreshness').textContent=`${backup?'Backup':'Local'} hourly forecast retrieved ${stamp(result.fetched)} Irish time`;
 }
 window.ParknacrossLocalForecast={describe,compare,render,renderComparison,unavailable};
})();
