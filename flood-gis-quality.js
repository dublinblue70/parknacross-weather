/* GIS quality: metadata and actual retrieval events are separate. */
(()=>{
"use strict";
const $=id=>document.getElementById(id),set=(id,s)=>{if($(id))$(id).textContent=s;};
const now=()=>new Date().toLocaleString("en-IE",{timeZone:"Europe/Dublin",dateStyle:"medium",timeStyle:"short"});
let busy=false;
async function check(id,path){
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),10000);
 try{
  const res=await fetch(path,{cache:"no-cache",signal:c.signal});if(!res.ok)throw Error("HTTP "+res.status);
  const m=await res.json();
  if(m.status!=="ready"||m.review?.approved!==true||m.crs!=="EPSG:2157"||!Number.isFinite(m.dx)||!Number.isFinite(m.grid_coverage_fraction)||m.grid_coverage_fraction<0||m.grid_coverage_fraction>1)throw Error("Manifest not ready");
  const dates=[...new Set((m.sources||[]).map(s=>s.capture_date).filter(Boolean))].join(", ")||"Date unavailable";
  set("gisQuality"+id+"Scale",dates+" · "+m.dx+" m");
  set("gisQuality"+id+"Coverage",(m.grid_coverage_fraction*100).toFixed(1)+"% of grid · reviewed for experimental display only");
  const el=$("gisQuality"+id+"Retrieved");
  if(el&&!el.dataset.verified)el.textContent="Metadata checked "+now()+" · raster not yet checked this visit";
  return true;
 }catch(e){set("gisQuality"+id+"Coverage","Manifest check failed");return false;}
 finally{clearTimeout(timer);}
}
async function refresh(){
 if(busy)return;busy=true;$("gisQualityRefresh").disabled=true;
 set("gisQualityStatus","Checking published metadata…");
 try{const a=await Promise.all([check("20","terrain/manifest.json"),check("5","terrain/manifest-5m.json")]);set("gisQualityStatus",a.filter(Boolean).length+"/2 ready manifests confirmed. Numerical raster retrieval and field validation are separate checks.");}
 finally{busy=false;$("gisQualityRefresh").disabled=false;}
}
window.addEventListener("parknacross:gis-retrieval",e=>{
 const d=e.detail||{};
 if(!["20","5","Soil","Perm"].includes(d.dataset))return;
 const id=d.dataset==="20"||d.dataset==="5"?"gisQuality"+d.dataset+"Retrieved":"gisQuality"+d.dataset;
 const el=$(id);if(!el)return;
 if(d.ok){el.dataset.verified="true";el.textContent=(d.dataset==="20"||d.dataset==="5"?"Four raster hashes and masks checked ":"Features received ")+now()+" · field validation pending";}
 else{el.textContent="Last attempt unsuccessful · "+now();}
});
document.addEventListener("DOMContentLoaded",()=>{$("gisQualityRefresh")?.addEventListener("click",refresh);});
})();
