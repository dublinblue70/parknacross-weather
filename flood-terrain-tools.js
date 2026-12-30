/* Browser-only numerical terrain tools. User files are never uploaded. */
(()=>{
"use strict";
const $=id=>document.getElementById(id),set=(id,s)=>{if($(id))$(id).textContent=s;};
const core=window.ParknacrossTerrainCore;
const ITM="+proj=tmerc +lat_0=53.5 +lon_0=-8 +k=0.99982 +x_0=600000 +y_0=750000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs";
const coverage="https://gsi.geodata.gov.ie/server/rest/services/Lidar/IE_GSI_LiDAR_Coverage_OPW_IE26_ITM/FeatureServer/3/query";
let map,grid,analysis,overlay,profileLine,first,mode="inspect",request=0,loaded=false,projection,publishedController,activePublishedChoice=null,activeKey=null,activeMetadata=null,renderLookup=null,catchment=null,routing=null,routingWorker=null,routingGrid=null,routingSequence=0;
let lazyState=null,renderToken=0,renderedKey=null,renderMessage="",outletMarker=null,catchmentOutlet=null,catchmentBounds=null,catchmentView=null;
const layerNames={elevation:"Ground elevation",slope:"Slope",depression:"Terrain depressions",accumulation:"Flow accumulation",drainage:"Drainage pathways",concurrence:"Combined terrain indicators",catchment:"Upstream catchment"};
const publishedStatus=s=>{set("terrainPublishedStatus",s);set("terrainPublishedFeedback",s);};
const fmt=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):"No data";
function viewportFraction(bounds){
 if(!map||!bounds)return 0;
 const a=map.latLngToContainerPoint(bounds.getNorthWest()),b=map.latLngToContainerPoint(bounds.getSouthEast()),size=map.getSize();
 const left=Math.max(0,Math.min(a.x,b.x)),right=Math.min(size.x,Math.max(a.x,b.x)),top=Math.max(0,Math.min(a.y,b.y)),bottom=Math.min(size.y,Math.max(a.y,b.y));
 return Math.max(0,right-left)*Math.max(0,bottom-top)/Math.max(1,size.x*size.y);
}
function updateViewportStatus(){
 const n=$("terrainRenderStatus");if(!n)return;
 const visible=loaded&&$("terrainVisible").checked,focused=$("terrainLayer").value==="catchment"&&catchmentBounds,bounds=focused||grid?.dataBounds;
 if($("terrainZoom"))$("terrainZoom").textContent=focused?"Zoom to catchment":"Zoom to terrain";
 n.textContent=renderMessage+(visible&&bounds&&n.dataset.state==="ready"&&viewportFraction(bounds)<.03?" · "+(focused?"Catchment":"Terrain")+" outside or very small in this view. Use the zoom button.":"");
}
function renderStatus(message,state="ready"){renderMessage=message;const n=$("terrainRenderStatus");if(n){n.dataset.state=state;updateViewportStatus();}}
function zoomTerrain(){
 if(!loaded||!grid?.dataBounds)return;
 const focus=$("terrainLayer").value==="catchment"&&catchmentBounds;
 if(focus&&!catchmentView)catchmentView={center:map.getCenter(),zoom:map.getZoom()};
 map.fitBounds(focus||grid.dataBounds,{maxZoom:focus?17:16,padding:focus?[42,42]:[18,18],animate:false});updateViewportStatus();
}
function restoreCatchmentView(){if(catchmentView){const v=catchmentView;catchmentView=null;map.setView(v.center,v.zoom,{animate:false});}}
function upstreamBounds(g,mask){
 let minCol=g.w,minRow=g.h,maxCol=-1,maxRow=-1;
 for(let i=0;i<mask.length;i++)if(Number.isFinite(mask[i])){const col=i%g.w,row=Math.floor(i/g.w);minCol=Math.min(minCol,col);maxCol=Math.max(maxCol,col);minRow=Math.min(minRow,row);maxRow=Math.max(maxRow,row);}
 if(maxCol<0)return null;
 return L.latLngBounds([[g.x+minCol*g.dx,g.y-minRow*g.dy],[g.x+(maxCol+1)*g.dx,g.y-minRow*g.dy],[g.x+minCol*g.dx,g.y-(maxRow+1)*g.dy],[g.x+(maxCol+1)*g.dx,g.y-(maxRow+1)*g.dy]].map(p=>toLL(...p)));
}
function removeOverlay(){if(overlay)overlay.remove();overlay=null;renderedKey=null;if(outletMarker)outletMarker.remove();outletMarker=null;}
function setMode(next){mode=next;$("terrainMode").value=next;clearProfile();if(next==="catchment")set("terrainCatchmentStatus","Tap a covered terrain cell on the map to estimate its in-grid upstream area.");}
function transformer(){return projection||(projection=window.proj4("EPSG:4326",ITM));}
function toXY(ll){return transformer().forward([ll.lng,ll.lat]);}
function toLL(x,y){const [lon,lat]=transformer().inverse([x,y]);return L.latLng(lat,lon);}
function clearProfile(){first=null;if(profileLine)profileLine.remove();profileLine=null;$("terrainProfileChart").replaceChildren();set("terrainProfileNote","Choose profile mode and click two map points.");}
function clear(){
 lazyState?.controller.abort();lazyState=null;renderToken++;catchmentOutlet=null;catchmentBounds=null;catchmentView=null;
 routingWorker?.terminate();routingWorker=null;routingGrid=null;routingSequence++;
 grid=null;analysis=null;loaded=false;activePublishedChoice=null;activeKey=null;activeMetadata=null;renderLookup=null;catchment=null;routing=null;window.dispatchEvent(new CustomEvent("parknacross:gis-catchment",{detail:null}));set("terrainCatchmentStatus","Select an outlet on the map after loading terrain.");removeOverlay();clearProfile();
 for(const id of ["terrainLayer","terrainOpacity","terrainMode","terrainVisible"])$(id).disabled=true;
 $("terrainVisible").checked=false;$("terrainMode").value="inspect";mode="inspect";if($("terrainZoom"))$("terrainZoom").disabled=true;renderStatus("No numerical terrain selected.","idle");
 if($("terrainDownloadRaster"))$("terrainDownloadRaster").disabled=true;
 if($("terrainDataManifest"))$("terrainDataManifest").hidden=true;
 $("terrainRamp").style.background="none";$("terrainScale")?.replaceChildren();set("terrainLegend","No numerical terrain layer loaded.");set("terrainReadout","Click the map to inspect terrain once it has loaded.");
}
async function tiff(file){
 const mod=await import("https://cdn.jsdelivr.net/npm/geotiff@2.1.3/+esm");
 const tif=await mod.fromBlob(file),im=await tif.getImage(),keys=im.getGeoKeys();
 if(Number(keys.ProjectedCSTypeGeoKey)!==2157||Number(keys.GTRasterTypeGeoKey||1)!==1||im.getSamplesPerPixel()!==1)throw Error("Use a single-band pixel-area GeoTIFF in EPSG:2157. Reproject/export in QGIS.");
 const w=im.getWidth(),h=im.getHeight();if(w<3||h<3||w*h>1048576||w>2048||h>2048)throw Error("Crop to at most 1,048,576 cells and 2048 per side in QGIS.");
 const fd=im.getFileDirectory();if(fd.ModelTransformation||fd.ModelTransformationTag)throw Error("Rotated or transformed TIFF: export a north-up raster in QGIS.");
 const [x,y]=im.getOrigin(),[dx,ry]=im.getResolution();if(!(dx>0&&ry<0))throw Error("Use a north-up raster with metre cells.");
 const nodata=im.getGDALNoData(),a=(await im.readRasters({samples:[0]}))[0];
 const z=Float64Array.from(a,n=>Number.isFinite(n)&&n>=-100&&n<=1500&&(nodata===null||n!==nodata)?n:NaN);
 return core.validate({w,h,x,y,dx,dy:-ry,z});
}
function activate(g,a,description,{fit=false,layer="elevation"}={}){
 const corners=[[g.x,g.y],[g.x+g.w*g.dx,g.y],[g.x,g.y-g.h*g.dy],[g.x+g.w*g.dx,g.y-g.h*g.dy]].map(p=>toLL(...p));
 const bounds=L.latLngBounds(corners);
 if(!bounds.intersects(L.latLngBounds([52.35,-6.65],[52.95,-5.95])))throw Error("Raster does not intersect the North Wexford study area.");
 let minCol=g.w,minRow=g.h,maxCol=-1,maxRow=-1;
 for(let i=0;i<g.z.length;i++)if(Number.isFinite(g.z[i])){const col=i%g.w,row=Math.floor(i/g.w);minCol=Math.min(minCol,col);maxCol=Math.max(maxCol,col);minRow=Math.min(minRow,row);maxRow=Math.max(maxRow,row);}
 const dataCorners=maxCol>=0?[[g.x+minCol*g.dx,g.y-minRow*g.dy],[g.x+(maxCol+1)*g.dx,g.y-minRow*g.dy],[g.x+minCol*g.dx,g.y-(maxRow+1)*g.dy],[g.x+(maxCol+1)*g.dx,g.y-(maxRow+1)*g.dy]].map(p=>toLL(...p)):corners;
 grid=g;analysis=a;grid.bounds=bounds;grid.dataBounds=L.latLngBounds(dataCorners);loaded=true;if($("terrainZoom"))$("terrainZoom").disabled=false;
 for(const id of ["terrainLayer","terrainOpacity","terrainMode","terrainVisible"])$(id).disabled=false;
 $("terrainVisible").checked=true;
 $("terrainLayer").value=layer;$("terrainMode").value="inspect";mode="inspect";
 set("terrainStatus",description);
 if(fit)zoomTerrain();
 draw();
}
async function load(){
 const file=$("terrainFile").files[0];if(!file)return;
 if(!$("terrainConfirm").checked){set("terrainStatus","Confirm the file is a bare-earth DTM in EPSG:2157, metre heights, not hillshade or DSM.");return;}
 if(!map||!window.proj4||!core){set("terrainStatus","Map or projection library unavailable. Try reloading.");return;}
 if(file.size>50000000){set("terrainStatus","File exceeds 50 MB. Crop the DTM in QGIS.");return;}
 const token=++request;publishedController?.abort();clear();$("terrainLoad").disabled=true;$("terrainPublishedLoad").disabled=true;
 set("terrainStatus","Reading numerical elevations and computing experimental layers…");
 try{
 const g=/\.asc$/i.test(file.name)?core.ascii(await file.text()):await tiff(file);
 if(token!==request)return;
 const datum=$("terrainDatum").value.trim()||"vertical datum not supplied";
 activate(g,core.analyze(g),file.name+" · "+g.w+" × "+g.h+" cells · "+g.dx.toFixed(2)+" × "+g.dy.toFixed(2)+" m · "+datum+" · user-supplied, not independently verified.",{fit:true});
 }catch(e){if(token===request){clear();set("terrainStatus",e.message||"Unable to read terrain file.");}}
 finally{if(token===request){$("terrainLoad").disabled=false;$("terrainPublishedLoad").disabled=false;}}
}
function needed(key){return key==="concurrence"?["elevation","slope","depression","accumulation"]:key==="drainage"?["elevation","accumulation"]:key==="catchment"?["elevation"]:["elevation",key].filter((v,i,a)=>a.indexOf(v)===i);}
async function readPublishedLayer(m,k,n,signal){
 const p=m.layers?.[k];
 if(!p||!/^terrain-[a-f0-9]{16}-(elevation|slope|depression|accumulation)\.f32$/.test(p.file)||!p.file.endsWith("-"+k+".f32")||!/^[a-f0-9]{64}$/.test(p.sha256)||p.bytes!==n*4)throw Error("Invalid "+k+" metadata");
 if(!window.crypto?.subtle)throw Error("Secure context required for terrain integrity checks");
 for(const cache of ["force-cache","reload"]){
  const r=await fetch("terrain/"+p.file,{cache,signal});if(!r.ok){if(cache==="reload")throw Error("Published "+k+" layer unavailable (HTTP "+r.status+")");continue;}
  const buf=await r.arrayBuffer();
  if(buf.byteLength!==n*4){if(cache==="reload")throw Error("Unexpected "+k+" layer size");continue;}
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",buf)),v=>v.toString(16).padStart(2,"0")).join("");
  if(hash!==p.sha256){if(cache==="reload")throw Error(k+" terrain layer integrity check failed");continue;}
  const view=new DataView(buf),values=new Float64Array(n);
  for(let i=0;i<n;i++){const value=view.getFloat32(i*4,true);values[i]=Number.isFinite(value)?value:NaN;}
  return values;
 }
 throw Error("Unable to read "+k+" terrain layer");
}
function validateLayer(g,k,array){
 for(let i=0;i<array.length;i++){
  const valid=Number.isFinite(g.z[i]),v=array[i],finite=Number.isFinite(v);
  if(!valid&&finite||valid&&k==="elevation"&&(v< -100||v>1500)||valid&&k==="depression"&&(!finite||v<0)||valid&&k==="accumulation"&&(!finite||v<g.dx*g.dy*.999)||k==="slope"&&finite&&(v<0||v>90))throw Error("Invalid "+k+" values or NoData mask");
 }
}
function ensureLayers(keys,retry=false){
 const state=lazyState;if(!state)return Promise.resolve(false);
 const requests=keys.filter(k=>!state.a[k]).map(k=>{
  if(state.pending.has(k))return state.pending.get(k);
  if(state.failed.has(k)&&!retry)return Promise.resolve(false);
  state.failed.delete(k);
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),30000),abort=()=>c.abort();state.controller.signal.addEventListener("abort",abort,{once:true});
  const work=readPublishedLayer(state.m,k,state.g.w*state.g.h,c.signal).then(array=>{
    if(lazyState!==state)return false;
    validateLayer(state.g,k,array);state.a[k]=array;
    window.dispatchEvent(new CustomEvent("parknacross:gis-retrieval",{detail:{dataset:state.id,ok:true,layers:Object.keys(state.a).length}}));return true;
  }).catch(()=>{state.failed.add(k);return false;}).finally(()=>{clearTimeout(timer);state.controller.signal.removeEventListener("abort",abort);state.pending.delete(k);});
  state.pending.set(k,work);return work;
 });
 return Promise.all(requests).then(results=>lazyState===state&&results.every(Boolean));
}
async function loadPublished(){
 if($("terrainLoad")?.disabled)return;
 const token=++request;
 const choice=$("terrainPublishedGrid")?.value||"20m";
 const desiredLayer=["elevation","slope","depression","accumulation","drainage","concurrence"].includes($("terrainLayer").value)?$("terrainLayer").value:"elevation";
 const preserveView=window.ParknacrossExplorer?.consumeInitialView(choice);
 if(choice==="none"){publishedController?.abort();clear();$("terrainPublishedLoad").disabled=false;publishedStatus("Reference map only · no published numerical terrain selected.");set("terrainStatus","No numerical terrain selected.");window.dispatchEvent(new CustomEvent("parknacross:gis-terrain-ready",{detail:{choice}}));return;}
 const catalogue={"20m":{label:"20 m regional",file:"manifest.json",id:"20"},"5m":{label:"5 m Parknacross",file:"manifest-5m.json",id:"5"},"5m-north":{label:"5 m Courtown north",file:"manifest-courtown-north.json",id:"North"},"5m-south":{label:"5 m Poulshone south",file:"manifest-poulshone-south.json",id:"South"}};
 const entry=catalogue[choice]||catalogue["20m"],label=entry.label,detailed=choice!=="20m",manifestPath="terrain/"+entry.file;
 publishedController?.abort();
 if(!map||!window.proj4||!core){publishedStatus("Terrain map or projection library unavailable. Reopen this page and try again.");return;}
 const button=$("terrainPublishedLoad");if(button)button.disabled=true;
 const controller=new AbortController();publishedController=controller;
 const timer=setTimeout(()=>controller.abort(),60000);
 publishedStatus("Loading "+label+" terrain…"+(loaded?" Showing "+activePublishedChoice+" until verified.":""));
 try{
 const response=await fetch(manifestPath,{cache:"no-store",signal:controller.signal});
 if(!response.ok)throw Error(detailed?"Selected 5 m package not yet installed":"Published dataset catalogue unavailable");
 const m=await response.json();
 if(token!==request)return;
 if(m.status!=="ready")throw Error("Selected numerical terrain dataset is not yet published");
 if(m.version!==1||m.crs!=="EPSG:2157"||m.kind!=="bare-earth DTM"||m.units!=="m"||m.encoding!=="float32-le"||typeof m.vertical_datum!=="string"||!m.vertical_datum.trim()||!Array.isArray(m.sources)||!m.sources.length||m.review?.approved!==true||typeof m.review?.date!=="string"||typeof m.review?.notes!=="string"||!m.review.notes.trim())throw Error("Invalid or unreviewed dataset metadata");
 const g={w:m.width,h:m.height,x:m.x,y:m.y,dx:m.dx,dy:m.dy};
 const n=g.w*g.h;
 if(!Number.isInteger(g.w)||!Number.isInteger(g.h)||g.w<3||g.h<3||g.w>1024||g.h>1024||n>262144)throw Error("Published grid exceeds display limit");
 const a={};
 // Always verify elevation first: it defines the NoData mask for every derived raster.
 a.elevation=await readPublishedLayer(m,"elevation",n,controller.signal);
 g.z=a.elevation;core.validate(g);
 const count=g.z.reduce((sum,v)=>sum+Number(Number.isFinite(v)),0);
 if(count!==m.valid_cells||!Number.isFinite(m.grid_coverage_fraction)||Math.abs(m.grid_coverage_fraction-count/n)>1e-8)throw Error("Published grid coverage metadata does not match data");
 validateLayer(g,"elevation",a.elevation);
 for(const k of needed(desiredLayer).filter(k=>k!=="elevation")){a[k]=await readPublishedLayer(m,k,n,controller.signal);validateLayer(g,k,a[k]);}
 if(token!==request)return;
 publishedStatus("Rendering "+label+" terrain…"+(loaded?" · showing "+activePublishedChoice:""));
 await new Promise(resolve=>setTimeout(resolve,0));if(token!==request)return;
 clear();activate(g,a,"Published DTM · "+g.dx+" × "+g.dy+" m grid · "+m.vertical_datum+" · reviewed "+m.review.date+" · experimental derived layers",{fit:!preserveView,layer:desiredLayer});
 lazyState={m,g,a,id:entry.id,controller:new AbortController(),pending:new Map(),failed:new Set()};
 activePublishedChoice=label;activeKey=choice;activeMetadata={label,choice,resolution:g.dx,survey:[...new Set(m.sources.map(source=>String(source.capture_date||"Unknown")))].join(", ")};
 $("terrainDataManifest").href=manifestPath;
 $("terrainDataManifest").hidden=false;
 $("terrainDownloadRaster").disabled=false;
 const surveyDates=[...new Set(m.sources.map(source=>String(source.capture_date||"Unknown")).filter(Boolean))].join(", ");
 publishedStatus(label+" loaded · "+g.dx+" m grid · survey "+surveyDates+" · "+(100*count/n).toFixed(1)+"% grid coverage (including sea). Experimental terrain, not flood risk.");
 set("terrainPublishedAttribution","Contains Irish Public Sector Data (Geological Survey Ireland & the Office of Public Works) licensed under a Creative Commons Attribution 4.0 International (CC BY 4.0) licence. Source NoData preserved; no independent water-body mask or field validation. Survey heights are not current measurements.");
 window.dispatchEvent(new CustomEvent("parknacross:gis-retrieval",{detail:{dataset:entry.id,ok:true,layers:Object.keys(a).length}}));
 window.dispatchEvent(new CustomEvent("parknacross:gis-terrain-ready",{detail:{choice}}));
 // Public terrain is loaded automatically, but research controls remain collapsed.
 }catch(e){if(token===request){const reason=e.name==="AbortError"?"Terrain download timed out. Try again on a stable connection":e.message||"Published terrain unavailable";const message=label+": "+reason+(loaded?"; "+(activePublishedChoice||"previous imported")+" layer retained.":"; no numerical terrain loaded.");if(activeKey)$("terrainPublishedGrid").value=activeKey;else $("terrainPublishedGrid").value="none";publishedStatus(message);set("terrainStatus",message);window.dispatchEvent(new CustomEvent("parknacross:gis-retrieval",{detail:{dataset:entry.id,ok:false}}));}}
 finally{clearTimeout(timer);controller.abort();if(token===request){publishedController=null;if(button)button.disabled=false;}}
}
const palettes={
 elevation:[[27,90,120],[93,163,120],[222,199,136],[129,92,69]],
 slope:[[213,232,245],[67,163,216],[233,155,44],[155,39,65]],
 depression:[[229,237,244],[29,165,208],[31,83,187],[75,24,136]],
 accumulation:[[227,240,229],[137,187,172],[45,128,175],[29,46,124]],
 concurrence:[[168,179,187],[0,140,185],[241,154,38],[101,37,158]],
 drainage:[[11,158,237],[0,110,218],[11,63,193],[39,20,131]],
 catchment:[[110,209,172],[110,209,172],[110,209,172],[110,209,172]]
};
function terrainConcurrence(a,slopeMax,depthMin,areaMin){
 const n=a.elevation.length,out=new Float64Array(n).fill(NaN);
 for(let i=0;i<n;i++){
 const values=[a.elevation[i],a.slope[i],a.depression[i],a.accumulation[i]];
 if(!values.every(Number.isFinite))continue;
 out[i]=Number(values[1]<=slopeMax)+Number(values[2]>=depthMin)+Number(values[3]>=areaMin);
 }
 return out;
}
function sampleAt(ll){
 if(!loaded)return null;
 const p=toXY(ll),g=grid,ks=["elevation","slope","depression","accumulation"];
 if(Number.isFinite(core.sample(g,p[0],p[1]))&&lazyState&&ks.some(k=>!analysis[k]&&!lazyState.pending.has(k)&&!lazyState.failed.has(k))){
  ensureLayers(ks).then(()=>{if(grid===g)window.dispatchEvent(new Event("parknacross:gis-terrain-metrics"));});
 }
 return Object.fromEntries(ks.map(k=>[k,analysis[k]?core.sample(g,p[0],p[1],analysis[k]):NaN]));
}
function selectedArray(key){
 if(key==="drainage")return core.drainage(grid,analysis.accumulation,Number($("terrainAreaMin").value));
 if(key==="catchment")return catchment?.mask;
 return key==="concurrence"?terrainConcurrence(analysis,Number($("terrainSlopeMax").value),Number($("terrainDepthMin").value),Number($("terrainAreaMin").value)):analysis[key];
}
function draw(){
 if(!loaded)return;
 const token=++renderToken,g=grid,requested=$("terrainLayer").value;
 if(!$("terrainVisible").checked){removeOverlay();$("terrainRamp").style.background="none";$("terrainScale")?.replaceChildren();$("terrainDownloadRaster").disabled=true;set("terrainLegend","Numerical overlay hidden; point readings remain available.");renderStatus("Terrain hidden in this reference view. Select a terrain layer to show it.","idle");return;}
 const awaitingOutlet=requested==="catchment"&&!catchment,key=awaitingOutlet?"elevation":requested;
 if(lazyState&&needed(key).some(k=>!analysis[k])){
  const state=lazyState;
  $("terrainDownloadRaster").disabled=true;
  renderStatus("Loading "+layerNames[requested]+"…"+(renderedKey?" Showing "+layerNames[renderedKey]+" until ready.":""),"loading");
  ensureLayers(needed(key),true).then(ok=>{if(token!==renderToken||lazyState!==state||$("terrainLayer").value!==requested||!$("terrainVisible").checked)return;if(ok)draw();else {renderStatus(layerNames[requested]+" unavailable or failed integrity check. Choose another layer or reload terrain.","error");if(!overlay)set("terrainLegend","Selected raster unavailable or failed integrity check.");}});return;
 }
 const a=selectedArray(key);
 if(!a){renderStatus("Select a covered outlet to calculate the upstream catchment.","prompt");return;}
 $("terrainDownloadRaster").disabled=awaitingOutlet;
 let min=Infinity,max=-Infinity;
 for(const v of a)if(Number.isFinite(v)){min=Math.min(min,v);max=Math.max(max,v);}
 if(!Number.isFinite(min)){removeOverlay();$("terrainRamp").style.background="none";$("terrainScale")?.replaceChildren();$("terrainDownloadRaster").disabled=true;const message=key==="drainage"?"No cells meet the selected contributing-area threshold. Lower the threshold or select a different grid.":"No valid cells for selected layer.";set("terrainLegend",message);renderStatus(message,"error");return;}
 // All published grids fit at native resolution. Downsampling loses narrow drainage paths.
 const limit=key==="catchment"||key==="drainage"?768:512;
 const scale=Math.min(key==="catchment"||key==="drainage"?1.5:1,limit/Math.max(g.w,g.h)),w=Math.max(1,Math.round(g.w*scale)),h=Math.max(1,Math.round(g.h*scale));
 const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext("2d"),im=ctx.createImageData(w,h);
 if(!renderLookup||renderLookup.g!==g||renderLookup.w!==w||renderLookup.h!==h){
  const nw=map.options.crs.project(g.bounds.getNorthWest()),se=map.options.crs.project(g.bounds.getSouthEast()),indices=new Int32Array(w*h).fill(-1);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const ll=map.options.crs.unproject(L.point(nw.x+(se.x-nw.x)*(x+.5)/w,nw.y+(se.y-nw.y)*(y+.5)/h)),p=toXY(ll);
   const col=Math.floor((p[0]-g.x)/g.dx),row=Math.floor((g.y-p[1])/g.dy);
   if(col>=0&&col<g.w&&row>=0&&row<g.h)indices[y*w+x]=row*g.w+col;
  }
  renderLookup={g,w,h,indices};
 }
 const scaleRanges={elevation:[-5,80],slope:[0,45],depression:[0,2],accumulation:[0,1000000],drainage:[0,1000000],concurrence:[0,3],catchment:[0,1]};
 const [lo,hi]=scaleRanges[key];
 const log=key==="accumulation"||key==="drainage";
 const norm=v=>log?Math.log1p(Math.max(0,v))/Math.log1p(hi):key==="depression"?Math.sqrt(Math.max(0,v)/hi):(v-lo)/(hi-lo);
 let painted=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
 const cell=renderLookup.indices[y*w+x],v=cell<0?NaN:a[cell];
 if(!Number.isFinite(v))continue;
 const t=Math.max(0,Math.min(1,norm(v)))*3,k=Math.min(2,Math.floor(t)),f=t-k,colors=palettes[key],idx=(y*w+x)*4;
 for(let c=0;c<3;c++)im.data[idx+c]=key==="concurrence"?colors[Math.max(0,Math.min(3,Math.round(v)))][c]:Math.round(colors[k][c]*(1-f)+colors[k+1][c]*f);im.data[idx+3]=255;painted++;
 }
 ctx.putImageData(im,0,0);
 if(!painted){removeOverlay();$("terrainDownloadRaster").disabled=true;renderStatus("The selected layer contains no displayable cells.","error");set("terrainLegend","No displayable cells for selected layer.");return;}
 removeOverlay();$("terrainRamp").style.background="none";$("terrainScale")?.replaceChildren();
 const image=L.imageOverlay(canvas.toDataURL(),g.bounds,{pane:"numericalTerrain",opacity:Number($("terrainOpacity").value)/100,interactive:false,zIndex:6,className:"gis-terrain-raster"});
 overlay=image;renderedKey=key;
 const ready=()=>{if(overlay!==image||token!==renderToken)return;const el=image.getElement();if(el){el.dataset.terrainLayer=key;el.dataset.terrainPixels=String(painted);el.dataset.terrainReady="true";}renderStatus(awaitingOutlet?"Tap a coloured elevation cell to calculate the upstream catchment.":layerNames[key]+" displayed"+(key==="catchment"?" · calculated upstream cells only":key==="drainage"?" · threshold-matching cells only":""),awaitingOutlet?"prompt":"ready");};
 image.on("load",ready);image.on("error",()=>{if(overlay===image){removeOverlay();$("terrainDownloadRaster").disabled=true;renderStatus("Unable to display "+layerNames[key]+". Reload terrain.","error");}});image.addTo(map);
 renderStatus("Rendering "+layerNames[key]+"…","loading");
 if(image.getElement()?.complete&&image.getElement().naturalWidth)ready();
 if(key==="catchment"&&catchmentOutlet)outletMarker=L.circleMarker(catchmentOutlet,{pane:"terrainAnnotations",radius:6,color:"#fff",weight:2,fillColor:"#dd7e18",fillOpacity:1,interactive:false}).addTo(map);

 const units=key==="slope"?"°":(key==="accumulation"||key==="drainage")?" m²":key==="concurrence"?" criteria":" m";
 set("terrainLegend",key==="catchment"?"Estimated upstream area draining to the selected cell, within the loaded grid only.":key==="drainage"?"Potential drainage concentration · cells with contributing area ≥ "+Number($("terrainAreaMin").value).toLocaleString("en-IE")+" m². Common logarithmic colour scale 0–1,000,000 m²; higher values use the end colour. Not observed channels or flood extent.":key==="concurrence"?"0–3 selected terrain indicators met · not risk categories; transparent = missing input. Thresholds are adjustable research choices, not validated flood thresholds.":fmt(min)+units+" to "+fmt(max)+units+(key==="accumulation"?" · logarithmic colour scale; contributing area inside the loaded grid only":key==="depression"?" · filled minus original terrain; not flood depth":" · linear colour scale")+". Transparent cells are missing data.");
 $("terrainRamp").style.background=key==="concurrence"?"linear-gradient(90deg,"+palettes[key].map((c,i)=>"rgb("+c.join(",")+") "+i*25+"% "+(i+1)*25+"%").join(",")+")":"linear-gradient(90deg,"+palettes[key].map(c=>"rgb("+c.join(",")+")").join(",")+")";
 if(key!=="catchment"){
  const ticks=Array.from({length:4},(_,i)=>log?Math.expm1(Math.log1p(hi)*i/3):key==="depression"?hi*(i/3)**2:lo+(hi-lo)*i/3);
  const label=v=>log?Math.round(v).toLocaleString("en-IE")+" m²":key==="concurrence"?String(Math.round(v)):key==="depression"?v.toFixed(2)+" m":Math.round(v)+units;
  for(let i=0;i<ticks.length;i++){const span=document.createElement("span");span.textContent=(i===0&&min<lo?"≤":i===3&&max>hi?"≥":"")+label(ticks[i]);$("terrainScale")?.append(span);}
  if(!["concurrence","drainage"].includes(key))set("terrainLegend","Common "+(log?"logarithmic":key==="depression"?"square-root":"linear")+" colour scale · "+label(lo)+" to "+label(hi)+". Actual data: "+fmt(min)+units+" to "+fmt(max)+units+". Outside scale uses end colours. "+(key==="depression"?"Terrain fill, not flood depth. ":log?"Area within loaded grid only. ":"")+"Transparent cells = no data.");
 }
 if(awaitingOutlet)set("terrainLegend","Elevation context only. Tap a coloured cell to calculate the upstream catchment; the result will replace the elevation overlay.");
 window.dispatchEvent(new Event("parknacross:gis-legend"));
}
function profile(a,b){
 const p=toXY(a),q=toXY(b),length=Math.hypot(q[0]-p[0],q[1]-p[1]),step=Math.min(grid.dx,grid.dy),n=Math.max(2,Math.min(1024,Math.ceil(length/step)+1));
 if(length===0){set("terrainProfileNote","Choose two distinct points.");return;}
 const values=Array.from({length:n},(_,i)=>core.sample(grid,p[0]+(q[0]-p[0])*i/(n-1),p[1]+(q[1]-p[1])*i/(n-1)));
 const valid=values.filter(Number.isFinite),chart=$("terrainProfileChart");chart.replaceChildren();
 if(profileLine)profileLine.remove();profileLine=L.polyline([a,b],{pane:"terrainAnnotations",color:"#f8d37a",weight:3}).addTo(map);
 if(!valid.length){set("terrainProfileNote","No DTM coverage along the selected line.");return;}
 const lo=Math.min(...valid),hi=Math.max(...valid),pad=Math.max(1,(hi-lo)*.1),ns="http://www.w3.org/2000/svg";
 const el=(name,attrs,txt)=>{const e=document.createElementNS(ns,name);Object.entries(attrs).forEach(([k,v])=>e.setAttribute(k,v));if(txt)e.textContent=txt;return e;};
 const svg=el("svg",{viewBox:"0 0 640 180",role:"img","aria-label":"Terrain elevation profile; gaps indicate missing values"});
 const Y=v=>145-120*(v-lo+pad)/(hi-lo+2*pad);
 let d="",prev=false;values.forEach((v,i)=>{if(!Number.isFinite(v)){prev=false;return;}d+=(prev?"L":"M")+(55+565*i/(n-1)).toFixed(2)+" "+Y(v).toFixed(2)+" ";prev=true;});
 svg.append(el("path",{d,fill:"none",stroke:"#74d4e5","stroke-width":2}));
 for(const v of [hi,lo])svg.append(el("text",{x:48,y:Y(v)+4,fill:"currentColor","font-size":12,"text-anchor":"end"},fmt(v)+" m"));
 svg.append(el("text",{x:55,y:172,fill:"currentColor","font-size":12},"0 m"),el("text",{x:620,y:172,fill:"currentColor","font-size":12,"text-anchor":"end"},fmt(length,0)+" m"));chart.append(svg);
 set("terrainProfileNote",fmt(length,0)+" m straight-line profile · "+valid.length+"/"+n+" samples covered · "+fmt(lo)+" to "+fmt(hi)+" m. Gaps are not interpolated.");
}
async function findCoverage(){
 if(!map){set("terrainCoverageStatus","Map unavailable; use the official catalogue link.");return;}
 const loc=map.getCenter(),out=$("terrainCoverageResults");out.replaceChildren();set("terrainCoverageStatus","Checking documented GSI survey catalogues at map centre…");
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
 $("terrainCoverage").disabled=true;
 const sources=[
  ["OPW coastal 2006–07",coverage],
  ["OPW national aerial survey 2011","https://gsi.geodata.gov.ie/server/rest/services/Lidar/IE_GSI_LiDAR_Coverage_OPW_NASC_IE26_ITM/FeatureServer/3/query"],
  ["TII 2010–11","https://gsi.geodata.gov.ie/server/rest/services/Lidar/IE_GSI_LiDAR_Coverage_TII_IE26_ITM/FeatureServer/0/query"],
  ["GSI / heritage 2007–17","https://gsi.geodata.gov.ie/server/rest/services/Lidar/IE_GSI_LiDAR_Coverage_GSI_DCHG_DP_IE26_ITM/FeatureServer/0/query"],
  ["GSI phase 2 (2018)","https://gsi.geodata.gov.ie/server/rest/services/Lidar/IE_GSI_LiDAR_Coverage_GSI_Phase2_IE26_ITM/FeatureServer/12/query"]
 ];
 try{
 const q=new URLSearchParams({f:"json",where:"1=1",geometry:loc.lng+","+loc.lat,geometryType:"esriGeometryPoint",inSR:"4326",spatialRel:"esriSpatialRelIntersects",outFields:"*",returnGeometry:"false",resultRecordCount:"10"});
 const results=await Promise.allSettled(sources.map(async ([name,url])=>{
   const res=await fetch(url+"?"+q,{signal:controller.signal});if(!res.ok)throw Error("Coverage query failed");
   const body=await res.text();if(body.length>500000)throw Error("Oversized catalogue result");
   const data=JSON.parse(body);if(data.error||!Array.isArray(data.features)||data.exceededTransferLimit)throw Error("Coverage unavailable or incomplete");
   return {name,features:data.features};
 }));
 let ok=0,matches=0;
 for(let i=0;i<results.length;i++){
  const result=results[i],p=document.createElement("p");p.textContent=sources[i][0]+": ";
  if(result.status!=="fulfilled"){p.append("Catalogue unavailable.");out.append(p);continue;}
  ok++;const features=result.value.features;matches+=features.length;
  p.append(features.length?features.length+" candidate tile(s)":"No match at map centre.");out.append(p);
  for(const f of features){const a=f.attributes||{},item=document.createElement("p");item.textContent=[a.DATA_NAME,a.LOCATION,a.DATECAPTUR,a.RESOLUTION?String(a.RESOLUTION)+" m":null,a.LICENCE].filter(Boolean).join(" · ")||"Tile metadata: see the source catalogue.";
    try{const u=new URL(a.DATA_URL);if(u.protocol==="https:"&&u.hostname==="gsi.geodata.gov.ie"){const link=document.createElement("a");link.href=u.href;link.target="_blank";link.rel="noopener noreferrer";link.textContent=" Open official tile download ↗";item.append(link);}}catch{}out.append(item);
  }
 }
 set("terrainCoverageStatus",ok+"/"+sources.length+" catalogues checked at "+loc.lat.toFixed(5)+", "+loc.lng.toFixed(5)+" · "+matches+" candidate tiles. A match does not establish usable DTM coverage; validate files, survey date, datum and licence. Other surveys may exist.");
 }catch{set("terrainCoverageStatus","Coverage services unavailable. Open the official GSI catalogue instead.");}
 finally{clearTimeout(timeout);$("terrainCoverage").disabled=false;}
}
function downloadRaster(){
 if(!loaded||!grid||grid.dx!==grid.dy)return;
 const key=$("terrainLayer").value;
 const a=selectedArray(key);
 if(!a)return;
 const header="ncols "+grid.w+"\nnrows "+grid.h+"\nxllcorner "+grid.x+"\nyllcorner "+(grid.y-grid.h*grid.dy)+"\ncellsize "+grid.dx+"\nNODATA_value -9999\n";
 const rows=[];for(let i=0;i<grid.h;i++){const row=[];for(let j=0;j<grid.w;j++){const v=a[i*grid.w+j];row.push(Number.isFinite(v)?String(v):"-9999");}rows.push(row.join(" "));}
 const blob=new Blob([header,rows.join("\n"),"\n"],{type:"text/plain"}),url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download="parknacross-"+key+"-"+grid.dx+"m-EPSG2157.asc";document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function computeUpstream(g,outlet,token){
 return new Promise((resolve,reject)=>{
  if(!window.Worker){try{routing=routing||core.analyze(g);resolve(core.upstream(g,routing.parent,outlet));}catch(e){reject(e);}return;}
  if(!routingWorker){
   try{routingWorker=new Worker("flood-terrain-worker.js?v=20261230-audit");}catch(e){reject(e);return;}
  }
  const worker=routingWorker,source=routingGrid===g?null:{w:g.w,h:g.h,x:g.x,y:g.y,dx:g.dx,dy:g.dy,z:g.z};
  routingGrid=g;
  worker.onmessage=({data})=>{if(data.id!==token)return;if(data.error)reject(Error(data.error));else resolve(data.catchment);};
  worker.onerror=()=>{worker.terminate();if(routingWorker===worker){routingWorker=null;routingGrid=null;}reject(Error("Background routing unavailable; reload and try again."));};
  worker.postMessage({id:token,source,outlet});
 });
}
function attach(m){
 if(map)return;map=m;
 map.createPane("numericalTerrain").style.zIndex="450";map.getPane("numericalTerrain").style.pointerEvents="none";
 map.createPane("terrainAnnotations").style.zIndex="460";map.getPane("terrainAnnotations").style.pointerEvents="none";
 map.on("moveend zoomend resize",updateViewportStatus);$("terrainZoom")?.addEventListener("click",zoomTerrain);
 $("terrainCoverage")?.addEventListener("click",findCoverage);
 $("terrainPublishedLoad").addEventListener("click",loadPublished);
 $("terrainPublishedGrid").addEventListener("change",loadPublished);
 $("terrainDownloadRaster").addEventListener("click",downloadRaster);
 loadPublished();
 $("terrainLoad")?.addEventListener("click",load);
 $("terrainClear")?.addEventListener("click",()=>{request++;publishedController?.abort();publishedController=null;clear();$("terrainLoad").disabled=false;$("terrainFile").value="";$("terrainPublishedLoad").disabled=false;set("terrainStatus","No terrain data loaded.");publishedStatus("Terrain cleared. Reload the published dataset if available.");});
 $("terrainLayer").addEventListener("change",()=>{
  const key=$("terrainLayer").value;
  if(key==="catchment"){if(mode!=="catchment")setMode("catchment");}
  else {restoreCatchmentView();if(mode==="catchment"){routingSequence++;setMode("inspect");}}
  if(loaded&&viewportFraction(grid.dataBounds)<.20)zoomTerrain();
  if(key==="catchment"&&catchmentBounds&&viewportFraction(catchmentBounds)<.04)zoomTerrain();
  draw();
 });
 $("terrainVisible").addEventListener("change",draw);
 for(const id of ["terrainSlopeMax","terrainDepthMin","terrainAreaMin"])$(id).addEventListener("change",()=>{if(["concurrence","drainage"].includes($("terrainLayer").value))draw();});
 $("terrainOpacity").addEventListener("input",()=>overlay?.setOpacity(Number($("terrainOpacity").value)/100));
 $("terrainMode").addEventListener("change",()=>{
  const next=$("terrainMode").value;setMode(next);
  if(next==="catchment"){$("terrainLayer").value="catchment";$("terrainLayer").dispatchEvent(new Event("change",{bubbles:true}));}
  else if(next==="profile"&&$("terrainLayer").value==="catchment"){$("terrainLayer").value="elevation";restoreCatchmentView();draw();}
 });
 map.on("click",e=>{if(!loaded)return;const p=toXY(e.latlng);
 if(mode==="catchment"){
 const g=grid,col=Math.floor((p[0]-g.x)/g.dx),row=Math.floor((g.y-p[1])/g.dy);
 if(col<0||col>=g.w||row<0||row>=g.h||!Number.isFinite(g.z[row*g.w+col])){set("terrainCatchmentStatus","No elevation data at this outlet. Choose a covered cell.");renderStatus("No elevation data here. Tap a coloured terrain cell.","prompt");return;}
 set("terrainCatchmentStatus","Calculating experimental upstream area…");renderStatus("Calculating upstream catchment…","loading");
 const token=++routingSequence;
 computeUpstream(g,row*g.w+col,token).then(result=>{if(grid!==g||mode!=="catchment"||token!==routingSequence)return;
  catchment=result;catchmentOutlet=toLL(g.x+(col+.5)*g.dx,g.y-(row+.5)*g.dy);catchmentBounds=upstreamBounds(g,catchment.mask);
  window.dispatchEvent(new CustomEvent("parknacross:gis-catchment",{detail:{area:catchment.area,boundary:catchment.boundary}}));
  $("terrainLayer").value="catchment";$("terrainVisible").checked=true;
  if(catchmentBounds&&viewportFraction(catchmentBounds)<.04)zoomTerrain();
  draw();
  set("terrainCatchmentStatus",fmt(catchment.area/10000,2)+" ha · "+catchment.cells.toLocaleString("en-IE")+" cells · "+(catchment.boundary?"Touches grid edge or NoData; upstream coverage may be incomplete.":"No contact detected by this routing algorithm; upstream coverage is not established.")+" Recomputed terrain routing; not a surveyed catchment or flood model.");
 }).catch(e=>{if(grid===g&&token===routingSequence){set("terrainCatchmentStatus",e.message||"Unable to calculate upstream area.");renderStatus("Unable to calculate upstream catchment. Try another covered cell.","error");}});
 return;}
 if(mode==="profile"){if(!first){first=e.latlng;set("terrainProfileNote","Start selected; click the end point.");}else{profile(first,e.latlng);first=null;}return;}
 const sample=sampleAt(e.latlng);const vals=["elevation","slope","depression","accumulation"].map(k=>sample?.[k]);
 set("terrainReadout",vals.every(v=>!Number.isFinite(v))?"No numerical terrain coverage at this point.":"Elevation "+fmt(vals[0])+" m · slope "+fmt(vals[1])+"° · terrain depression "+fmt(vals[2])+" m · in-grid contributing area "+fmt(vals[3],0)+" m².");
 });
}
window.ParknacrossTerrain={attach,sampleAt,terrainConcurrence,active:()=>activeMetadata,loadPublished};
})();
