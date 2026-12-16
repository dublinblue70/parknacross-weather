(() => {
 'use strict';
 document.body.classList.add('compact-dashboard');
 const groups=[['.weather-window-section','Ardamine Weather Window'],['.wear-today-section','What to wear'],['.metrics-section','Detailed station readings'],['#soilPanel','Garden soil'],['#forecast','Ardamine forecast'],['.signature-section','Local context'],['#graphs','Weather trend charts'],['#records','Station records']];
 const mobile=window.matchMedia('(max-width:640px)');
 for(const [selector,label] of groups){
   const section=document.querySelector(selector);if(!section)continue;
   // Clothing advice stays immediately visible on every screen size.
   // Never wrap it in an additional mobile-only disclosure.
   if(selector==='.wear-today-section')continue;
   // The surrounding Dashboard disclosure already provides the mobile toggle.
   // Do not add a second nested 'What to wear' / charts / records button.
   if(section.closest?.('details.dashboard-explore-group'))continue;
   const body=document.createElement('div');body.className='mobile-detail-body';body.id=`mobile-detail-${label.toLowerCase().replace(/[^a-z]+/g,'-')}`;
   while(section.firstChild)body.append(section.firstChild);
   const preferenceKey='parknacross:section:'+body.id;let expanded=false;try{expanded=localStorage.getItem(preferenceKey)==='open';}catch(_){}
   const remember=open=>{try{localStorage.setItem(preferenceKey,open?'open':'closed');}catch(_){}};
   const button=document.createElement('button');button.type='button';button.className='mobile-detail-toggle';button.setAttribute('aria-controls',body.id);button.setAttribute('aria-expanded','false');button.textContent=selector==="#soilPanel"?`▶ ${label}`:`${label} ▾`;body.dataset.collapsed='true';section.append(button,body);
   if(selector==='#forecast'){
     // The detailed forecast remains optional on mobile, but three short,
     // live-updating period summaries stay visible when it is collapsed.
     const preview=document.createElement('div');preview.className='forecast-mobile-preview';preview.setAttribute('role','note');preview.setAttribute('aria-label','Brief forecast for today, tonight and tomorrow');
     for(const [id,period] of [['forecastTodaySummary','Today'],['forecastTonightSummary','Tonight'],['forecastTomorrowSummary','Tomorrow']]){
       const row=document.createElement('p'),heading=document.createElement('strong'),copy=document.createElement('span');heading.textContent=period;copy.textContent='Checking forecast…';row.append(heading,copy);preview.append(row);
       const source=body.querySelector('#'+id);
       if(source){const update=()=>{const value=source.textContent.trim();copy.textContent=value&&value!=='--'?value:'Forecast unavailable for this period';};new MutationObserver(update).observe(source,{childList:true,characterData:true,subtree:true});update();}
     }
     section.insertBefore(preview,body);
   }
   if(expanded){button.setAttribute('aria-expanded','true');body.dataset.collapsed='false';button.textContent=selector==="#soilPanel"?`▼ ${label}`:`${label} ▴`;}
   button.addEventListener('click',()=>{const open=button.getAttribute('aria-expanded')!=='true';button.setAttribute('aria-expanded',String(open));body.dataset.collapsed=String(!open);button.textContent=selector==="#soilPanel"?`${open?'▼':'▶'} ${label}`:`${label} ${open?'▴':'▾'}`;remember(open);if(open){window.dispatchEvent(new Event('resize'));
     // Wait for chart layout and browser scroll anchoring before positioning
     // the newly opened mobile section. Otherwise the following section can
     // remain anchored in view, taking the visitor to the bottom of the charts.
     if(selector==='#graphs'&&mobile.matches)window.requestAnimationFrame(()=>window.requestAnimationFrame(()=>{
       if(mobile.matches&&button.getAttribute('aria-expanded')==='true')button.scrollIntoView({block:'start',behavior:'instant'});
     }));
   }});
   const revealAnchor=()=>{const target=document.getElementById(location.hash.slice(1));if(target&&(target===section||body.contains(target))){button.setAttribute('aria-expanded','true');body.dataset.collapsed='false';button.textContent=`${label} ▴`;remember(true);}};
   window.addEventListener('hashchange',revealAnchor);revealAnchor();
 }
 mobile.addEventListener('change',()=>window.dispatchEvent(new Event('resize')));
 const scene=document.getElementById('weatherWindowScene'),details=document.getElementById('weatherWindowInfo');
 if(scene&&details){
   scene.tabIndex=0;scene.setAttribute('role','button');scene.setAttribute('aria-controls',details.id);scene.setAttribute('aria-expanded','false');
   const toggle=()=>{details.open=!details.open;scene.setAttribute('aria-expanded',String(details.open));};
   scene.addEventListener('click',toggle);scene.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();toggle();}});
   details.addEventListener('toggle',()=>scene.setAttribute('aria-expanded',String(details.open)));
 }
})();
