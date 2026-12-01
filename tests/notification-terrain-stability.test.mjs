import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const source=fs.readFileSync('notification-storage.js','utf8');
const key='parknacross.alerts.settings.v1',bg='parknacross:background-alerts:v1',cache=new Map();
const caches={open:async()=>({match:async u=>cache.has(u)?new Response(cache.get(u)):undefined,put:async(u,r)=>cache.set(u,await r.text())})};
function boot(primary=new Map()){
 const window={caches,addEventListener(){},dispatchEvent(){}};
 vm.runInNewContext(source,{window,caches,localStorage:{getItem:k=>primary.get(k)??null,setItem:(k,v)=>primary.set(k,v)},location:{origin:'https://parknacrossweather.ie'},URL,Response,Event});
 return window.PWNotificationStorage;
}
const settle=async()=>{for(let i=0;i<30;i++)await new Promise(r=>setImmediate(r));};
let store=boot();await store.ready;
store.setItem(key,JSON.stringify({enabled:true,explicitlyDisabled:false,rainStart:true,gustKmh:65}));
store.setItem(bg,JSON.stringify({active:true,token:'fixture'}));await settle();
store=boot();await store.ready;
assert.equal(JSON.parse(store.getItem(key)).enabled,true);
assert.equal(JSON.parse(store.getItem(key)).gustKmh,65);
assert.equal(JSON.parse(store.getItem(bg)).active,true);
assert.equal(store.diagnostics().restored,true);
assert.ok(!JSON.stringify(store.diagnostics()).includes('fixture'));
store.setItem(key,JSON.stringify({enabled:false,explicitlyDisabled:true}));await settle();
store=boot(new Map([[key,JSON.stringify({enabled:false,explicitlyDisabled:false,__pwSavedAt:9999999999999,__pwConsentAt:9999999999999})]]));await store.ready;
assert.equal(JSON.parse(store.getItem(key)).explicitlyDisabled,true);
const sw=fs.readFileSync('service-worker.js','utf8');
assert.match(sw,/key\.startsWith\("parknacross-"\)/);
assert.match(source,/pw-notification-preferences-v1/);
for(const file of ['manifest.json','manifest-5m.json']){
 const m=JSON.parse(fs.readFileSync('terrain/'+file,'utf8')),n=m.width*m.height,arrays={};
 assert.equal(m.review.approved,true);
 for(const k of ['elevation','slope','depression','accumulation']){
  const p=m.layers[k],buf=fs.readFileSync('terrain/'+p.file);
  assert.equal(buf.length,n*4);assert.equal(p.bytes,buf.length);assert.equal(createHash('sha256').update(buf).digest('hex'),p.sha256);
  arrays[k]=buf;
 }
 let count=0;
 for(let i=0;i<n;i++){
  const [z,s,d,a]=['elevation','slope','depression','accumulation'].map(k=>arrays[k].readFloatLE(i*4));
  if(Number.isFinite(z)){count++;assert.ok(z>=-100&&z<=1500&&Number.isFinite(d)&&d>=0&&Number.isFinite(a)&&a>=m.dx*m.dy*.999);}
  else assert.ok(![s,d,a].some(Number.isFinite));
  if(Number.isFinite(s))assert.ok(s>=0&&s<=90);
 }
 assert.equal(count,m.valid_cells);assert.ok(Math.abs(count/n-m.grid_coverage_fraction)<1e-8);
}
console.log('PASS: independent notification recovery, explicit opt-out, privacy-safe diagnostics, both published terrain packages and data masks.');
