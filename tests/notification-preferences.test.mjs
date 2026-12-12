import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const alerts=fs.readFileSync(new URL('../alert-settings.js',import.meta.url),'utf8'),background=fs.readFileSync(new URL('../background-alerts.js',import.meta.url),'utf8'),key='parknacross.alerts.settings.v1';
class Node{constructor(){this.checked=false;this.value='';this.textContent='';this.events={};this.children=[];}addEventListener(n,f){(this.events[n]??=[]).push(f)}setAttribute(){}append(n){this.children.push(n)}replaceChildren(){this.children=[]}async fire(type){for(const f of this.events[type]||[])await f({target:this});}}
function fixture(store=new Map()){
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);},events={},docEvents={};let blocked=false,permission='granted',requestPermission=async()=>permission;
 const Notification={get permission(){return permission;},requestPermission:()=>requestPermission()},window={confirm:()=>false,Notification,PushManager:class{},addEventListener(n,f){(events[n]??=[]).push(f)},dispatchEvent(e){for(const f of events[e.type]||[])f(e)}};
 const context={window,Notification,document:{getElementById:get,addEventListener(n,f){(docEvents[n]??=[]).push(f)},createElement:()=>new Node(),createTextNode:text=>({textContent:text})},localStorage:{getItem:k=>{if(blocked)throw Error('storage blocked');return store.get(k)??null;},setItem:(k,v)=>{if(blocked)throw Error('storage blocked');store.set(k,v);}},navigator:{},Date,Intl,console,CustomEvent:class{constructor(type,opts){this.type=type;this.detail=opts?.detail}},Number,Math,Object,JSON,Set,String,Promise,AbortSignal,Uint8Array,atob};
 vm.createContext(context);vm.runInContext(alerts,context);
 return {context,window,nodes,get,store,docEvents,setBlocked:v=>blocked=v,setPermission:v=>permission=v,setPermissionRequest:f=>requestPermission=f,async choose(id,value){const n=get(id);if(typeof value==='boolean')n.checked=value;else n.value=String(value);await n.fire('change');}};
}
const a=fixture();for(const id of ['alertRainStart','alertGust','alertFrost','alertHeavyRain'])await a.choose(id,true);await a.choose('alertLightningDistance',25);await a.choose('alertGustThreshold',35);await a.choose('alertQuietEnabled',true);a.window.PWAlerts.saveSettings({enabled:true});
let saved=a.window.PWAlerts.loadSettings();assert.equal(saved.rainStart,true);assert.equal(saved.lightningKm,25);assert.equal(saved.gustKmh,35);assert.equal(saved.quietEnabled,true);
const reload=fixture(a.store);for(const id of ['alertRainStart','alertGust','alertFrost','alertHeavyRain','alertQuietEnabled'])assert.equal(reload.get(id).checked,true,id+' survives a reload');assert.equal(reload.get('alertLightningDistance').value,'25');assert.equal(reload.get('alertGustThreshold').value,'35');
// A permission prompt may finish after selections have changed.
const permission=fixture();permission.setPermission('default');let resolvePermission;permission.setPermissionRequest(()=>new Promise(r=>resolvePermission=r));const enabling=permission.get('alertsEnableButton').fire('click');await permission.choose('alertRainStart',true);await permission.choose('alertLightningDistance',40);permission.setPermission('granted');resolvePermission('granted');await enabling;assert.equal(permission.window.PWAlerts.loadSettings().rainStart,true);assert.equal(permission.get('alertLightningDistance').value,'40');
// Failed storage must retain the current page choices and explain their lifetime.
a.setBlocked(true);await a.choose('alertRainStart',false);a.window.PWAlerts.refreshUI();assert.equal(a.get('alertRainStart').checked,false);assert.match(a.get('alertsSaveStatus').textContent,/could not save.*this page only/);a.setBlocked(false);await a.choose('alertGust',false);assert.equal(JSON.parse(a.store.get(key)).rainStart,false);assert.match(a.get('alertsSaveStatus').textContent,/Saved automatically/i);
// An in-flight background subscription may not overwrite newer device choices.
const b=fixture();let releaseSave,saveStarted;const started=new Promise(r=>saveStarted=r),pendingSave=new Promise(r=>releaseSave=r),requests=[];let first=true;
const sub={toJSON:()=>({endpoint:'https://push.test/fixture',keys:{}}),unsubscribe:async()=>true};b.context.navigator.serviceWorker={ready:Promise.resolve({pushManager:{getSubscription:async()=>sub,subscribe:async()=>sub}})};
b.context.fetch=async(url,options)=>{if(url.endsWith('/push/public-key'))return {ok:true,json:async()=>({available:true,public_key:'AA'})};const body=JSON.parse(options.body);requests.push(body);if(body.action==='save'&&first){first=false;saveStarted();await pendingSave;}return {ok:true,json:async()=>({management_token:'fixture-token',history:[]})};};
vm.runInContext(background,b.context);for(const f of b.docEvents.DOMContentLoaded||[])f();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
const enablingBackground=b.get('backgroundAlertToggle').fire('click');await started;await b.choose('alertHeavyRain',true);await b.choose('alertLightningDistance',15);await b.choose('alertRainThreshold',7);releaseSave();await enablingBackground;await b.window.PWBackgroundAlerts.sync();
saved=b.window.PWAlerts.loadSettings();assert.equal(saved.enabled,true);assert.equal(saved.heavyRain,true);assert.equal(saved.lightningKm,15);assert.equal(saved.heavyRainRate,7);const last=requests.filter(r=>r.action==='save').at(-1).preferences;assert.equal(last.heavyRain,true);assert.equal(last.lightningKm,15);assert.equal(last.heavyRainRate,7);
console.log('PASS: selections survive reload, partial updates, permission and background-save races; storage failures are explicit and recoverable.');
// Expired browser subscriptions reconnect without clearing choices or the opt-in.
const c=fixture(new Map([[key,JSON.stringify({enabled:true,rainStart:true,gust:true,gustKmh:35})],['parknacross:background-alerts:v1',JSON.stringify({active:true,token:'old-token'})]]));
let currentSub=null,reconnections=0;const recoveredRequests=[];
c.context.setTimeout=(fn,ms)=>{const t=setTimeout(fn,ms);t.unref();return t;};
c.context.navigator.serviceWorker={ready:Promise.resolve({pushManager:{getSubscription:async()=>currentSub,subscribe:async()=>{reconnections++;currentSub=sub;return sub;}}})};
c.context.fetch=async(url,options)=>{if(url.endsWith('/push/public-key'))return {ok:true,json:async()=>({available:true,public_key:'AA'})};recoveredRequests.push(JSON.parse(options.body));return {ok:true,json:async()=>({active:true,management_token:'renewed-token',history:[]})};};
vm.runInContext(background,c.context);assert.equal(await c.window.PWBackgroundAlerts.reconcile(),true);assert.equal(reconnections,1);assert.equal(c.window.PWBackgroundAlerts.isActive(),true);assert.equal(c.window.PWAlerts.loadSettings().gustKmh,35);assert.equal(recoveredRequests[0].preferences.rainStart,true);assert.equal(JSON.parse(c.store.get('parknacross:background-alerts:v1')).token,'renewed-token');
// A failed renewal keeps the opt-in and settings; it must not reset to disabled.
currentSub=null;c.context.fetch=async()=>{throw Error('offline');};assert.equal(await c.window.PWBackgroundAlerts.reconcile(),false);assert.equal(JSON.parse(c.store.get('parknacross:background-alerts:v1')).active,true);assert.equal(c.window.PWAlerts.loadSettings().enabled,true);assert.equal(c.window.PWAlerts.loadSettings().gustKmh,35);
console.log('PASS: missing subscriptions reconnect automatically; offline renewal preserves opt-in and selected thresholds.');
// Turning alerts off during an automatic renewal must win over its late response.
const d=fixture(new Map([[key,JSON.stringify({enabled:true,rainStart:true})],['parknacross:background-alerts:v1',JSON.stringify({active:true,token:'old-token'})]]));let finishRenewal,renewalStarted;const beganRenewal=new Promise(r=>renewalStarted=r),renewalReply=new Promise(r=>finishRenewal=r),actions=[];d.context.setTimeout=c.context.setTimeout;d.context.navigator.serviceWorker={ready:Promise.resolve({pushManager:{getSubscription:async()=>null,subscribe:async()=>sub}})};d.context.fetch=async(url,options)=>{if(url.endsWith('/push/public-key'))return {ok:true,json:async()=>({available:true,public_key:'AA'})};const action=JSON.parse(options.body).action;actions.push(action);if(action==='save'){renewalStarted();await renewalReply;}return {ok:true,json:async()=>({active:true,management_token:'new-token'})};};vm.runInContext(background,d.context);const renewing=d.window.PWBackgroundAlerts.reconcile();await beganRenewal;d.window.PWAlerts.saveSettings({enabled:false});finishRenewal();await renewing;assert.equal(d.window.PWBackgroundAlerts.isActive(),false);assert.equal(d.window.PWAlerts.loadSettings().enabled,false);assert.ok(actions.includes('remove'),'late renewed server subscription is removed after explicit disable');
console.log('PASS: explicit disable wins over an automatic renewal in flight.');
// When only device choices are missing, recover the authenticated subscription's
// saved preferences; an explicit disabled settings record is never overwritten.
const e=fixture(new Map([['parknacross:background-alerts:v1',JSON.stringify({active:true,token:'owned-token'})]]));e.context.setTimeout=c.context.setTimeout;e.context.navigator.serviceWorker={ready:Promise.resolve({pushManager:{getSubscription:async()=>sub}})};e.context.fetch=async()=>({ok:true,json:async()=>({active:true,preferences:{rainStart:true,gust:true,gustKmh:45,lightningKm:25}})});vm.runInContext(background,e.context);await e.window.PWBackgroundAlerts.reconcile();assert.equal(e.window.PWAlerts.loadSettings().enabled,true);assert.equal(e.window.PWAlerts.loadSettings().gustKmh,45);assert.equal(e.get('alertRainStart').checked,true);e.window.PWAlerts.saveSettings({enabled:false,gustKmh:55});await e.window.PWBackgroundAlerts.reconcile();assert.equal(e.window.PWAlerts.loadSettings().enabled,false);assert.equal(e.window.PWAlerts.loadSettings().gustKmh,55);
console.log('PASS: missing device choices recover from an owned server subscription; explicit off settings are preserved.');


// A routine update may expose an expired server management token. It must not
// unsubscribe the still-valid browser endpoint without an explicit repair.
const f=fixture(new Map([[key,JSON.stringify({enabled:true,rainStart:true})],['parknacross:background-alerts:v1',JSON.stringify({active:true,token:'previous-token'})]]));
let removedOnVerification=0;
const subscribed={toJSON:sub.toJSON,unsubscribe:async()=>{removedOnVerification++;return true;}};
f.context.setTimeout=c.context.setTimeout;
f.context.navigator.serviceWorker={ready:Promise.resolve({pushManager:{getSubscription:async()=>subscribed}})};
f.context.fetch=async()=>({ok:false,status:401,json:async()=>({error:'Subscription ownership could not be verified'})});
vm.runInContext(background,f.context);
assert.equal(await f.window.PWBackgroundAlerts.reconcile(),false);
assert.equal(removedOnVerification,0,'reconciliation must not unsubscribe on a 401 response');
assert.equal(JSON.parse(f.store.get('parknacross:background-alerts:v1')).active,true);
assert.equal(f.window.PWAlerts.loadSettings().enabled,true);
console.log('PASS: a server verification failure leaves the browser subscription and opt-in intact.');

// Changing a threshold must never implicitly turn off an existing subscription
// just because the device-level switch is currently off or being restored.
const g=fixture(new Map([[key,JSON.stringify({enabled:false,gust:true,gustKmh:35})],['parknacross:background-alerts:v1',JSON.stringify({active:true,token:'owned-token'})]]));
let accidentalStops=0;const activity=[];
const existing={toJSON:sub.toJSON,unsubscribe:async()=>{accidentalStops++;return true;}};
g.context.setTimeout=c.context.setTimeout;
g.context.navigator.serviceWorker={ready:Promise.resolve({pushManager:{getSubscription:async()=>existing}})};
g.context.fetch=async(url,options)=>{
 if(url.endsWith('/push/public-key'))return {ok:true,json:async()=>({available:true,public_key:'AA'})};
 const action=JSON.parse(options.body).action;activity.push(action);
 return {ok:true,json:async()=>({active:true,management_token:'owned-token',history:[]})};
};
vm.runInContext(background,g.context);
for(const callback of g.docEvents.DOMContentLoaded||[])callback();
await g.window.PWBackgroundAlerts.reconcile();
g.window.PWAlerts.saveSettings({gustKmh:47});
await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
assert.equal(accidentalStops,0,'ordinary settings changes must never unsubscribe');
assert.equal(activity.includes('remove'),false,'ordinary settings changes must never remove a server subscription');
assert.equal(JSON.parse(g.store.get('parknacross:background-alerts:v1')).active,true);
console.log('PASS: ordinary preference edits cannot disable background notifications.');

 
// Regression: a legacy/default false record must not override a saved active
// background subscription. Actual explicit off remains authoritative.
const h=fixture(new Map([[key,JSON.stringify({enabled:false,explicitlyDisabled:false,gust:true,gustKmh:42})],['parknacross:background-alerts:v1',JSON.stringify({active:true,token:'owned-token'})]]));
h.context.setTimeout=c.context.setTimeout;
h.context.navigator.serviceWorker={ready:Promise.resolve({pushManager:{getSubscription:async()=>sub}})};
h.context.fetch=async()=>({ok:true,json:async()=>({active:true,preferences:{rainStart:true,gustKmh:50}})});
assert.equal(h.window.PWAlerts.loadSettings().enabled,true,'saved background consent restores legacy false before network verification');
vm.runInContext(background,h.context);
await h.window.PWBackgroundAlerts.reconcile();
assert.equal(JSON.parse(h.store.get(key)).enabled,true,'verified consent is repaired in persistent settings');
assert.equal(h.window.PWAlerts.loadSettings().gustKmh,42,'locally selected thresholds are preserved');
assert.equal(h.window.PWAlerts.loadSettings().rainStart,true,'missing preferences are recovered from the subscription');
h.window.PWAlerts.saveSettings({enabled:false});
await h.window.PWBackgroundAlerts.reconcile();
assert.equal(h.window.PWAlerts.loadSettings().enabled,false,'explicit off is not silently overridden');
assert.equal(h.window.PWAlerts.loadSettings().explicitlyDisabled,true);
console.log('PASS: stale false records recover from active background consent; explicit off remains durable.');

 
// Exercise the real storage adapter, rather than only a Map-backed preferences
// fixture. The IndexedDB mock completes reads asynchronously as browsers do.
const storageSource=fs.readFileSync(new URL('../notification-storage.js',import.meta.url),'utf8');
const bgKey='parknacross:background-alerts:v1';
async function storageFixture(localMap,backupMap,{blockWrites=false}={}){
 const window={addEventListener(){},dispatchEvent(){},indexedDB:{open(){
  const req={};Promise.resolve().then(()=>{req.result={
   objectStoreNames:{contains:()=>true},close(){},transaction(){return {objectStore(){return {
    get(k){const read={};Promise.resolve().then(()=>{read.result=backupMap.get(k);read.onsuccess?.();});return read;},
    put(v,k){backupMap.set(k,v);}
   };}};}
  };req.onsuccess?.();});return req;
 }}};
 const localStorage={getItem:k=>localMap.get(k)??null,setItem:(k,v)=>{if(blockWrites)throw Error('local write blocked');localMap.set(k,v);}};
 const context={window,localStorage,Event:class{constructor(type){this.type=type;}},Date,JSON,Map,Set,Promise,Number,Math};
 vm.createContext(context);vm.runInContext(storageSource,context);
 await window.PWNotificationStorage.ready;
 return window.PWNotificationStorage;
}
const oldOn=JSON.stringify({enabled:true,explicitlyDisabled:false,rainStart:true,__pwConsentAt:100,__pwSavedAt:100});
const oldOff=JSON.stringify({enabled:false,explicitlyDisabled:true,__pwConsentAt:50,__pwSavedAt:50});
const l=new Map([[key,oldOff]]),backup=new Map([[key,oldOn]]);
let adapter=await storageFixture(l,backup);
assert.equal(JSON.parse(adapter.getItem(key)).enabled,true,'a stale explicit off cannot overwrite a newer enable');
assert.equal(JSON.parse(l.get(key)).enabled,true,'restored consent is repaired in local storage');
adapter=await storageFixture(l,backup,{blockWrites:true});
adapter.setItem(key,JSON.stringify({enabled:false,explicitlyDisabled:true}));
assert.equal(JSON.parse(adapter.getItem(key)).enabled,false,'a failed local write cannot mask newer in-memory explicit off');
adapter=await storageFixture(l,backup);
assert.equal(JSON.parse(adapter.getItem(key)).enabled,false,'explicit off survives reload from IndexedDB');
adapter.setItem(key,JSON.stringify({enabled:true,explicitlyDisabled:false,rainStart:true}));
await new Promise(r=>setImmediate(r)); // IndexedDB read-before-write is asynchronous.
const newOn=backup.get(key);l.set(key,oldOff);
adapter=await storageFixture(l,backup);
assert.equal(adapter.getItem(key),newOn,'a subsequent stale local opt-out cannot undo a new opt-in');
const bgBackup=new Map([[bgKey,JSON.stringify({active:true,token:'preserved',__pwSavedAt:100})]]);
const bgLocal=new Map();
adapter=await storageFixture(bgLocal,bgBackup);
assert.equal(JSON.parse(adapter.getItem(bgKey)).token,'preserved');
adapter.setItem(bgKey,JSON.stringify(null));
bgLocal.delete(bgKey);
adapter=await storageFixture(bgLocal,bgBackup);
assert.equal(JSON.parse(adapter.getItem(bgKey)).active,false,'explicit background off is retained as a versioned tombstone');
assert.equal(requests.find(r=>r.action==='save').preferences.enabled,true,'the first background registration must send enabled consent');
console.log('PASS: actual storage adapter recovers newest consent, handles failed writes, and retains explicit background opt-outs.');

// Migration of old unversioned preferences must respect the local decision
// in both directions. An old default false alone is not an explicit opt-out.
for(const [localChoice,backupChoice,expected] of [
 [{enabled:true},{enabled:false,explicitlyDisabled:true},true],
 [{enabled:false,explicitlyDisabled:true},{enabled:true},false],
 [{enabled:false},{enabled:true},true]
]){
 const legacy=await storageFixture(new Map([[key,JSON.stringify(localChoice)]]),new Map([[key,JSON.stringify(backupChoice)]]));
 assert.equal(JSON.parse(legacy.getItem(key)).enabled,expected,'legacy migration respects actual local consent');
}
console.log('PASS: migration of legacy consent preserves explicit local choices in either direction.');

 // Regression: a second tap cannot turn newly enabled alerts off without a
 // separate confirmed opt-out, and a stale rendered label cannot flip consent.
 const tap=fixture();
 await tap.get('alertsEnableButton').fire('click');
 await tap.get('alertsEnableButton').fire('click');
 assert.equal(tap.window.PWAlerts.loadSettings().enabled,true);
 tap.window.confirm=()=>true;
 await tap.get('alertsEnableButton').fire('click');
 assert.equal(tap.window.PWAlerts.loadSettings().explicitlyDisabled,true);
 const stale=fixture();
 stale.window.PWAlerts.saveSettings({enabled:true});
 await stale.get('alertsEnableButton').fire('click');
 assert.equal(stale.window.PWAlerts.loadSettings().enabled,true);
 console.log('PASS: repeated taps and stale enable labels cannot cause an accidental opt-out; confirmed off remains available.');

// A live app must restore a deleted local record without changing consent,
// including when no background subscription has been enabled.
const resumeLocal=new Map([[key,oldOn]]),resumeBackup=new Map([[key,oldOn]]);
const resumeAdapter=await storageFixture(resumeLocal,resumeBackup);
resumeLocal.delete(key);
await resumeAdapter.verify();
assert.equal(resumeLocal.get(key),oldOn,'foreground recovery restores the missing local record');
assert.equal(resumeAdapter.diagnostics().indexedRecord,'matches saved choice');
assert.equal(resumeAdapter.diagnostics().cacheRecord,'unavailable');
assert.equal(resumeAdapter.diagnostics().background,false,'foreground recovery does not opt into push');
resumeBackup.delete(key);
await resumeAdapter.verify();
assert.equal(resumeAdapter.diagnostics().indexedRecord,'missing','an available database is not proof of a stored backup');
await new Promise(r=>setImmediate(r));
await resumeAdapter.verify();
assert.equal(resumeAdapter.diagnostics().indexedRecord,'matches saved choice','the missing backup is repaired');
const explicitOff=JSON.stringify({enabled:false,explicitlyDisabled:true,__pwConsentAt:200,__pwSavedAt:200});
resumeBackup.set(key,explicitOff);
await resumeAdapter.verify();
assert.equal(JSON.parse(resumeLocal.get(key)).explicitlyDisabled,true,'newer explicit opt-out wins during recovery');
console.log('PASS: foreground recovery repairs missing records, verifies backup contents, and respects newer explicit off.');
