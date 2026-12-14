/* Optional authenticated server backup of page-open weather alert choices.
 * The recovery code is a secret: never put it in a URL, logs or push payload.
 * A missing local choice is NEVER silently turned on from a cloud backup.
 */
(() => {
 'use strict';
 if(window.PWAlertRecovery)return;
 const key='parknacross.alerts.settings.v1',credential='parknacross.alerts.recovery.v1';
 const fields=['enabled','explicitlyDisabled','rainStart','gust','frost','heavyRain','lightningKm','gustKmh','heavyRainRate','freezingC','quietEnabled','quietStart','quietEnd'];
 const codeValid=code=>typeof code==='string'&&/^[A-Za-z0-9_-]{43}$/.test(code);
 const parse=value=>{try{return JSON.parse(value);}catch{return null;}};
 const getState=()=>{try{const s=parse(localStorage.getItem(credential));return codeValid(s?.code)&&Number.isSafeInteger(s.revision)&&s.revision>=0?s:null;}catch{return null;}};
 const putState=s=>{localStorage.setItem(credential,JSON.stringify(s));if(getState()?.code!==s.code)throw Error('Recovery credential could not be saved on this browser');};
 const rawChoice=()=>window.PWNotificationStorage?.getItem(key)??null;
 const localRevision=()=>Number(parse(rawChoice())?.__pwSavedAt)||0;
 const snapshot=()=>{const raw=parse(rawChoice());if(!raw||!(raw.enabled===true||raw.explicitlyDisabled===true))return null;
  const p=window.PWAlerts?.loadSettings();if(!p)return null;
  const result=Object.fromEntries(fields.map(k=>[k,p[k]]));for(const k of ['rainStart','gust','frost','heavyRain','quietEnabled'])result[k]=p[k]===true;result.enabled=p.enabled===true&&!p.explicitlyDisabled;result.explicitlyDisabled=p.explicitlyDisabled===true;return result.enabled!==result.explicitlyDisabled?result:null;
 };
 const fingerprint=p=>JSON.stringify(fields.map(k=>p?.[k]));
 const validBackup=r=>r&&Number.isSafeInteger(r.revision)&&r.revision>=1&&typeof r.preferences?.enabled==='boolean'&&typeof r.preferences?.explicitlyDisabled==='boolean'&&r.preferences.enabled!==r.preferences.explicitlyDisabled;
 const el=id=>document.getElementById(id);
 let busy=false,job=null,queued=false,notice='',ready=false;
 function render(){
  const state=getState(),choice=snapshot(),status=el('alertRecoveryStatus');
  if(status)status.textContent=notice||(state?.blocked?'Cloud backup differs from local choices. Use Restore preferences to resolve it before syncing.':state?.revision?(choice?'Cloud backup linked · last confirmed '+new Date(state.syncedAt||0).toLocaleString('en-IE')+'.':'Cloud backup linked, but local choices are missing. Use Restore preferences; nothing is enabled automatically.'):(state?'Backup creation not yet confirmed. Retry Create backup using the same code.':'Optional cloud backup is not linked. Create one to recover preferences after browser storage loss.'));
  for(const id of ['alertRecoveryCreate','alertRecoveryRestore','alertRecoveryCopy','alertRecoveryDelete']){const b=el(id);if(b)b.disabled=busy||((id==='alertRecoveryCopy')&&!state)||((id==='alertRecoveryCreate')&&(!choice||state?.revision>0));}
 }
 async function request(code,action,extra={}){
  const base=(window.PARKNACROSS_API_BASE||window.PARKNACROSS_CONFIG?.apiBase||'https://parknacross-weather.dave-s-carter.workers.dev').replace(/\/$/,'');
  const response=await fetch(base+'/alert-preferences/backup',{method:'POST',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json','Authorization':'Bearer '+code},body:JSON.stringify({action,...extra}),signal:AbortSignal.timeout(12000)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok){const error=Error(response.status===404&&action==='create'?'Cloud backup service is not deployed yet. Your local choices are unchanged.':result.error||'Cloud backup service unavailable');error.status=response.status;throw error;}
  return result;
 }
 const fail=error=>{notice=String(error?.message||'Cloud backup unavailable')+' Local preferences have not been erased.';render();};
 function linked(code,result,savedAt=localRevision()){return {code,revision:result.revision,syncedAt:Date.now(),fingerprint:fingerprint(result.preferences),localSavedAt:savedAt};}
 function sync(){
  if(!ready||busy){queued=true;return Promise.resolve(false);}
  if(job){queued=true;return job;}
  const state=getState(),choice=snapshot(),savedAt=localRevision();
  // Never create a backup without explicit opt-in, or upload defaults after eviction.
  if(!state?.revision||state.blocked||!choice||fingerprint(choice)===state.fingerprint){render();return Promise.resolve(false);}
  if(savedAt<=Number(state.localSavedAt||0)){notice='Local choices are older than the last cloud backup. Restore preferences explicitly before syncing.';render();return Promise.resolve(false);}
  job=(async()=>{try{
   const result=await request(state.code,'update',{revision:state.revision,preferences:choice});
   if(!validBackup(result))throw Error('Backup acknowledgement was invalid');
   const current=getState();if(current?.code!==state.code||current.revision!==state.revision)return false;
   putState(linked(state.code,result,savedAt));notice='Cloud backup updated · revision '+result.revision+'.';render();return true;
  }catch(error){if(error.status===409){const current=getState();if(current?.code===state.code&&current.revision===state.revision)try{putState({...state,blocked:true});}catch{}}fail(error);return false;}
  })().finally(()=>{job=null;if(queued){queued=false;const latest=getState(),p=snapshot();if(latest?.revision&&!latest.blocked&&p&&fingerprint(p)!==latest.fingerprint)sync();}});
  return job;
 }
 async function action(fn){if(busy)return;busy=true;render();try{if(job)await job;await window.PWNotificationStorage?.ready;await fn();}catch(e){fail(e);}finally{busy=false;render();if(queued){queued=false;sync();}}}
 function create(){return action(async()=>{
  const p=snapshot(),savedAt=localRevision();if(!p)throw Error('Choose to enable or turn off notifications before creating a backup');
  if(!window.confirm('Save your notification choices to the weather service? Keep the private recovery code outside this app. This does not enable background delivery.'))return;
  let state=getState();if(state?.revision)return;
  if(!state){const code=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');state={code,revision:0};putState(state);}
  let result;try{result=await request(state.code,'create',{preferences:p});}catch(error){
   if(error.status!==409)throw error;
   // A previous create may have succeeded but its response was lost. Do not overwrite it.
   result=await request(state.code,'read');
   if(!validBackup(result))throw Error('Backup acknowledgement was invalid');
   putState({...linked(state.code,result,savedAt),blocked:fingerprint(p)!==fingerprint(result.preferences)});
   if(fingerprint(p)!==fingerprint(result.preferences)){notice='An existing cloud backup differs from these choices. Restore it explicitly before syncing; no update has been sent.';return;}
  }
  if(!validBackup(result))throw Error('Backup acknowledgement was invalid');
  putState(linked(state.code,result,savedAt));notice='Cloud backup confirmed. Copy and save the recovery code somewhere private outside the app.';queued=true;
 });}
 function restore(){return action(async()=>{
  const state=getState(),input=window.prompt('Enter your private Parknacross recovery code.',state?.code||'');
  if(input===null)return;const code=input.trim();if(!codeValid(code))throw Error('Invalid recovery code');
  const before=rawChoice(),result=await request(code,'read');if(!validBackup(result))throw Error('Invalid recovery response');
  const p=result.preferences;
  if(!window.confirm('Restore saved weather alert choices (notifications '+(p.enabled?'ON':'OFF')+')? This does not subscribe this device to background delivery.'))return;
  if(rawChoice()!==before)throw Error('Your local choices changed during recovery. Try again.');
  // A restore is an explicit user action. A newer local opt-out is not overridden by a stale server opt-in.
  if(parse(before)?.explicitlyDisabled===true&&p.enabled)throw Error('Notifications are explicitly off on this device. Enable them yourself before restoring an ON backup.');
  putState(linked(code,result));
  const allowed=Object.fromEntries(fields.filter(k=>Object.hasOwn(p,k)).map(k=>[k,p[k]]));
  if(!window.PWAlerts?.saveSettings(allowed))throw Error('Local preference write failed; the cloud backup remains available');
  await window.PWNotificationStorage?.flush?.();await window.PWNotificationStorage?.verify?.();window.PWAlerts?.refreshUI();
  if(getState()?.code===code&&fingerprint(snapshot())===fingerprint(result.preferences))putState(linked(code,result));
  notice='Preferences restored from cloud backup · revision '+result.revision+'.';queued=true;
 });}
 function remove(){return action(async()=>{
  const state=getState(),input=window.prompt('Enter the recovery code for the backup you want to delete.',state?.code||'');if(input===null)return;
  const code=input.trim();if(!codeValid(code))throw Error('Invalid recovery code');
  if(!window.confirm('Permanently delete this cloud preference backup? Your local alert settings will stay unchanged.'))return;
  let result;try{result=await request(code,'read');}catch(error){if(error.status!==404||error.message!=='Recovery backup not found')throw error;}
  if(result){if(!validBackup(result))throw Error('Invalid backup response');await request(code,'delete',{revision:result.revision});}
  if(getState()?.code===code)localStorage.removeItem(credential);notice='Cloud backup removed. Local alert settings are unchanged.';
 });}
 function copy(){
  const s=getState();if(!s)return;
  // A prompt permits manual copying if clipboard permissions are unavailable.
  const fallback=()=>window.prompt('Copy this private recovery code and keep it outside the app. Do not share it.',s.code);
  if(!navigator.clipboard?.writeText){fallback();return;}
  navigator.clipboard.writeText(s.code).then(()=>{notice='Recovery code copied. Save it somewhere private outside the app.';render();},fallback);
 }
 function resume(){render();if(!document.hidden)sync();}
 function bind(){el('alertRecoveryCreate')?.addEventListener('click',create);el('alertRecoveryRestore')?.addEventListener('click',restore);el('alertRecoveryCopy')?.addEventListener('click',copy);el('alertRecoveryDelete')?.addEventListener('click',remove);Promise.resolve(window.PWNotificationStorage?.ready).then(()=>{ready=true;resume();});}
 window.addEventListener('parknacross:alert-settings',sync);
 window.addEventListener('pageshow',resume);window.addEventListener('online',resume);
 window.addEventListener('storage',e=>{if(e.key===credential||e.key===key||e.key===null)render();});
 document.addEventListener('visibilitychange',resume);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind);else bind();
 window.PWAlertRecovery={sync,create,restore,remove};
})();
