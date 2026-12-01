/* Private local research file reader. Never fetches, uploads or persists imported data. */
(()=>{
"use strict";
const $=id=>document.getElementById(id),set=(id,s)=>{if($(id))$(id).textContent=s;};
const keys=["elevation","slope","depression","accumulation","soil","permeability","land_cover","mask_100","mask_250","mask_500","diff_elevation","diff_slope","diff_depression","diff_accumulation"];
const fields=["slope","depression","accumulation","soil","permeability","land_cover"];
const preset={equal:[1,1,1,1,1,1],terrain:[3,3,3,1,1,1],surface:[1,1,1,3,3,3]};
const ITM="+proj=tmerc +lat_0=53.5 +lon_0=-8 +k=0.99982 +x_0=600000 +y_0=750000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs";
let map,grid,arrays,bounds,overlay,values,observations=[],token=0,busy=false;
const finite=Number.isFinite;
const weights=raw=>{const s=raw.reduce((a,b)=>a+b,0);if(!s||raw.some(x=>!finite(x)||x<0))throw Error("Choose at least one positive weight.");return raw.map(x=>x/s);};
function rank(a,i){
 const s=a.slope[i],d=a.depression[i],q=a.accumulation[i],soil=a.soil[i],p=a.permeability[i],c=a.land_cover[i];
 if(![a.elevation[i],s,d,q,soil,p,c].every(finite)||s<0||s>90||d<0||q<=0||[soil,p,c].some(x=>x<0||x>1))return null;
 return [1/(1+s/2),Math.min(1,d/.25),Math.min(1,Math.log1p(q)/Math.log1p(50000)),soil,p,c];
}
const score=(r,w)=>r.reduce((sum,v,i)=>sum+v*w[i],0);
function evaluate(a,mask,mode,w,factor){
 const n=a.elevation.length,out=new Float32Array(n).fill(NaN);
 if(mode.startsWith("diff_"))return a[mode].slice();
 const three=Object.values(preset).map(weights);
 const plus=w.slice(),minus=w.slice(),idx=Number(factor);
 if(mode==="factor"){
  // Redistribute the other weights proportionally when one factor changes.
  for(const [target,change] of [[plus,.1],[minus,-.1]]){
   const old=w[idx],next=Math.max(0,Math.min(1,old+change));
   for(let j=0;j<w.length;j++)target[j]=j===idx?next:(old===1?(1-next)/5:w[j]*(1-next)/(1-old));
  }
 }
 for(let i=0;i<n;i++){
  if(a[mask][i]!==1)continue;const r=rank(a,i);if(!r)continue;
  if(mode==="sensitivity"){const v=three.map(p=>score(r,p));out[i]=Math.max(...v)-Math.min(...v);}
  else if(mode==="factor")out[i]=Math.abs(score(r,plus)-score(r,minus));
  else out[i]=score(r,w);
 }
 return out;
}
function xy(ll){return proj4("EPSG:4326",ITM,[ll.lng,ll.lat]);}
function ll(x,y){const [lon,lat]=proj4(ITM,"EPSG:4326",[x,y]);return L.latLng(lat,lon);}
function cell(x,y){const c=Math.floor((x-grid.x)/grid.dx),r=Math.floor((grid.y-y)/grid.dy);return c>=0&&c<grid.width&&r>=0&&r<grid.height?r*grid.width+c:-1;}
function sample(latlng,a=values){const p=xy(latlng),i=cell(...p);return i>=0?a[i]:NaN;}
function currentWeights(){return weights(fields.map((_,i)=>Number($("researchW"+i).value)));}
function normalizedLabels(){
 const w=currentWeights();set("researchWeightSummary",fields.map((f,i)=>f.replace("_"," ")+": "+(100*w[i]).toFixed(1)+"%").join(" · "));return w;
}
function removeOverlay(){if(overlay)overlay.remove();overlay=null;}
function render(){
 if(!arrays)return;
 try{
 const w=normalizedLabels(),mode=$("researchMode").value,mask="mask_"+$("researchMask").value,factor=$("researchFactor").value;
 values=evaluate(arrays,mask,mode,w,factor);removeOverlay();
 let count=0,min=Infinity,max=-Infinity;for(const v of values)if(finite(v)){count++;min=Math.min(min,v);max=Math.max(max,v);}
 if(!count){set("researchStatus","No valid cells for selected view.");return;}
 if($("researchShow").checked){
 const canvas=document.createElement("canvas");canvas.width=grid.width;canvas.height=grid.height;const ctx=canvas.getContext("2d"),im=ctx.createImageData(canvas.width,canvas.height);
 const nw=map.options.crs.project(bounds.getNorthWest()),se=map.options.crs.project(bounds.getSouthEast()),diff=mode.startsWith("diff_"),scale=Math.max(Math.abs(min),Math.abs(max),.000001);
 for(let y=0;y<canvas.height;y++)for(let x=0;x<canvas.width;x++){
 const latlng=map.options.crs.unproject(L.point(nw.x+(se.x-nw.x)*(x+.5)/canvas.width,nw.y+(se.y-nw.y)*(y+.5)/canvas.height)),v=sample(latlng);if(!finite(v))continue;
 const t=diff?Math.min(1,Math.abs(v)/scale):Math.max(0,Math.min(1,v));
 const lo=diff?[238,238,238]:[229,237,221],hi=diff?(v<0?[42,91,157]:[161,67,47]):[83,52,141],j=(y*canvas.width+x)*4;
 for(let c=0;c<3;c++)im.data[j+c]=Math.round(lo[c]+t*(hi[c]-lo[c]));im.data[j+3]=255;
 }
 ctx.putImageData(im,0,0);overlay=L.imageOverlay(canvas.toDataURL(),bounds,{opacity:Number($("researchOpacity").value)/100,interactive:false,zIndex:7}).addTo(map);
 }
 const unit=mode==="diff_slope"?"°":mode==="diff_accumulation"?" m²":mode.startsWith("diff_")?" m":"";
 set("researchStatus",count.toLocaleString("en-IE")+" valid cells · range "+min.toFixed(3)+unit+" to "+max.toFixed(3)+unit+" · "+(mode.startsWith("diff_")?"5 m area mean minus 20 m sample; extent/routing differs for accumulation. Mask choice does not affect terrain differences.":"Selected exploratory coastal exclusion "+$("researchMask").value+" m; unknown cells transparent. Not flood probability."));
 set("researchLegend",mode.startsWith("diff_")?"Blue = negative, neutral = zero, brown = positive; symmetric scale ±"+Math.max(Math.abs(min),Math.abs(max)).toFixed(3)+unit:"Pale = lower relative indicator, purple = higher (fixed 0–1 scale). Not safety or hazard classes.");
 set("researchValidationResult","Weights or view changed. Re-run validation to compare the current score.");
 $("researchValidate").disabled=!observations.length||mode!=="score";
 $("researchInspect").textContent="Click a map cell to inspect the displayed value.";
 }catch(e){set("researchStatus",e.message);values=null;removeOverlay();$("researchValidate").disabled=true;}
}
async function load(){
 const f=$("researchFile").files[0];if(!f||busy)return;
 if(f.size>15000000){set("researchStatus","File exceeds 15 MB.");return;}
 const t=++token;busy=true;$("researchLoad").disabled=true;set("researchStatus","Checking local file hashes and grid…");
 try{
 const m=JSON.parse(await f.text()),g=m.grid;
 if(m.format!=="parknacross-private-research"||m.version!==1||!g||g.crs!=="EPSG:2157"||g.width!==350||g.height!==454||g.x!==715000||g.y!==658060||g.dx!==20||g.dy!==20)throw Error("Expected the supplied regional private viewer JSON, not the research ZIP.");
 const a={};for(const k of keys){
 const item=m.layers?.[k];if(!item||typeof item.base64!=="string"||!/^[a-f0-9]{64}$/.test(item.sha256)||item.base64.length!==Math.ceil(g.width*g.height*4/3)*4)throw Error("Invalid layer "+k);
 const raw=Uint8Array.from(atob(item.base64),c=>c.charCodeAt(0));
 if(raw.length!==g.width*g.height*4)throw Error("Unexpected layer size "+k);
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",raw)),v=>v.toString(16).padStart(2,"0")).join("");
 if(hash!==item.sha256)throw Error("Integrity check failed "+k);
 const view=new DataView(raw.buffer);a[k]=Float32Array.from({length:g.width*g.height},(_,i)=>view.getFloat32(i*4,true));
 for(const v of a[k])if((k.startsWith("mask_")&&v!==0&&v!==1)||(fields.slice(3).includes(k)&&finite(v)&&(v<0||v>1))||(!finite(v)&&!Number.isNaN(v)))throw Error("Invalid layer values "+k);
 }
 for(let i=0;i<a.mask_250.length;i++)if(a.mask_500[i]>a.mask_250[i]||a.mask_250[i]>a.mask_100[i])throw Error("Invalid nested coast masks");
 if(t!==token)return;
 arrays=a;grid=g;bounds=L.latLngBounds([ll(g.x,g.y),ll(g.x+g.width*g.dx,g.y),ll(g.x,g.y-g.height*g.dy),ll(g.x+g.width*g.dx,g.y-g.height*g.dy)]);
 $("researchControls").disabled=false;$("researchShow").checked=true;
 if($("terrainVisible").checked){$("terrainVisible").checked=false;$("terrainVisible").dispatchEvent(new Event("change"));}
 render();
 }catch(e){set("researchStatus",e.message+"; previous research file retained if loaded.");}
 finally{busy=false;$("researchLoad").disabled=false;$("researchFile").value="";}
}
function clear(){
 token++;removeOverlay();arrays=grid=values=null;observations=[];$("researchControls").disabled=true;$("researchValidate").disabled=true;$("researchFile").value="";$("researchObservationFile").value="";
 set("researchStatus","No private research data loaded.");set("researchInspect","");set("researchValidationResult","No private observations loaded.");
}
function dateKey(t){const d=new Date(t);if(!finite(d.getTime()))return "";const p=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Dublin",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(d).map(x=>[x.type,x.value]));return p.year+"-"+p.month+"-"+p.day;}
async function loadObservations(){
 const f=$("researchObservationFile").files[0];if(!f)return;
 try{
 if(f.size>2000000)throw Error("Observation file exceeds 2 MB.");
 const d=JSON.parse(await f.text());if(d.type!=="FeatureCollection"||!Array.isArray(d.features)||d.features.length>1000)throw Error("Choose a GeoJSON field export or historical evidence template.");
 observations=d.features.filter(f=>f?.geometry?.type==="Point"&&Array.isArray(f.geometry.coordinates)&&f.geometry.coordinates.length>=2&&f.geometry.coordinates.slice(0,2).every(finite)&&f.properties&&typeof f.properties==="object");
 set("researchValidationResult",observations.length+" point records loaded locally. Choose a comparable event day and confirm evidence before analysis.");$("researchValidate").disabled=!values||$("researchMode").value!=="score";
 }catch(e){set("researchValidationResult",e.message);}
 finally{$("researchObservationFile").value="";}
}
function auc(wet,dry){
 if(!wet.length||!dry.length)return null;let n=0;
 for(const a of wet)for(const b of dry)n+=a>b?1:a===b?.5:0;
 return n/(wet.length*dry.length);
}
function validation(){
 if(!values||$("researchMode").value!=="score"||!$("researchEvidenceConfirm").checked){set("researchValidationResult","Load a score map and confirm independent, comparable evidence.");return;}
 const date=$("researchEventDay").value,kind=$("researchEvidenceType").value;
 if(!date){set("researchValidationResult","Select the local event date.");return;}
 const accepted=[],seenSites=new Set(),seenCells=new Set();let skipped=0,uncertain=0,otherDays=0;
 for(const f of observations){
 const p=f.properties,[lon,lat]=f.geometry.coordinates;
 if(dateKey(p.observed_at_utc)!==date){otherDays++;continue;}
 const wet=p.water_presence==="Standing water"&&p.feature_type==="Standing water",dry=p.water_presence==="Dry"&&p.feature_type==="Dry comparison site",site=String(p.site_id||"").trim();
 const historical=kind==="historical",accuracy=historical?p.location_accuracy_m:p.gps_accuracy_m;
 if(!(wet||dry)||!site||seenSites.has(site)||!finite(accuracy)||accuracy<0||accuracy>10||(!historical&&p.location_method!=="Device GPS")||(historical&&(p.source_type!=="historical"||typeof p.source_url!=="string"||!/^https:\/\//.test(p.source_url)||p.exact_location_confirmed!==true))||lat<52.35||lat>52.95||lon< -6.65||lon> -5.95){skipped++;continue;}
 const [x,y]=xy(L.latLng(lat,lon)),i=cell(x,y);if(i<0||seenCells.has(i)||!finite(values[i])){skipped++;continue;}
 // Sample a bounding square of the accuracy circle conservatively. Any
 // unknown neighbour excludes the point; report range without imputing it.
 const nearby=[];let missing=false;
 for(let row=Math.floor((grid.y-y-accuracy)/grid.dy);row<=Math.floor((grid.y-y+accuracy)/grid.dy);row++)for(let col=Math.floor((x-accuracy-grid.x)/grid.dx);col<=Math.floor((x+accuracy-grid.x)/grid.dx);col++){
 const v=row>=0&&row<grid.height&&col>=0&&col<grid.width?values[row*grid.width+col]:NaN;if(!finite(v))missing=true;else nearby.push(v);
 }
 if(missing||!nearby.length){skipped++;continue;}
 const spread=Math.max(...nearby)-Math.min(...nearby);if(spread>.1)uncertain++;
 seenSites.add(site);seenCells.add(i);accepted.push({wet,v:values[i],spread});
 }
 const wet=accepted.filter(x=>x.wet).map(x=>x.v),dry=accepted.filter(x=>!x.wet).map(x=>x.v),mean=a=>a.length?(a.reduce((x,y)=>x+y,0)/a.length).toFixed(3):"—",a=auc(wet,dry);
 set("researchValidationResult",wet.length+" wet / "+dry.length+" dry unique sites and cells; "+skipped+" excluded (quality, duplicates or missing coverage), "+otherDays+" other dates. Mean score wet "+mean(wet)+", dry "+mean(dry)+". "+(a===null?"AUC unavailable: both groups required.":"Descriptive rank AUC "+a.toFixed(3)+(Math.min(wet.length,dry.length)<10?" · very small sample":""))+". "+uncertain+" accepted sites have score range >0.10 within reported location uncertainty. No automatic calibration; one day and selected sites are not independent validation across storms.");
}
function attach(m){
 if(map)return;map=m;
 $("researchLoad").addEventListener("click",load);$("researchClear").addEventListener("click",clear);
 $("researchPreset").addEventListener("change",()=>{const p=preset[$("researchPreset").value];if(p)p.forEach((v,i)=>{$("researchW"+i).value=v;});render();});
 for(const id of ["researchMode","researchMask","researchFactor","researchShow",...fields.map((_,i)=>"researchW"+i)])$(id).addEventListener("change",()=>{if(id.startsWith("researchW"))$("researchPreset").value="custom";render();});
 $("researchOpacity").addEventListener("input",()=>overlay?.setOpacity(Number($("researchOpacity").value)/100));
 $("researchObservationFile").addEventListener("change",loadObservations);$("researchValidate").addEventListener("click",validation);
 for(const id of ["researchEventDay","researchEvidenceType","researchEvidenceConfirm"])$(id).addEventListener("change",()=>set("researchValidationResult","Evidence selection changed. Re-run comparison."));
 map.on("click",e=>{if(!values||!$("researchShow").checked)return;const v=sample(e.latlng);set("researchInspect",finite(v)?"Displayed indicator: "+v.toFixed(3)+" · research only.":"No research coverage at this point.");});
}
window.ParknacrossPrivateResearch={attach,weights,rank,evaluate,auc};
})();
