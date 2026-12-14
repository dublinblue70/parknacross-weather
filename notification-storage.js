/* Durable, versioned device notification preferences. Never treat a missing
 * record, a failed write, or an old default as an intentional opt-out. */
(() => {
 'use strict';
 if(window.PWNotificationStorage)return;
 const keys=['parknacross.alerts.settings.v1','parknacross:background-alerts:v1'];
 const memory=new Map(),recovered=new Set();let database=null;
 const backupName='pw-notification-preferences-v1'; // Deliberately outside release-cache cleanup.
 const backupUrl=key=>new URL('/__pw_notification_backup__/'+encodeURIComponent(key),location.origin).href;
 let backupWrites=Promise.resolve();
 const pendingTransactions=new Set();
 const diagnostic={indexedDB:'checking',cache:'checking'};
 const checked={indexedDB:new Map(),cache:new Map()};
 let checkedAt=null,checkJob=null,storagePersistence='not checked',lastCompleteAt=null,lossObservedAt=null;
 let localWrite='not attempted',idbWrite='not attempted',cacheWrite='not attempted';
 async function checkPersistence(request=false){
  try{
   const manager=typeof navigator==='undefined'?null:navigator.storage;
   if(!manager?.persisted){storagePersistence='unsupported';return false;}
   let granted=await manager.persisted();
   if(request&&!granted&&manager.persist){await manager.persist();granted=await manager.persisted();}
   storagePersistence=granted?'granted':'not granted';return granted;
  }catch{storagePersistence='check failed';return false;}
 }
 function requestPersistence(){return checkPersistence(true).finally(()=>window.dispatchEvent(new Event('parknacross:notification-storage-checked')));}

 const parse=raw=>{try{return JSON.parse(raw);}catch{return undefined;}};
 const valid=(raw,key)=>typeof raw==='string'&&(()=>{const v=parse(raw);return v===null?key===keys[1]:!!v&&typeof v==='object'&&!Array.isArray(v);})();
 const local=key=>{try{const raw=localStorage.getItem(key);return valid(raw,key)?raw:null;}catch{return null;}};
 const revision=raw=>Number(parse(raw)?.__pwSavedAt)||0;
 const consent=raw=>Number(parse(raw)?.__pwConsentAt)||0;
 function choose(key,a,b){
  if(!valid(a,key))return valid(b,key)?b:null;
  if(!valid(b,key))return a;
  const x=parse(a),y=parse(b);
  // New explicit choices take precedence over stale copies, including opt-outs.
  if(key===keys[0]){
   const chosen=v=>v?.explicitlyDisabled===true||v?.enabled===true;
   // An unselected/default record cannot override an actual consent decision.
   if(chosen(x)&&chosen(y)&&consent(a)!==consent(b))return consent(a)>consent(b)?a:b;
   // Legacy records have no timestamp. Prefer an actual local decision over
   // an unversioned backup; recover only when local is missing/default.
   if(chosen(x)!==chosen(y))return chosen(x)?a:b;
   if(chosen(x)&&chosen(y))return revision(b)>revision(a)?b:a;
  }
  // Old null is the legacy explicit background-off record, not missing data.
  if(key===keys[1]&&!revision(a)&&!revision(b)&&x===null)return a;
  return revision(b)>revision(a)?b:a;
 }
 function persist(key,value){
  if(value===null)return;
  if(database)try{
   const tx=database.transaction('preferences','readwrite'),store=tx.objectStore('preferences'),read=store.get(key);
   read.onsuccess=()=>{const selected=choose(key,value,read.result);if(selected!==read.result)store.put(selected,key);};
   // Track completed durable writes, rather than only scheduling a put.
   const finished=new Promise(resolve=>{tx.oncomplete=()=>{idbWrite='completed';resolve();};tx.onabort=tx.onerror=()=>{idbWrite='failed';resolve();};});
   pendingTransactions.add(finished);finished.then(()=>pendingTransactions.delete(finished));
  }catch{idbWrite='failed';}
  // This cache stores only this browser's own preferences. It is not a
  // release asset and is never removed during a service worker update.
  if(window.caches)backupWrites=backupWrites.then(async()=>{
   const cache=await caches.open(backupName),url=backupUrl(key),old=await cache.match(url);
   const previous=old?await old.text():null,selected=choose(key,value,previous);
   if(selected!==previous)await cache.put(url,new Response(selected,{headers:{'Content-Type':'application/json','Cache-Control':'no-store'}}));
   cacheWrite='completed';
  }).catch(()=>{cacheWrite='failed';});
 }
 function getItem(key){return choose(key,local(key),memory.get(key));}
 function setItem(key,value){
  if(!keys.includes(key)||!valid(value,key))throw Error('Unsupported notification record');
  const current=getItem(key),previous=parse(current),next=parse(value);
  const stamp=Math.max(Date.now(),revision(current)+1);
  // Preserve the revision of the last actual enable/disable, rather than
  // treating a threshold change in an old tab as a new consent decision.
  const record=next===null?{active:false,explicitlyDisabled:true}:{...next};
  if(key===keys[0]){
   const changed=previous?.enabled!==record.enabled||previous?.explicitlyDisabled!==record.explicitlyDisabled;
   record.__pwConsentAt=changed&&(record.enabled===true||record.explicitlyDisabled===true)?stamp:Math.max(consent(current),Number(record.__pwConsentAt)||0);
  }
  record.__pwSavedAt=stamp;value=JSON.stringify(record);
  recovered.delete(key);memory.set(key,value);persist(key,value);
  try{localStorage.setItem(key,value);localWrite=local(key)===value?'verified':'not verified';}catch(error){localWrite='failed';if(!database)throw error;}
 }
 const indexedReady=new Promise(resolve=>{
  if(!window.indexedDB){diagnostic.indexedDB='unavailable';resolve();return;}
  let finished=false;const finish=()=>{if(finished)return;finished=true;resolve();};
  try{const request=window.indexedDB.open('parknacross-notifications',1);
   request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains('preferences'))request.result.createObjectStore('preferences');};
   request.onerror=request.onblocked=()=>{diagnostic.indexedDB='unavailable';finish();};
   request.onsuccess=()=>{diagnostic.indexedDB='available';database=request.result;database.onversionchange=()=>{database.close();database=null;};
    const jobs=keys.map(key=>new Promise(done=>{try{const tx=database.transaction('preferences','readonly'),read=tx.objectStore('preferences').get(key);read.onerror=()=>done();read.onsuccess=()=>{
     const current=getItem(key),selected=choose(key,current,read.result);
     if(selected!==null){memory.set(key,selected);if(selected!==local(key)){recovered.add(key);try{localStorage.setItem(key,selected);}catch{}}}
     done();
    };}catch{done();}}));
    Promise.all(jobs).then(finish);
   };
  }catch{finish();}
 });
 // Read all backups before repairing any of them, including when IndexedDB
 // is unavailable. A missing record is not an explicit disable.
 const cacheReady=(async()=>{if(!window.caches){diagnostic.cache='unavailable';return;}try{
  const cache=await caches.open(backupName);diagnostic.cache='available';
  await Promise.all(keys.map(async key=>{const response=await cache.match(backupUrl(key));if(!response)return;
   const selected=choose(key,getItem(key),await response.text());
   if(selected!==null){memory.set(key,selected);if(selected!==local(key)){recovered.add(key);try{localStorage.setItem(key,selected);}catch{}}}
  }));
 }catch{diagnostic.cache='unavailable';}})();
 const ready=Promise.all([indexedReady,cacheReady]).then(()=>{
  for(const key of keys){const selected=getItem(key);if(selected!==null)persist(key,selected);}
  window.dispatchEvent(new Event('parknacross:notification-storage-ready'));
 });
 // Read the actual stored records, not just whether the storage API opened.
 // A foreground/resume check can also heal a missing local record while the
 // document remains alive. Read both backups before repairing either one.
 async function inspectIndexed(){
  if(!database)return null;
  try{return new Map(await Promise.all(keys.map(key=>new Promise((resolve,reject)=>{
   const tx=database.transaction('preferences','readonly'),read=tx.objectStore('preferences').get(key);
   read.onsuccess=()=>resolve([key,read.result??null]);
   read.onerror=()=>reject(Error('IndexedDB read failed'));tx.onabort=()=>reject(Error('IndexedDB read aborted'));
  }))));}catch{return null;}
 }
 async function inspectCache(){
  if(!window.caches)return null;
  try{const cache=await caches.open(backupName);return new Map(await Promise.all(keys.map(async key=>{
   const response=await cache.match(backupUrl(key));return [key,response?await response.text():null];
  })));}catch{return null;}
 }
 function verify(){
  if(checkJob)return checkJob;
  checkJob=(async()=>{
   await ready;
   const [idb,cache]=await Promise.all([inspectIndexed(),inspectCache(),checkPersistence()]);
   checked.indexedDB=idb;checked.cache=cache;checkedAt=Date.now();
   const main=getItem(keys[0]),primary=local(keys[0]);
   if(main&&primary===main&&idb?.get(keys[0])===main&&cache?.get(keys[0])===main)lastCompleteAt=checkedAt;
   else if(lastCompleteAt&&(!primary||(idb&&!valid(idb.get(keys[0]),keys[0]))||(cache&&!valid(cache.get(keys[0]),keys[0]))))lossObservedAt=checkedAt;
   for(const key of keys){
    let selected=getItem(key);
    selected=choose(key,selected,idb?.get(key));
    selected=choose(key,selected,cache?.get(key));
    if(selected===null)continue; // No evidence of consent: do not opt in.
    memory.set(key,selected);
    if(local(key)!==selected){
     recovered.add(key);
     try{localStorage.setItem(key,selected);}catch{}
    }
    if((idb&&idb.get(key)!==selected)||(cache&&cache.get(key)!==selected))persist(key,selected);
   }
   window.dispatchEvent(new Event('parknacross:notification-storage-checked'));
  })().finally(()=>{checkJob=null;});
  return checkJob;
 }
 function recordStatus(map,key,current){
  if(!checkedAt)return 'not checked';
  if(!map)return 'unavailable';
  const raw=map.get(key);
  if(!valid(raw,key))return 'missing';
  return raw===current?'matches saved choice':'different revision';
 }
 // Keep backup current when a different tab saves an explicit choice.
 window.addEventListener?.('storage',event=>{if(keys.includes(event.key)&&valid(event.newValue,event.key)){const selected=choose(event.key,event.newValue,memory.get(event.key));memory.set(event.key,selected);persist(event.key,selected);}});
 async function flush(){await ready;const jobs=[backupWrites,...pendingTransactions];await Promise.race([Promise.allSettled(jobs),new Promise(resolve=>setTimeout(resolve,2500))]);}
 window.PWNotificationStorage={getItem,setItem,ready,flush,verify,requestPersistence,wasRecovered:key=>recovered.has(key),diagnostics:()=>{const raw=getItem(keys[0]),p=parse(raw),b=parse(getItem(keys[1]));return {choice:p?.explicitlyDisabled?'off':p?.enabled||b?.active?'enabled':'not found',background:b?.active===true,local:local(keys[0])!==null,restored:recovered.has(keys[0]),savedAt:Number(p?.__pwSavedAt)||null,consentAt:Number(p?.__pwConsentAt)||null,checkedAt,storagePersistence,lastCompleteAt,lossObservedAt,localWrite,idbWrite,cacheWrite,indexedRecord:recordStatus(checked.indexedDB,keys[0],raw),cacheRecord:recordStatus(checked.cache,keys[0],raw),...diagnostic};}};
})();
