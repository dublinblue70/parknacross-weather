import fs from 'node:fs';
import assert from 'node:assert/strict';
const client=fs.readFileSync('alert-recovery.js','utf8'),worker=fs.readFileSync('_worker/worker.mjs','utf8');
const handlerCode=worker.slice(worker.indexOf("const ALERT_BACKUP_TABLE="),worker.indexOf("async function handlePushRequest"));
const normalize=Function(worker.slice(worker.indexOf("function pushPreferences("),worker.indexOf("let pushSchemaDb="))+";return pushPreferences;")();
const rows=new Map(),hashes=new Map();
const hash=async s=>{if(!hashes.has(s))hashes.set(s,'opaque-hash-'+hashes.size);return hashes.get(s);};
const db={prepare(sql){let args=[];const stmt={bind(...v){args=v;return stmt;},async first(){return rows.get(args[0])||null;},async run(){
 const changes=n=>({meta:{changes:n}});
 if(sql.startsWith('CREATE TABLE'))return changes(0);
 if(sql.startsWith('INSERT OR IGNORE')){const [id,preferences,updated_epoch,history]=args;if(rows.has(id))return changes(0);rows.set(id,{preferences,revision:1,updated_epoch,history});return changes(1);}
 if(sql.includes('SET last_read_epoch=')){const [last_read_epoch,id]=args;if(rows.has(id))rows.get(id).last_read_epoch=last_read_epoch;return changes(1);}
 if(sql.startsWith('UPDATE')){const [preferences,updated_epoch,history,id,rev]=args,r=rows.get(id);if(!r||r.revision!==rev)return changes(0);rows.set(id,{...r,preferences,updated_epoch,history,revision:rev+1});return changes(1);}
 if(sql.startsWith('DELETE')){const [id,rev]=args;if(rows.get(id)?.revision!==rev)return changes(0);rows.delete(id);return changes(1);}
 throw Error('Unexpected SQL '+sql);
 }};return stmt;}};
const json=(data,status=200,headers={})=>({status,ok:status>=200&&status<300,headers,json:async()=>data});
const handler=Function('json','pushHash','pushPreferences','requestRateLimited','rateLimitedResponse',handlerCode+';return handleAlertPreferenceBackup;')(json,hash,normalize,()=>false,()=>json({},429));
const code='A'.repeat(43),other='B'.repeat(43);
async function request(code,body,origin='https://parknacrossweather.ie'){
 const h={Authorization:'Bearer '+code,Origin:origin};
 return handler({method:'POST',headers:{get:k=>h[k]||null},text:async()=>JSON.stringify(body)},{DB:db});
}
const p={enabled:true,explicitlyDisabled:false,rainStart:true,gust:true,gustKmh:35,lightningKm:25,privateToken:'must-not-store'};
assert.equal((await request(code,{action:'create',preferences:p},'https://example.com')).status,403);
assert.equal((await request('bad',{action:'read'})).status,401);
assert.equal((await request(code,{action:'create',preferences:{enabled:false,explicitlyDisabled:false}})).status,400);
const created=await request(code,{action:'create',preferences:p});assert.equal(created.status,201);
const initial=await created.json();assert.equal(initial.revision,1);assert.equal(initial.preferences.gustKmh,35);assert.equal(initial.preferences.privateToken,undefined);
assert.equal((await request(other,{action:'read'})).status,404);
assert.equal((await request(code,{action:'create',preferences:p})).status,409);
const off={...p,enabled:false,explicitlyDisabled:true};
assert.equal((await request(code,{action:'update',revision:1,preferences:off})).status,200);
assert.equal((await request(code,{action:'update',revision:1,preferences:p})).status,409);
const saved=await (await request(code,{action:'read'})).json();assert.equal(saved.preferences.enabled,false);assert.equal(saved.revision,2);assert.equal(saved.history.length,2);
assert.equal((await request(code,{action:'delete',revision:1})).status,409);
assert.equal((await request(code,{action:'delete',revision:2})).status,200);
assert.equal((await request(code,{action:'read'})).status,404);
console.log('PASS: authenticated D1 recovery route, explicit consent, field allowlist, revision conflicts, off choice and deletion');
const key='parknacross.alerts.settings.v1',credential='parknacross.alerts.recovery.v1';
let stamp=100;
const defaults={enabled:false,explicitlyDisabled:false,rainStart:false,gust:false,frost:false,heavyRain:false,lightningKm:0,gustKmh:50,heavyRainRate:10,freezingC:0,quietEnabled:false,quietStart:22,quietEnd:7};
async function boot(map=new Map()){
 const listeners={},nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{disabled:false,textContent:'',addEventListener(){}});return nodes.get(id);};
 let entered=code,networkCalls=0,localWrites=0;
 const localStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
 const window={addEventListener:(name,f)=>(listeners[name]??=[]).push(f),confirm:()=>true,prompt:()=>entered,PWNotificationStorage:{ready:Promise.resolve(),getItem:k=>localStorage.getItem(k),flush:async()=>{},verify:async()=>{}},PWAlerts:{
  loadSettings:()=>({...defaults,...JSON.parse(localStorage.getItem(key)||'{}')}),
  saveSettings(changes){localWrites++;const v={...this.loadSettings(),...changes,__pwSavedAt:++stamp};localStorage.setItem(key,JSON.stringify(v));for(const f of listeners['parknacross:alert-settings']||[])f({detail:{changes}});return true;},refreshUI(){}
 }};
 const document={hidden:false,readyState:'complete',getElementById:node,addEventListener(){}};
 const fetch=async(url,opt)=>{networkCalls++;return request(opt.headers.Authorization.slice(7),JSON.parse(opt.body));};
 Function('window','document','localStorage','navigator','crypto','btoa','fetch','AbortSignal',client)(window,document,localStorage,{}, {getRandomValues:a=>a},()=>code+'=',fetch,{timeout:()=>undefined});
 await Promise.resolve();await Promise.resolve();
 return {window,map,node,get calls(){return networkCalls},get writes(){return localWrites},enter:v=>entered=v};
}
let f=await boot();f.window.PWAlerts.saveSettings({...defaults,enabled:true,gust:true,gustKmh:35,lightningKm:25});
await f.window.PWAlertRecovery.create();
assert.equal(JSON.parse(f.map.get(credential)).revision,1);
const oldRaw=f.map.get(key);
f.window.PWAlerts.saveSettings({gustKmh:45});await f.window.PWAlertRecovery.sync();
assert.equal((await (await request(code,{action:'read'})).json()).preferences.gustKmh,45);
f.map.set(key,oldRaw);const calls=f.calls;await f.window.PWAlertRecovery.sync();assert.equal(f.calls,calls,'stale browser choice must not overwrite backup');
f.map.clear();f=await boot(f.map);assert.equal(f.writes,0,'complete storage loss never enables by itself');
await f.window.PWAlertRecovery.restore();assert.equal(f.window.PWAlerts.loadSettings().enabled,true);assert.equal(f.window.PWAlerts.loadSettings().gustKmh,45);
f.window.PWAlerts.saveSettings({enabled:false,explicitlyDisabled:true});await f.window.PWAlertRecovery.sync();
assert.equal((await (await request(code,{action:'read'})).json()).preferences.explicitlyDisabled,true);
f.map.clear();f=await boot(f.map);await f.window.PWAlertRecovery.restore();
assert.equal(f.window.PWAlerts.loadSettings().enabled,false);assert.equal(f.window.PWAlerts.loadSettings().explicitlyDisabled,true);
await f.window.PWAlertRecovery.remove();assert.equal(f.map.has(credential),false);assert.equal((await request(code,{action:'read'})).status,404);
console.log('PASS: create, sync, stale revision, complete storage loss, explicit recovery, opt-out and deletion');

 // An existing push endpoint alone is insufficient to recover its management token.
const pushSource=worker.slice(worker.indexOf('async function handlePushRequest('),worker.indexOf('function backgroundWeatherEvents('));
const auth='a'.repeat(22),publicKey='b'.repeat(87),endpoint='https://fcm.googleapis.com/fcm/send/fixture';
const pushRow={auth,p256dh:publicKey,token_hash:await hash('old-management-token'),preferences:JSON.stringify(normalize(p)),state:'{}'};
const pushDb={prepare(sql){let values=[];const stmt={bind(...v){values=v;return stmt;},async first(){return {...pushRow};},async run(){if(sql.includes('SET token_hash=')){if(values[2]!==pushRow.token_hash)return {meta:{changes:0}};pushRow.token_hash=values[0];return {meta:{changes:1}};}throw Error('Unexpected push write');}};return stmt;}};
const pushHandler=Function('json','pushHash','pushEndpointAllowed','ensurePushSchema','requestRateLimited','rateLimitedResponse','pushBase64','crypto','PUSH_TABLE',pushSource+';return handlePushRequest;')(json,hash,()=>true,async()=>{},()=>false,()=>json({},429),()=>('r'.repeat(43)),{getRandomValues:a=>a},'weather_push_subscriptions_v1');
const pushRequest=(keys,action='recover',token='')=>pushHandler({method:'POST',headers:{get:k=>k==='Origin'?'https://parknacrossweather.ie':k==='Authorization'&&token?'Bearer '+token:null},text:async()=>JSON.stringify({action,subscription:{endpoint,keys}})},{DB:pushDb},{pathname:'/push/subscription'});
assert.equal((await pushRequest({})).status,401);
assert.equal((await pushRequest({auth:'wrong',p256dh:publicKey})).status,401);
const restoredPush=await (await pushRequest({auth,p256dh:publicKey})).json();
assert.equal(restoredPush.active,true);assert.equal(restoredPush.preferences.gustKmh,35);
assert.equal((await pushRequest({auth,p256dh:publicKey},'status','old-management-token')).status,401);
assert.equal((await pushRequest({auth,p256dh:publicKey},'status',restoredPush.management_token)).status,200);
console.log('PASS: existing push recovery requires both browser keys and rotates the management token without registering another endpoint');
