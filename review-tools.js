/* Shared tools for weather pages, chart tables and notification feedback. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id),page=location.pathname.split('/').pop()||'index.html';
 const api=()=>window.PARKNACROSS_CONFIG?.apiBase||window.PARKNACROSS_API_BASE||'https://parknacross-weather.dave-s-carter.workers.dev';
 const fresh=(raw,hours=1/6)=>{const ms=typeof raw==='number'?raw<1e12?raw*1000:raw:Date.parse(raw||'');return Number.isFinite(ms)&&Date.now()-ms>=-90000&&Date.now()-ms<=hours*3600000;};
 const stamp=raw=>new Date(raw).toLocaleString('en-IE',{timeZone:'Europe/Dublin',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
 function panel(title,id){const p=node('section',undefined,'review-panel');p.id=id;p.setAttribute('aria-labelledby',id+'Title');const h=node('h2',title);h.id=id+'Title';p.append(h);return p;}
 const get=async path=>{const r=await fetch(api()+path,{cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('HTTP '+r.status);return r.json();};
 function rainDefinitions(){if(!['history.html','rain.html','monthly.html','annual.html','records.html'].includes(page))return;const d=node('details',undefined,'review-panel'),s=node('summary','Rainfall definitions');d.append(s,node('p','Rain recorded: more than 0 mm. Wet day: at least 0.2 mm. Rain-free day: 0 mm. A spell below 0.2 mm/day may include traces of rain. All daily figures use Irish calendar dates; today is still in progress.'));document.querySelector('main').append(d);}
 async function localWidget(){if(!['ardamine-weather.html','courtown-weather.html','north-wexford-weather.html','north-wexford-coastal-weather.html'].includes(page))return;const p=panel('Latest at Parknacross','localLiveReadings'),status=node('p','Checking the station…'),grid=node('div',undefined,'review-grid');p.append(status,grid);document.querySelector('main>.page-hero,main>.hero')?.after(p);if(!p.isConnected)document.querySelector('main').prepend(p);
  const context=page==='courtown-weather.html'?'These are measurements in Parknacross, Ardamine, rather than a station in Courtown. Shelter and exposure can produce different conditions over short distances.':page==='ardamine-weather.html'?'Measured locally in Parknacross, Ardamine. Soil readings describe the sensor’s planting pot, rather than soil across the area.':'A local station gives one view of North Wexford; showers, wind and coastal exposure vary across the region.';p.append(node('p',context,'review-note'));
  const links=node('div',undefined,'review-controls');for(const [name,href] of [['Live dashboard','index.html'],['Rain radar','radar.html'],['Coastal conditions','coast.html']]){const a=node('a',name,'button');a.href=href;links.append(a);}p.append(links);const retry=node('button','Refresh readings');retry.type='button';links.append(retry);
  async function load(){retry.disabled=true;grid.replaceChildren();try{const c=await get('/current'),at=c.received_at||(Number(c.epoch)*1000);if(!fresh(at))throw Error('No fresh reading');status.textContent='Observed '+stamp(at)+' Irish time';for(const [label,key,unit] of [['Temperature','temperature_c','°C'],['Wind','wind_speed_kmh','km/h'],['Rain today','rain_daily_mm','mm'],['Pressure','pressure_hpa','hPa']]){const cell=node('div'),v=c[key];cell.append(node('span',label),node('strong',v===null||v===undefined||v===''?'Unavailable':Number(v).toFixed(1)+' '+unit));grid.append(cell);}}catch{status.textContent='No verified recent station reading. Open the dashboard for dated saved observations.';}finally{retry.disabled=false;}}retry.addEventListener('click',load);load();
 }
 function offlineAge(){if(page!=='offline.html')return;const p=panel('Last saved observation','offlineObservation');try{const saved=JSON.parse(localStorage.getItem('parknacross.dashboard.current.v1')||'null'),v=saved?.value,at=v?.received_at||(v?.epoch?Number(v.epoch)*1000:null);p.append(node('p',at?'Observed '+stamp(at)+' Irish time · '+Math.max(0,Math.floor((Date.now()-new Date(at).getTime())/60000))+' minutes old. These are saved readings, not live weather.':'No observation is saved on this browser.'),node('p',saved?.saved_at?'Last local save: '+stamp(saved.saved_at)+' Irish time.':'Last sync time is unavailable.','review-note'));}catch{p.append(node('p','Saved observation could not be read.'));}document.querySelector('main').append(p);}
 function chartLayout(){
  // A canvas backing store uses physical pixels; chart coordinates use CSS pixels.
  // Restore the DPR transform at the start of each draw, including after app resume.
  const hostFor=chart=>chart.canvas?.parentElement?.matches('.chart-wrap,.wind-rose-wrap')?chart.canvas.parentElement:null;
  const restore=chart=>{
   const ratio=chart.currentDevicePixelRatio,ctx=chart.ctx;
   if(!ctx||!Number.isFinite(ratio)||ratio<=0)return;
   const m=ctx.getTransform?.();
   if(!m||m.a!==ratio||m.d!==ratio||m.b!==0||m.c!==0||m.e!==0||m.f!==0)ctx.setTransform(ratio,0,0,ratio,0,0);
  };
  const mark=chart=>{if(hostFor(chart)&&chart.options.responsive!==false)chart.canvas.dataset.pwChartFit='true';};
  Chart.register({id:'parknacrossResponsiveCanvas',beforeDraw(chart){mark(chart);restore(chart);}});
  let frame=0;
  const fit=()=>{
   frame=0;
   for(const canvas of document.querySelectorAll('canvas')){
    const chart=Chart.getChart(canvas);if(!chart)continue;
    const host=hostFor(chart);mark(chart);
    if(host&&chart.options.responsive!==false&&host.getClientRects().length&&!canvas.hidden){
     const style=getComputedStyle(host);
     const width=Math.floor(host.clientWidth-parseFloat(style.paddingLeft||0)-parseFloat(style.paddingRight||0));
     const height=Math.floor(host.clientHeight-parseFloat(style.paddingTop||0)-parseFloat(style.paddingBottom||0));
     if(width>0&&height>0&&(Math.abs(chart.width-width)>1||(!chart.options.maintainAspectRatio&&Math.abs(chart.height-height)>1)))chart.resize(width,height);
    }
    if(canvas.getClientRects().length&&!canvas.hidden){restore(chart);chart.draw();}
   }
  };
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(fit);};
  window.addEventListener('resize',schedule,{passive:true});
  window.addEventListener('pageshow',schedule);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule();});
  schedule();
 }
 function chartTables(){if(!window.Chart)return;chartLayout();
  // The canvas is stable when Chart.js instances are destroyed and recreated.
  // Key table controls by canvas, not chart instance, to avoid duplicate links.
  const mounted=new WeakMap();let scheduled=false;
  const render=chart=>{
   const canvas=chart.canvas;if(!canvas?.isConnected)return;
   const host=canvas.closest('.wind-rose-wrap,.chart-wrap,.chart-container')||canvas.parentElement;
   if(!host)return;
   // A dedicated accessible table can replace the generic chart table.
   if(canvas.hasAttribute('data-dedicated-chart-table'))return;
   let d=mounted.get(canvas);
   if(!d?.isConnected){
    const sibling=host.nextElementSibling;
    d=sibling?.classList.contains('review-table-tools')?sibling:null;
    if(!d){d=node('details',undefined,'review-table-tools');d.append(node('summary','View chart values as a table'));host.after(d);}
    mounted.set(canvas,d);
    if(d.dataset.reviewTableBound!=='true'){
     d.dataset.reviewTableBound='true';
     d.addEventListener('toggle',()=>{
      // Always read the active chart; the previous instance may be destroyed.
      const current=Chart.getChart(canvas)||(canvas.id?Chart.getChart(canvas.id):null);
      if(d.open&&current)fill(current,d);
     });
    }
   }
   if(d.open)fill(chart,d);
  };
  function fill(chart,d){d.querySelector('.review-table-wrap')?.remove();const wrap=node('div',undefined,'review-table-wrap'),table=node('table',undefined,'review-table'),caption=node('caption','Values in the chart. Missing readings are shown as —. Units follow the chart labels.'),head=node('thead'),hr=node('tr'),body=node('tbody'),sets=chart.data.datasets||[];hr.append(node('th','Date / interval'));for(const s of sets)hr.append(node('th',s.label||'Value'));head.append(hr);table.append(caption,head,body);
   const length=Math.max(0,...sets.map(s=>s.data?.length||0));for(let i=0;i<length;i++){const first=sets[0]?.data?.[i],x=typeof first==='object'?first?.x:null,label=x!==null&&x!==undefined?(Number(x)>1e10?stamp(Number(x)):String(x)):String(chart.data.labels?.[i]??i+1),tr=node('tr');tr.append(node('td',label));for(const s of sets){const raw=s.data?.[i],v=raw&&typeof raw==='object'?raw.y:raw;tr.append(node('td',v===null||v===undefined?'—':typeof v==='number'?v.toLocaleString('en-IE',{maximumFractionDigits:3}):String(v)));}body.append(tr);}wrap.append(table);d.append(wrap);
  }
  Chart.register({id:'parknacrossAccessibleTables',afterUpdate(chart){if(!scheduled){scheduled=true;requestAnimationFrame(()=>{scheduled=false;for(const canvas of document.querySelectorAll('canvas')){const c=Chart.getChart(canvas);if(c)render(c);}});}}});for(const canvas of document.querySelectorAll('canvas')){const c=Chart.getChart(canvas);if(c)render(c);}
  document.addEventListener('click',event=>{if(event.target.closest('canvas'))return;for(const canvas of document.querySelectorAll('canvas')){const chart=Chart.getChart(canvas);if(chart?.tooltip){chart.tooltip.setActiveElements([],{x:0,y:0});chart.draw();}}});
 }
 function init(){rainDefinitions();localWidget();offlineAge();chartTables();}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
 window.ParknacrossReviewTools={fresh};
})();
