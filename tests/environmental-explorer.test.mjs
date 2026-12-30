import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
const read=n=>fs.readFileSync(new URL('../'+n,import.meta.url));
const html=read('flood.html').toString(),project=read('environmental-gis-project.html').toString();
const context={window:{},document:{addEventListener(){}},URL,URLSearchParams,Intl,Date};
for(const n of ['flood-explorer.js','flood-public-archive.js','flood-context.js','flood-environment.js'])vm.runInNewContext(read(n).toString(),context);
const {parseShare,shareUrl,validManifest,events,grids}=context.window.ParknacrossExplorer;
const s=parseShare('?lat=52.64&lng=-6.23&z=15&area=5m-north&layer=slope&base=terrain&refs=envSoil,floodHistory,fieldMapShow,private&q=secret&point=52.641,-6.23&terrain=0&coverage=1&events=erosion');
assert.equal(s.area,'5m-north');assert.equal(s.layer,'slope');assert.equal(s.terrain,false);assert.equal(s.coverage,true);assert.equal(s.zoom,15);assert.equal(s.point.lat,52.641);assert.deepEqual([...s.references],['envSoil','floodHistory']);
const link=shareUrl(s,'https://parknacrossweather.ie/flood.html?private=secret');
assert.doesNotMatch(link,/secret|fieldMapShow|private|gps/);
const restored=parseShare(new URL(link).search);assert.equal(restored.lat,52.64);assert.equal(restored.area,'5m-north');assert.equal(restored.point.lat,52.641);assert.equal(restored.kind,'erosion');assert.equal(restored.coverage,true);
assert.equal(parseShare('?lat=90&lng=-6.23&z=15'),null);
assert.equal(parseShare('?lat=52.64&lng=-6.23&z=999'),null);
assert.equal(parseShare('?lat=52.64&lng=-6.23&z=15&area=bad&layer=catchment&point=99,99').layer,'elevation');
assert.equal(parseShare('?lat=52.64&lng=-6.23&z=15&point=99,99').point,null);
for(const id of ['gisMapStage','gisFullscreen','gisShare','gisReference','gisReferenceStatus','gisCoverageToggle','gisCoverageList','gisIncidentFilter','gisIncidentList','envUseCentre','envCompare','envDailyRange','envDailyCharts','gisPhotoA','gisPhotoB','gisPhotoClear','gisResearchTools','fieldForm','floodRate','cahoreWaterLevel','floodRiverLevel','floodSoil','floodWarningStatus'])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id+' retained exactly once');
assert.match(html,/site-polish\.css\?v=/);
assert.equal((html.match(/data-gis-place="/g)||[]).length,6);
assert.match(html,/id="gisPhotoComparison"/);
assert.match(html,/id="fieldBackupFile"/);
assert.match(html,/id="gisIncludePoint" type="checkbox"/);
assert.doesNotMatch(html,/id="gisIncludePoint"[^>]*checked/);
assert.equal(parseShare('?lat=52.6761&lng=-6.2928&z=14&area=none').terrain,false);
const {places}=context.window.ParknacrossExplorer;
assert.equal(places.gorey.area,'none');assert.equal(places.cahore.area,'none');assert.equal(places.courtown.area,'5m-north');assert.equal(places.ardamine.area,'5m');
const {warningScope,boleanyLatest}=context.window.ParknacrossGISContext;
assert.equal(warningScope({county:'Wexford',source:'https://www.met.ie/Open_Data/json/warning_EI30.json'}),true);
assert.equal(warningScope({county:'Wexford',source:'https://www.met.ie/Open_Data/json/warning_IRELAND.json'}),false);
const now=Date.parse('2026-12-30T12:00:00Z');
const features=[{properties:{station_ref:'11001',sensor_ref:'0001',datetime:'2026-12-30 11:45:00',value:'0.56'}},{properties:{station_ref:'11061',sensor_ref:'0001',datetime:'2026-12-30 11:50:00',value:'2.0'}},{properties:{station_ref:'11001',sensor_ref:'0002',datetime:'2026-12-30 11:50:00',value:'3.0'}}];
assert.equal(boleanyLatest({features},now).length,1);assert.equal(boleanyLatest({features},now)[0].v,.56);
const {extentFor}=context.window.ParknacrossEnvironment;for(const p of [places.gorey,places.cahore]){const e=extentFor(p.lat,p.lng);assert.ok(e[0]<p.lng&&e[2]>p.lng&&e[1]<p.lat&&e[3]>p.lat);}
assert.equal(extentFor(45,0),null);
assert.equal((html.match(/<input\b[^>]*type="file"/g)||[]).length,3,'Only local photos and encrypted survey backups may use file inputs');
assert.doesNotMatch(html,/class="terrain-workbench"[^>]*\bopen\b/);
assert.match(project,/Courtown north/);assert.match(project,/Poulshone south/);
assert.equal(new Set(events.map(e=>e.id)).size,events.length);
assert.ok(events.every(e=>e.url.startsWith('https://')&&e.precision&&e.dateLabel&&e.description));
assert.deepEqual([...new Set(events.map(e=>e.type))].sort(),['drainage','erosion','flood']);
assert.match(events.find(e=>e.type==='drainage').description,/not a current road-drain fault/);
// Historical daily rainfall, different water gauge datums and missing days.
const {series}=context.window.ParknacrossEnvironmentalArchive;
const days=['2026-12-01','2026-12-02','2026-12-03'];
const rows=[{sampled_at:'2026-12-02T15:00:00Z',station_day:'2026-12-01',daily_status:'observed',daily_rain_mm:0,cahore:{status:'observed',observed_at:'2026-12-02T14:00:00Z',water_level_m:1.5},boleany:{status:'observed',observed_at:'2026-12-02T14:30:00Z',water_level_m:.5}},{sampled_at:'2026-12-04T15:00:00Z',station_day:'2026-12-03',daily_status:'unavailable',daily_rain_mm:4,cahore:{status:'unavailable',water_level_m:2}}];
assert.deepEqual([...series(rows,days,'rain')].map(x=>x.value),[0,null,null]);
assert.deepEqual([...series(rows,days,'cahore')].map(x=>x.value),[null,1.5,null]);
assert.deepEqual([...series(rows,days,'boleany')].map(x=>x.value),[null,.5,null]);
const review=JSON.parse(read('terrain-extension-review.json'));
for(const g of grids){
 const m=JSON.parse(read('terrain/'+g.file));assert.ok(validManifest(m),g.file);assert.equal(m.footprint_wgs84.length,5);assert.deepEqual(m.footprint_wgs84[0],m.footprint_wgs84[4]);assert.ok(m.footprint_wgs84.every(([x,y])=>x>=m.bbox_wgs84[0]&&x<=m.bbox_wgs84[2]&&y>=m.bbox_wgs84[1]&&y<=m.bbox_wgs84[3]));
 if(!['5m-north','5m-south'].includes(g.key))continue;
 const expected=review.tiles[g.key==='5m-north'?'courtown-north':'poulshone-south'];
 assert.equal(m.layers.elevation.sha256,expected.elevation_sha256);
 assert.equal(m.valid_cells,expected.valid_cells);
 const n=m.width*m.height,arrays={};
 for(const k of ['elevation','slope','depression','accumulation']){
  const p=m.layers[k],buf=read('terrain/'+p.file);
  assert.equal(buf.length,n*4);assert.equal(createHash('sha256').update(buf).digest('hex'),p.sha256);arrays[k]=buf;
 }
 let count=0;
 for(let i=0;i<n;i++){
  const [z,s,d,a]=['elevation','slope','depression','accumulation'].map(k=>arrays[k].readFloatLE(i*4));
  if(Number.isFinite(z)){count++;assert.ok(z>=-100&&z<=1500&&Number.isFinite(d)&&d>=0&&Number.isFinite(a)&&a>=m.dx*m.dy*.999);}
  else assert.ok(![s,d,a].some(Number.isFinite));
  if(Number.isFinite(s))assert.ok(s>=0&&s<=90);
 }
 assert.equal(count,m.valid_cells);
}
console.log('PASS: Explorer controls, confirmed source records, share privacy/roundtrip, date-aligned archive gaps, and both reviewed extension packages.');
const workerContext={self:{postMessage:r=>workerContext.result=r},importScripts:()=>vm.runInContext(read('flood-terrain-core.js').toString(),workerContext),Float64Array,Float32Array,Int32Array,Uint8Array,Math,Number,Array};
vm.createContext(workerContext);
vm.runInContext(read('flood-terrain-worker.js').toString(),workerContext);
workerContext.self.onmessage({data:{id:1,source:{w:3,h:3,x:715000,y:658000,dx:5,dy:5,z:Float64Array.from([9,8,7,8,7,6,7,6,5])},outlet:8}});
assert.equal(workerContext.result.id,1);assert.ok(workerContext.result.catchment.area>0);
console.log('PASS: background routing worker computes upstream cells');

const settings=parseShare('?lat=52.64&lng=-6.23&z=15&area=5m-north&layer=surface&slope=5&depth=.25&minarea=50000&opacity=30&landyear=2018');
const settings2=parseShare(new URL(shareUrl(settings,'https://parknacrossweather.ie/flood.html')).search);
assert.equal(settings2.thresholds.slope,'5');
assert.equal(settings2.thresholds.depth,'.25');
assert.equal(settings2.thresholds.area,'50000');
assert.equal(settings2.opacity,30);
assert.equal(settings2.landYear,'2018');
const invalidSettings=parseShare('?lat=52.64&lng=-6.23&z=15&slope=999&depth=-1&minarea=oops&opacity=-1&landyear=2099');
assert.equal(invalidSettings.thresholds.slope,'2');
assert.equal(invalidSettings.thresholds.depth,'.1');
assert.equal(invalidSettings.thresholds.area,'10000');
assert.equal(invalidSettings.opacity,85);
assert.equal(parseShare('?lat=52.64&lng=-6.23&z=15&opacity=10').opacity,10);
assert.equal(parseShare('?lat=52.64&lng=-6.23&z=15&opacity=0').opacity,85);
assert.equal(invalidSettings.landYear,'2024');
assert.equal(context.window.ParknacrossEnvironment.classLabel('112',''),'112 · Discontinuous urban fabric');
assert.match(html,/id="envLandYear"/);
const integrity=createHash('sha256').update(read('vendor/proj4-2.15.0.js')).digest('base64');
assert.ok(html.includes('sha256-'+integrity),'Local projection library matches its SRI');
const recovered={sampled_at:'2026-12-30T19:00:00Z',archive_day:'2026-12-03',record_kind:'recovered_rainfall_only',station_day:'2026-12-03',daily_status:'observed',daily_rain_mm:1.4,cahore:{status:'unavailable'},boleany:{status:'unavailable'}};
assert.deepEqual([...series([recovered],days,'rain')].map(x=>x.value),[null,null,1.4]);
assert.deepEqual([...series([recovered],days,'cahore')].map(x=>x.value),[null,null,null]);
console.log('PASS: threshold/edition sharing, CORINE label, local projection integrity, and recovered rainfall-only archive.');
