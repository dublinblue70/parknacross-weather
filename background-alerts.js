(() => {
 'use strict';if(window.PWBackgroundAlerts)return;const key='parknacross:background-alerts:v1',base=window.PARKNACROSS_API_BASE||window.PARKNACROSS_CONFIG?.apiBase||'https://parknacross-weather.dave-s-carter.workers.dev';
 const read=()=>{try{return JSON.parse((window.PWNotificationStorage||localStorage).getItem(key)||'null');}catch{return null;}};
 const write=value=>{(window.PWNotificationStorage||localStorage).setItem(key,JSON.stringify(value));};
 let serverKey=null,busy=false,syncPending=false,syncJob=null,verified=false,repair=false,checking=read()?.active===true;
 const status=text=>{const n=document.getElementById('backgroundAlertStatus');if(n)n.textContent=text;};
 function isActive(){return verified&&read()?.active===true&&typeof Notification!=='undefined'&&Notification.permission==='granted';}
 async function subscription(){if(!navigator.serviceWorker)return null;const registration=await navigator.serviceWorker.ready;return registration.pushManager?.getSubscription();}
 async function request(action,sub,prefs){const saved=read(),headers={'Content-Type':'application/json'};if(saved?.token)headers.Authorization='Bearer '+saved.token;const response=await fetch(`${base}/push/subscription`,{method:'POST',headers,body:JSON.stringify({action,subscription:sub.toJSON(),preferences:prefs}),signal:AbortSignal.timeout(15000)}),data=await response.json().catch(()=>({}));if(!response.ok){const error=Error(data.error||'Background service unavailable');error.status=response.status;throw error;}return data;}
 let reconnectJob=null;
 async function reconnect(replace=false){
  if(reconnectJob)return reconnectJob;
  reconnectJob=(async()=>{if(!read()?.active||typeof Notification==='undefined'||Notification.permission!=='granted')return false;
   if(window.PWAlerts?.loadSettings().enabled===false)return false;
   try{if(!serverKey){const response=await fetch(`${base}/push/public-key`,{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('Background service unavailable');const data=await response.json();if(!data.available||!data.public_key)throw Error('Background service unavailable');serverKey=data.public_key;}
    const registration=await navigator.serviceWorker.ready;let sub=await registration.pushManager.getSubscription();
    if(replace&&sub){if(!await sub.unsubscribe())throw Error('Subscription renewal failed');sub=null;}
    if(!sub){const bytes=Uint8Array.from(atob(serverKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});}
    const sentSettings=window.PWAlerts?.loadSettings(),saved=await request('save',sub,sentSettings);
    // An explicit off choice made while reconnecting always wins.
    if(!read()?.active||window.PWAlerts?.loadSettings().enabled===false){await request('remove',sub);await sub.unsubscribe();return false;}
    write({active:true,token:saved.management_token||read()?.token});if(JSON.stringify(sentSettings)!==JSON.stringify(window.PWAlerts?.loadSettings()))await request('save',sub,window.PWAlerts?.loadSettings());verified=true;repair=false;status('Background alerts reconnected automatically. Your weather choices have been kept.');return true;
   }catch{verified=false;repair=true;status('Background connection needs retrying. Your enabled choice and weather settings are kept; reconnect when online.');return false;}
  })().finally(()=>{reconnectJob=null;});return reconnectJob;
 }
 async function reconcileNow(){
  await window.PWNotificationStorage?.ready;
  verified=false;checking=read()?.active===true;
  if(!read()?.active){checking=false;return false;}
  if(window.PWAlerts?.loadSettings().explicitlyDisabled===true){checking=false;repair=false;return false;}
   try{const sub=await Promise.race([subscription(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Subscription check timed out')),10000))]);
   if(!sub){
    repair=true;
    // Recover the previous opt-in even when the ordinary settings key went
    // missing during a refresh. Never change an explicit saved "off" choice.
    if(typeof Notification!=='undefined'&&Notification.permission==='granted'){
     window.PWAlerts?.restoreBackgroundOptIn?.();
    }
    await reconnect();ui();return verified;
   }
   if(typeof Notification==='undefined'||Notification.permission!=='granted'){repair=true;status('Notification permission is off. Your choices are preserved.');ui();return false;}
   try{const result=await request('status',sub);if(result.active!==true)throw Object.assign(Error('Subscription missing'),{status:404});verified=true;repair=false;if(read()?.active)window.PWAlerts?.restoreBackgroundOptIn?.(result.preferences);}
   catch(error){
    if(error.status===401){
     // An invalid management token does not mean the browser push endpoint
     // has expired. Do not silently unsubscribe a working endpoint on reload.
     repair=true;status('Background alerts need reconnection. Your existing browser subscription and choices have been kept.');
    }else if(error.status===404){repair=true;await reconnect();}
    else{verified=false;repair=true;status('Your alert choices and browser subscription remain saved. Server verification is temporarily unavailable; retry when connected.');}
   }
  }catch{status('Subscription status could not be verified. Open this page again when connected.');}finally{checking=false;}
  ui();return verified;
 }
 // Avoid overlapping verification requests from page load and resume.
 let reconcileJob=null;
 function reconcile(){
  if(!reconcileJob)reconcileJob=reconcileNow().finally(()=>{reconcileJob=null;});
  return reconcileJob;
 }
 function ui(){const b=document.getElementById('backgroundAlertToggle');if(b){b.disabled=busy||(!serverKey&&!read()?.active);b.textContent=repair?'Repair background alerts':read()?.active?'Turn off background alerts':'Enable background alerts';b.setAttribute('aria-pressed',String(read()?.active===true));}}
 async function history(){const list=document.getElementById('recentWeatherAlerts');if(!list)return;list.replaceChildren();if(!isActive()){const p=document.createElement('p');p.textContent=read()?.active?'Background alerts remain enabled in your saved choices; delivery is not yet verified.':'No background alerts are enabled on this device.';list.append(p);return;}try{const sub=await subscription();if(!sub)throw Error('Subscription missing');const data=await request('status',sub);const rows=Array.isArray(data.history)?data.history:[];if(!rows.length){const p=document.createElement('p');p.textContent='No alerts have been sent to this subscription yet.';list.append(p);}for(const row of rows.slice(-10).reverse()){const p=document.createElement('p'),strong=document.createElement('strong');strong.textContent=String(row.title||'Weather alert');p.append(strong,document.createTextNode(' · '+new Date(row.at).toLocaleString('en-IE',{timeZone:'Europe/Dublin',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' Irish time. '+String(row.body||'')+' Accepted by the push service; device delivery can be delayed.'));list.append(p);}}catch{const p=document.createElement('p');p.textContent='Recent alert history could not be checked.';list.append(p);}}
 async function stop(){write({...read(),active:false});verified=false;checking=false;if(reconnectJob)await reconnectJob;syncPending=false;if(syncJob)await syncJob;const sub=await subscription();let removed=false,closed=!sub;try{if(sub){await request('remove',sub);removed=true;}}catch{}if(sub)closed=await sub.unsubscribe();if(!closed&&!removed)throw Error('Could not confirm alerts stopped');write({active:false,explicitlyDisabled:true});verified=false;repair=false;status('Background alerts are off on this device.');ui();await history();}

 async function sync(){if(!isActive()||window.PWAlerts?.loadSettings().explicitlyDisabled===true)return;syncPending=true;if(syncJob)return syncJob;syncJob=(async()=>{while(syncPending&&isActive()&&window.PWAlerts?.loadSettings().explicitlyDisabled!==true){syncPending=false;try{const sub=await subscription();if(!sub){verified=false;repair=true;await reconnect();ui();return;}await request('save',sub,window.PWAlerts?.loadSettings());verified=true;status('Background alerts are on · notifications can arrive while the site is closed. Delivery depends on your device and connection.');}catch{status('Background settings could not be saved. Previously saved settings remain in use; retry shortly.');}}})().finally(()=>{syncJob=null;});return syncJob;}
 window.addEventListener('online',()=>{if(read()?.active)reconcile().then(()=>sync());});
 window.addEventListener('pageshow',event=>{if(event.persisted&&read()?.active)reconcile().then(()=>sync());});
  navigator.serviceWorker?.addEventListener?.('controllerchange',()=>{if(read()?.active)reconcile().then(()=>sync());});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&read()?.active)reconcile().then(()=>sync());});
 window.PWBackgroundAlerts={isActive,isChecking:()=>checking,stop,sync,reconcile};
 document.addEventListener('DOMContentLoaded',()=>{const button=document.getElementById('backgroundAlertToggle');if(!button){reconcile();return;}
 async function check(){await window.PWNotificationStorage?.ready;button.disabled=true;if(!('PushManager' in window)||!navigator.serviceWorker||!('Notification' in window)){status('Background alerts are not supported here. On iPhone or iPad, open the installed Home Screen app.');checking=false;return;}const wasSaved=read()?.active;await reconcile();try{const response=await fetch(`${base}/push/public-key`,{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('Unavailable');const data=await response.json();if(!data.available||!data.public_key)throw Error('Unavailable');serverKey=data.public_key;if(!wasSaved)status(isActive()?'Background alerts are enabled on this device.':'Optional background alerts can arrive while the website is closed.');ui();if(isActive()&&window.PWAlerts?.loadSettings().enabled)await sync();await history();}catch{serverKey=null;status(read()?.active?'Your alert choices remain saved. Background delivery cannot be verified right now; retry when connected.':'Background delivery is temporarily unavailable. Page-open alerts remain available.');ui();}}
 button.addEventListener('click',async()=>{if(busy||button.disabled||(!serverKey&&!read()?.active))return;busy=true;ui();let created=null;try{if(read()?.active&&!repair){if(typeof window.confirm==="function"&&window.confirm("Turn off background weather alerts on this device?"))await stop();return;}const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();if(permission!=='granted'){status('Notification permission is required. Your saved alert choices have not been changed.');return;}if(!serverKey){const response=await fetch(`${base}/push/public-key`,{cache:'no-store',signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('Background service unavailable');const data=await response.json();if(!data.available||!data.public_key)throw Error('Background service unavailable');serverKey=data.public_key;}if(repair&&read()?.active){const old=await subscription();if(old){try{const result=await request('status',old);if(result.active===true){verified=true;repair=false;window.PWAlerts?.saveSettings({enabled:true,explicitlyDisabled:false});window.PWAlerts?.refreshUI();status('Your existing background alerts are enabled. Nothing needed renewing.');await sync();await history();return;}}catch(error){if(error.status===401){if(!await old.unsubscribe())throw Error('Old subscription could not be renewed');}else if(error.status!==404)throw error;}}verified=false;}status('Enabling background alerts…');const registration=await navigator.serviceWorker.ready,bytes=Uint8Array.from(atob(serverKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));created=await registration.pushManager.getSubscription();if(created&&!read()?.token){await created.unsubscribe();created=null;}created=created||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});const settings={...(window.PWAlerts?.loadSettings()||{}),enabled:true,explicitlyDisabled:false},data=await request('save',created,settings);try{write({active:true,token:data.management_token});verified=true;repair=false;}catch{await request('remove',created);await created.unsubscribe();throw Error('This browser could not save the subscription');}window.PWAlerts?.saveSettings({enabled:true,explicitlyDisabled:false});try{Promise.resolve(navigator.storage?.persist?.()).catch(()=>{});}catch{}window.PWAlerts?.refreshUI();status('Background alerts are on. Select the weather events below; quiet hours use Irish time.');await history();}catch(error){if(created&&!read()?.active)await created.unsubscribe().catch(()=>{});status('Background alerts could not be changed. '+String(error.message));}finally{await window.PWNotificationStorage?.flush?.();busy=false;ui();}});
 document.getElementById('retryBackgroundAlerts')?.addEventListener('click',()=>{check();});document.getElementById('refreshAlertHistory')?.addEventListener('click',history);
 window.addEventListener('parknacross:alert-settings',event=>{if(event?.detail?.changes?.enabled===false&&event?.detail?.changes?.explicitlyDisabled===true&&read()?.active)stop().catch(()=>status('Could not confirm background alerts stopped. Retry Turn off background alerts.'));else sync();});check();
 });
})();
