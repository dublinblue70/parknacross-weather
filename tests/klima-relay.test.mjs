import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync(new URL('../_worker/worker.mjs',import.meta.url),'utf8');
const start=source.indexOf('function klimaPathValid(');
assert.ok(start>0);
const writes=[],requests=[];
let status=204, previous=0;
const ctx={URLSearchParams,Date,AbortSignal,console,usableNumber:v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v)),readSecret:async v=>v||'',readMetaMap:async()=>({network_klima_accepted_epoch_v1:previous}),writeMeta:async(e,data)=>writes.push(data),fetch:async(url,options)=>{requests.push({url,options});return {status,ok:status>=200&&status<300};}};
const api=vm.runInNewContext(source.slice(start)+'\n({klimaPathValid,klimaParameters,publishKlima,scheduleKlimaFromGateway})',ctx);
const epoch=Math.floor(Date.now()/1000);
const packet={tempf:50,humidity:85,windspeedmph:12,dailyrainin:0,piezo_daily_mm:99,yearlyrainin:5,PASSKEY:'private',tempinf:60,MAC:'private',soilmoisture1:20};
assert.equal(api.klimaPathValid('/api/eco/test_123'),true);
for(const path of ['https://evil.test','/api/eco/test?x=1','/api/eco/../test',''])assert.equal(api.klimaPathValid(path),false);
const p=api.klimaParameters(packet,epoch);
assert.equal(p.get('tempf'),'50');assert.equal(p.get('dailyrainin'),'0');assert.equal(p.get('rainratein'),null);
for(const key of ['PASSKEY','MAC','tempinf','soilmoisture1','piezo_daily_mm'])assert.equal(p.has(key),false);
await api.publishKlima({},packet,epoch);assert.equal(requests.length,0);
await api.publishKlima({KLIMA_UPLOAD_PATH:'/api/eco/test_123'},packet,epoch-600);assert.equal(requests.length,0);
await api.publishKlima({KLIMA_UPLOAD_PATH:'/api/eco/test_123'},packet,epoch);
assert.equal(requests[0].url,'https://ingest.klimaweather.app/api/eco/test_123');assert.equal(requests[0].options.redirect,'manual');
assert.equal(JSON.parse(writes[0].network_klima_status_v1).state,'accepted_not_display_verified');
assert.equal(writes[0].network_klima_accepted_epoch_v1,epoch);
previous=epoch;await api.publishKlima({KLIMA_UPLOAD_PATH:'/api/eco/test_123'},packet,epoch);assert.equal(requests.length,1);
previous=0;status=401;await api.publishKlima({KLIMA_UPLOAD_PATH:'/api/eco/test_123'},packet,epoch);assert.equal(JSON.parse(writes.at(-1).network_klima_status_v1).reason,'authentication_rejected');
assert.equal(writes.at(-1).network_klima_accepted_epoch_v1,undefined);
for(const [code,reason] of [[526,'provider_tls_certificate_invalid'],[525,'provider_tls_handshake_failed'],[302,'redirect_not_followed'],[503,'provider_http_error']]){
  status=code;const before=requests.length;
  await api.publishKlima({KLIMA_UPLOAD_PATH:'/api/eco/test_123'},packet,epoch);
  const last=writes.at(-1), attempt=JSON.parse(last.network_klima_status_v1);
  assert.equal(attempt.state,'error');assert.equal(attempt.http_status,code);assert.equal(attempt.reason,reason);
  assert.equal(last.network_klima_accepted_epoch_v1,undefined);
  assert.equal(requests.length,before+1);assert.match(requests.at(-1).url,/^https:\/\//);assert.equal(requests.at(-1).options.redirect,'manual');
}
const uiSource=fs.readFileSync(new URL('../klima-status.js',import.meta.url),'utf8');
for(const [http_status,reason,pattern] of [[526,'provider_http_error',/certificate validation failed/],[526,'provider_tls_certificate_invalid',/HTTP 526/],[525,'provider_tls_handshake_failed',/secure connection failed/],[401,'authentication_rejected',/rejected the upload credentials/],[503,'provider_http_error',/HTTP 503/]]){
  const el={textContent:''};let ready;
  vm.runInNewContext(uiSource,{document:{getElementById:id=>id==='klimaHealthText'?el:null,addEventListener:(_,fn)=>{ready=fn;}},fetch:async()=>({ok:true,json:async()=>({klima:{configured:true,last_attempt:{state:'error',http_status,reason}}})}),AbortSignal,Date,setInterval:()=>{}});
  ready();await new Promise(r=>setImmediate(r));assert.match(el.textContent,pattern);
}
assert.equal(JSON.stringify(writes).includes('test_123'),false);
assert.equal((source.match(/scheduleKlimaFromGateway\(ctx, env, liveReading, payload, receivedEpoch\);/g)||[]).length,2);
assert.match(source,/klima:\{configured:klimaPathValid/);
console.log('PASS: Klima optional relay, privacy, traditional rain, stale and duplicate handling, provider error and status.');
