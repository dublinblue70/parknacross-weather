import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import assert from 'node:assert/strict';
const source=fs.readFileSync(new URL('../_worker/worker.mjs',import.meta.url),'utf8');
const start=source.indexOf('function klimaPathValid(');
assert.ok(start>0);
const writes=[],requests=[];
let status=201, previous=0, responseBody=null, customBody=null;
const ctx={URLSearchParams,Date,AbortSignal,TextDecoder,TextEncoder,crypto:webcrypto,setTimeout,clearTimeout,console,usableNumber:v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v)),readSecret:async v=>v||'',readMetaMap:async()=>({network_klima_accepted_epoch_v1:previous}),writeMeta:async(e,data)=>writes.push(data),fetch:async(url,options)=>{requests.push({url,options});return {status,ok:status>=200&&status<300,body:customBody??(responseBody===null?null:new Response(responseBody).body)};}};
const api=vm.runInNewContext(source.slice(start)+'\n({klimaPathValid,klimaTokenLength,klimaTransport,klimaTransportConfig,klimaErrorDetails,klimaSyntheticPasskey,klimaParameters,publishKlima,scheduleKlimaFromGateway})',ctx);
const epoch=Math.floor(Date.now()/1000);
const packet={tempf:50,humidity:85,windspeedmph:12,dailyrainin:0,piezo_daily_mm:99,yearlyrainin:5,PASSKEY:'private',tempinf:60,MAC:'private',soilmoisture1:20};
assert.equal(api.klimaPathValid('/api/eco/test_123'),true);
assert.equal(api.klimaTokenLength('/api/eco/test_123'),8);
const wrongHex='/api/eco/'+'A'.repeat(32);
assert.equal(api.klimaTokenLength(wrongHex),32);
assert.equal(api.klimaPathValid(wrongHex),false);
assert.equal(api.klimaPathValid('/api/eco/short'),false);
assert.equal(api.klimaPathValid('/api/eco/toolong99'),false);
assert.equal(api.klimaTokenLength('https://ingest.klimaweather.app/api/eco/test_123'),null);
for(const path of ['https://evil.test','/api/eco/test?x=1','/api/eco/../test',''])assert.equal(api.klimaPathValid(path),false);
const synthetic=await api.klimaSyntheticPasskey('/api/eco/test_123');
assert.match(synthetic,/^[0-9A-F]{32}$/);
assert.equal(await api.klimaSyntheticPasskey('/api/eco/test_123'),synthetic);
assert.notEqual(await api.klimaSyntheticPasskey('/api/eco/other456'),synthetic);
await assert.rejects(api.klimaSyntheticPasskey('invalid'));
const p=api.klimaParameters(packet,epoch);
assert.equal(p.get('dateutc'),new Date(epoch*1000).toISOString().slice(0,19).replace('T',' '));
assert.equal(p.get('tempf'),'50');assert.equal(p.get('dailyrainin'),'0');assert.equal(p.get('rainratein'),null);
for(const key of ['PASSKEY','MAC','tempinf','soilmoisture1','piezo_daily_mm'])assert.equal(p.has(key),false);
await api.publishKlima({},packet,epoch);assert.equal(requests.length,0);
await api.publishKlima({KLIMA_UPLOAD_PATH:wrongHex},packet,epoch);assert.equal(requests.length,0);
await api.publishKlima({KLIMA_UPLOAD_PATH:'/api/eco/test_123'},packet,epoch-600);assert.equal(requests.length,0);
await api.publishKlima({KLIMA_UPLOAD_PATH:'/api/eco/test_123'},packet,epoch);
assert.equal(requests[0].url,'https://ingest.klimaweather.app/api/eco/test_123');assert.equal(requests[0].options.redirect,'manual');
assert.equal(new URLSearchParams(requests[0].options.body).get('PASSKEY'),synthetic);
assert.equal(new URLSearchParams(requests[0].options.body).get('dateutc'),new Date(epoch*1000).toISOString().slice(0,19).replace('T',' '));
assert.equal(requests[0].options.headers['Content-Type'],'application/x-www-form-urlencoded');
assert.equal(JSON.parse(writes.at(-1).network_klima_status_v1).state,'accepted_not_display_verified');
assert.equal(writes.at(-1).network_klima_accepted_epoch_v1,epoch);
assert.equal(JSON.parse(writes.at(-1).network_klima_status_v1).http_status,201);
assert.equal(JSON.parse(writes.at(-1).network_klima_status_v1).token_length,8);
assert.equal(JSON.parse(writes.at(-2).network_klima_started_v1).token_length,8);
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
// Legacy HTTP opt-in is retired: every setting must use HTTPS.
for(const [value,setting] of [[undefined,"missing"],[false,"disabled"],[" false ","disabled"],["1","invalid"],[{}, "invalid"],["","invalid"],[{get:async()=>{throw Error("binding unavailable");}},"unreadable"]]){
 const env={KLIMA_ALLOW_HTTP:value};assert.equal(await api.klimaTransport(env),"https");assert.equal((await api.klimaTransportConfig(env)).setting,setting);
}
for(const value of [true,"true","TRUE"," true ",{get:async()=>"true"}]){
 const env={KLIMA_ALLOW_HTTP:value};assert.equal(await api.klimaTransport(env),"https");assert.equal((await api.klimaTransportConfig(env)).setting,"retired");
}
assert.match(source,/http_setting:klimaMode.setting/);
for(const code of [204,302,526]){
  const before=requests.length;status=code;
  await api.publishKlima({KLIMA_UPLOAD_PATH:'/api/eco/test_123',KLIMA_ALLOW_HTTP:'true'},packet,epoch);
  assert.equal(requests.length,before+1);
  const req=requests.at(-1),attempt=JSON.parse(writes.at(-1).network_klima_status_v1);
  assert.equal(req.url,'https://ingest.klimaweather.app/api/eco/test_123');
  assert.equal(req.options.redirect,'manual');assert.equal(attempt.transport,'https');assert.equal(attempt.http_status,code);
  assert.equal(attempt.state,code===204?'accepted_not_display_verified':'error');
  const body=new URLSearchParams(req.options.body);
  assert.equal(body.get('PASSKEY'),synthetic);
  assert.notEqual(body.get('PASSKEY'),packet.PASSKEY);
  for(const key of ['MAC','tempinf','soilmoisture1','piezo_daily_mm'])assert.equal(body.has(key),false);
}
status=204;await api.publishKlima({KLIMA_UPLOAD_PATH:'/api/eco/test_123',KLIMA_ALLOW_HTTP:'false'},packet,epoch);
assert.match(requests.at(-1).url,/^https:\/\//);assert.equal(JSON.parse(writes.at(-1).network_klima_status_v1).transport,'https');
const uiSource=fs.readFileSync(new URL('../klima-status.js',import.meta.url),'utf8');
for(const [http_status,reason,pattern] of [[526,'provider_http_error',/certificate validation failed/],[526,'provider_tls_certificate_invalid',/HTTP 526/],[525,'provider_tls_handshake_failed',/secure connection failed/],[401,'authentication_rejected',/rejected the upload credentials/],[503,'provider_http_error',/HTTP 503/]]){
  const el={textContent:''};let ready;
  vm.runInNewContext(uiSource,{document:{getElementById:id=>id==='klimaHealthText'?el:null,addEventListener:(_,fn)=>{ready=fn;}},fetch:async()=>({ok:true,json:async()=>({klima:{configured:true,last_attempt:{state:'error',http_status,reason}}})}),AbortSignal,Date,setInterval:()=>{}});
  ready();await new Promise(r=>setImmediate(r));assert.match(el.textContent,pattern);
}
for(const [last_attempt,pattern] of [[{state:'error',http_status:302,transport:'http'},/HTTP \(unencrypted\).*redirect/],[{state:'accepted_not_display_verified',observation_epoch:epoch,transport:'http'},/HTTP \(unencrypted\).*Connected.*uploads accepted/],[{state:'error',http_status:526,transport:'https'},/Transport changed/]]){
 const el={textContent:''};let ready;
 vm.runInNewContext(uiSource,{document:{getElementById:id=>id==='klimaHealthText'?el:null,addEventListener:(_,fn)=>{ready=fn;}},fetch:async()=>({ok:true,json:async()=>({klima:{configured:true,transport:'http',last_attempt}})}),AbortSignal,Date,setInterval:()=>{}});
 ready();await new Promise(r=>setImmediate(r));assert.match(el.textContent,pattern);
}
// Provider bodies may echo secrets: only fixed categories and approved field names survive.
for(const [body,category,field] of [
 ['Missing required field PASSKEY. Echo /api/eco/test_123: credential-do-not-store','missing_required_field','passkey'],
 ['Invalid dateutc: credential-do-not-store','invalid_field','dateutc'],
 ['The plain HTTP request was sent to HTTPS port','https_required',null],
 ['Unsupported media type','request_format',null],
 ['Bad Request','generic_bad_request',null],
 ['credential-do-not-store','unclassified',null]
]){
 status=400;responseBody=body;
 await api.publishKlima({KLIMA_UPLOAD_PATH:'/api/eco/test_123',KLIMA_ALLOW_HTTP:'true'},packet,epoch);
 const last=writes.at(-1),a=JSON.parse(last.network_klima_status_v1);
 assert.equal(a.error_details.category,category);
 if(field)assert.ok(a.error_details.mentioned_fields.includes(field));
 assert.ok(a.sent_fields.includes('tempf'));assert.ok(a.sent_fields.includes('PASSKEY'));
 assert.ok(!JSON.stringify(last).includes(synthetic));
 assert.equal(a.state,'error');assert.equal(last.network_klima_accepted_epoch_v1,undefined);
 assert.ok(!JSON.stringify(last).includes('credential-do-not-store'));
}
// The HTTP checkpoint must be written before the first body read.
status=400;responseBody=null;
let readStarted=false;
customBody={getReader:()=>({read:async()=>{
 readStarted=true;
 const a=JSON.parse(writes.at(-1).network_klima_status_v1);
 assert.equal(a.http_status,400);assert.equal(a.error_details.category,'body_pending');
 assert.equal(a.relay_version,'20261211-klima-token-v5');
 return {done:true};
},cancel:async()=>{}})};
const beforeCheckpoint=writes.length;
await api.publishKlima({KLIMA_UPLOAD_PATH:'/api/eco/test_123'},packet,epoch);
assert.ok(readStarted);
assert.ok(writes[beforeCheckpoint].network_klima_started_v1);
assert.equal(JSON.parse(writes[beforeCheckpoint].network_klima_started_v1).relay_version,'20261211-klima-token-v5');
assert.equal(JSON.parse(writes.at(-1).network_klima_status_v1).http_status,400);
customBody=null;
const stalled={body:{getReader:()=>({read:()=>new Promise(()=>{}),cancel:()=>new Promise(()=>{})})}};
assert.equal((await api.klimaErrorDetails(stalled,AbortSignal.timeout(10000),20)).category,'body_read_timeout');
assert.equal((await api.klimaErrorDetails({body:{getReader:()=>{throw Error('locked');}}},AbortSignal.timeout(10000))).category,'body_unavailable');
assert.match(source,/relay_version:klimaRelayVersion\(\),last_started:decode/);
const bounded=await api.klimaErrorDetails(new Response('Bad request '+ 'x'.repeat(10000)),AbortSignal.timeout(10000));
assert.equal(bounded.body_bytes,4096);assert.equal(bounded.body_truncated,true);
assert.equal((await api.klimaErrorDetails({},AbortSignal.timeout(10000))).category,'body_unavailable');
assert.equal(JSON.stringify(writes).includes('test_123'),false);
assert.equal(JSON.stringify(writes).includes(synthetic),false);
assert.equal(JSON.stringify(writes).includes('"private"'),false);
assert.equal((source.match(/scheduleKlimaFromGateway\(ctx, env, liveReading, payload, receivedEpoch\);/g)||[]).length,2);
assert.match(source,/klima:\{configured:klimaPathValid\(klimaPath\),token_length:klimaTokenLength\(klimaPath\)/);
console.log('PASS: Klima optional relay, privacy, traditional rain, stale and duplicate handling, provider error and status.');
