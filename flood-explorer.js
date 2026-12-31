/* North Wexford public GIS map controls. No private survey records are shared. */
(()=>{
"use strict";
const $=id=>document.getElementById(id);
const set=(id,s)=>{if($(id))$(id).textContent=s;};
const places={
 gorey:{label:"Gorey",lat:52.6761,lng:-6.2928,zoom:14,area:"none"},
 courtown:{label:"Courtown",lat:52.64482,lng:-6.22782,zoom:15,area:"5m-north"},
 riverchapel:{label:"Riverchapel",lat:52.63724,lng:-6.23427,zoom:15,area:"5m-north"},
 ardamine:{label:"Ardamine",lat:52.62167,lng:-6.22944,zoom:15,area:"5m"},
 poulshone:{label:"Poulshone",lat:52.61768,lng:-6.22441,zoom:15,area:"5m"},
 cahore:{label:"Cahore",lat:52.568943,lng:-6.201724,zoom:15,area:"none"}
};
// Locality viewpoints, not addresses or surveyed locations. Sources:
// OSM/GeoNames existing locality points, Riverchapel: https://ie.geoview.info/riverchapel%2C52241379n
// Ardamine: https://mapcarta.com/18279552; Poulshone: https://ireland.worldplaces.me/places-in-gorey/17527497-poulshone-beach.html
// Cahore: https://www.sportireland.ie/outdoors/walking/trails/cahore-point-coastal-walk
const grids=[
 {key:"20m",name:"Regional · 20 m",file:"manifest.json",color:"#ffd34f"},
 {key:"5m",name:"Parknacross · 5 m",file:"manifest-5m.json",color:"#35e3ff"},
 {key:"5m-north",name:"Courtown north · 5 m",file:"manifest-courtown-north.json",color:"#35e3ff"},
 {key:"5m-south",name:"Poulshone south · 5 m",file:"manifest-poulshone-south.json",color:"#35e3ff"}
];
const layers=["elevation","slope","depression","accumulation","drainage","concurrence","catchment"];
const referenceIds=["floodRivers","floodCatchments","floodSubcatchments","floodLidar","floodHistory","envSoil","envPermeability","envLand"];
const presets={rivers:"floodRivers",catchments:"floodCatchments",soil:"envSoil",permeability:"envPermeability",land:"envLand",incidents:"floodHistory"};
const explanations={
 elevation:"Ground height in metres from the historical bare-earth terrain survey.",
 slope:"Steepness of the ground, calculated in degrees.",
 depression:"Terrain hollows inferred from the filled elevation surface, not water or flood depth.",
 accumulation:"Estimated surface area contributing to a cell within this grid; boundaries can truncate it.",
 drainage:"Potential routes of concentrated surface drainage, not observed streams or flooding.",
 catchment:"Use the advanced GIS tools and select an outlet to calculate the estimated upstream area within the grid.",
 concurrence:"Experimental count of three terrain indicators, not a flood-risk classification."
};
const events=[
 {id:"flood-2021-christmas-gorey",type:"flood",date:"2021-12-25",dateLabel:"25 Dec 2021",place:"Gorey",lat:52.6761,lng:-6.2928,precision:"Approximate locality centre; not documented flood extent",description:"The council recorded significant flooding in parts of Gorey during the Christmas Day severe rainfall event.",source:"Wexford County Council · special meeting minutes, 5 Jan 2022",url:"https://www.wexfordcoco.ie/sites/default/files/content/Special-County-Council-Meeting-05.01.22-Flooding-Minutes.pdf#page=2"},
 {id:"flood-2025-claudia-courtown",type:"flood",date:"2025-11",dateLabel:"Nov 2025 · Storm Claudia",place:"Courtown Woods / Courtown",lat:52.64482,lng:-6.22782,precision:"Approximate Courtown locality; not the affected woodland or river extent",description:"The community council documented flooding in Courtown Woods after the Owenavorragh River overtopped its banks during Storm Claudia.",source:"Courtown Community Council · Winter / Spring 2026 newsletter",url:"https://www.courtowncommunitycouncil.org/newsletters/winter-spring-2026"},
 {id:"flood-2022-gorey",type:"flood",date:"2022-11-03",dateLabel:"3 Nov 2022",place:"Gorey",lat:52.6761,lng:-6.2928,precision:"Approximate locality centre",description:"Heavy rainfall was followed by reported flooding and road disruption in Gorey.",source:"RTÉ · 3 Nov 2022",url:"https://www.rte.ie/news/regional/2022/1103/1333072-gorey-flooding/"},
 {id:"flood-2022-courtown",type:"flood",date:"2022-11-03",dateLabel:"3 Nov 2022",place:"Courtown",lat:52.64482,lng:-6.22782,precision:"Approximate locality centre",description:"Flooding was reported in Courtown following heavy rain.",source:"RTÉ · 3 Nov 2022",url:"https://www.rte.ie/news/regional/2022/1103/1333072-gorey-flooding/"},
 {id:"drainage-2008-riverchapel",type:"drainage",date:"2008-06",dateLabel:"June 2008 report · earlier incidents",place:"Riverchapel",lat:52.63724,lng:-6.23427,precision:"Approximate village centre; not the affected property or pump location",description:"A council engineering report documented earlier sewer surcharging during heavy rain and pump blockage. It also reported remedial works and no further spills by the report date. This is not a current road-drain fault.",source:"Wexford County Council report filed with EPA · June 2008",url:"https://epawebapp.epa.ie/licences/lic_eDMS/090151b2802454aa.pdf#page=20"},
 {id:"erosion-2026-courtown",type:"erosion",date:"2026-02-07",dateLabel:"7 Feb 2026",place:"Courtown Beach",lat:52+39/60+14/3600,lng:-(6+13/60+21.2/3600),precision:"Published photograph reference point; not a mapped erosion extent",description:"Documented field photographs show a storm-related dune scarp and shoreline recession. This is not a measured erosion rate.",source:"Shoreline change study · Figure 11",url:"https://doi.org/10.3390/su18073280"}
];
const colors={flood:"#45a8e7",erosion:"#e4a857",drainage:"#aa9bd9"};
const typeLabel={flood:"Flooding",erosion:"Coastal erosion",drainage:"Drainage / blockage"};
let preserveNext=false;
let map,historyGroup,coverageGroup,coverageData,coverageLoading,coverageOn=false,coverageRequest=0,initial,initialPending=false,applying=false,wantsTerrain=true,selectedPoint=null,fullscreen=false;
const validKey=(v,a)=>a.includes(v);
function parseShare(search){
 const p=new URLSearchParams(search);
 if(!p.has("lat")||!p.has("lng")||!p.has("z"))return null;
 const lat=Number(p.get("lat")),lng=Number(p.get("lng")),zoom=Number(p.get("z"));
 if(!p.get("lat").trim()||!p.get("lng").trim()||!p.get("z").trim()||!Number.isFinite(lat)||!Number.isFinite(lng)||lat<52.35||lat>52.95||lng< -6.65||lng> -5.95||!Number.isInteger(zoom)||zoom<8||zoom>17)return null;
 const area=validKey(p.get("area"),[...grids.map(g=>g.key),"none"])?p.get("area"):"20m";
 const layer=validKey(p.get("layer"),layers)&&p.get("layer")!=="catchment"?p.get("layer"):"elevation";
 const setting=(key,allowed,dflt)=>allowed.includes(p.get(key))?p.get(key):dflt;
 const opacity=p.has("opacity")&&/^\d+$/.test(p.get("opacity"))&&Number(p.get("opacity"))>=10&&Number(p.get("opacity"))<=100?Number(p.get("opacity")):85;
 const thresholds={slope:setting("slope",["1","2","5"],"2"),depth:setting("depth",[".05",".1",".25"],".1"),area:setting("minarea",["2000","10000","50000"],"10000")};
 const base=p.get("base")==="terrain"?"terrain":"street";
 const references=[...new Set((p.get("refs")||"").split(",").filter(v=>referenceIds.includes(v)))];
 const kind=validKey(p.get("events"),["all","flood","erosion","drainage"])?p.get("events"):"all";
 const parts=(p.get("point")||"").split(",");
 const point=parts.length===2&&parts.every(v=>v.trim()&&Number.isFinite(Number(v)))&&Number(parts[0])>=52.35&&Number(parts[0])<=52.95&&Number(parts[1])>=-6.65&&Number(parts[1])<=-5.95?{lat:Number(parts[0]),lng:Number(parts[1])}:null;
 return {lat,lng,zoom,area,layer,base,references,point,terrain:area!=="none"&&p.get("terrain")!=="0",coverage:p.get("coverage")==="1",kind,opacity,thresholds,landYear:p.get("landyear")==="2018"?"2018":"2024"};
}
function shareUrl(state,base){
 const url=new URL("flood.html",base);
 const p=url.searchParams;
 p.set("lat",state.lat.toFixed(5));p.set("lng",state.lng.toFixed(5));p.set("z",String(Math.round(state.zoom)));
 p.set("area",state.area);p.set("layer",state.layer==="catchment"?"elevation":state.layer);p.set("base",state.base);
 const refs=state.references.filter(id=>referenceIds.includes(id));if(refs.length)p.set("refs",refs.join(","));
 if(state.point)p.set("point",state.point.lat.toFixed(5)+","+state.point.lng.toFixed(5));
 if(state.thresholds){p.set("slope",state.thresholds.slope);p.set("depth",state.thresholds.depth);p.set("minarea",state.thresholds.area);}
 if(Number.isFinite(state.opacity))p.set("opacity",String(state.opacity));if(state.landYear==="2018")p.set("landyear","2018");
 if(!state.terrain)p.set("terrain","0");if(state.coverage)p.set("coverage","1");if(state.kind!=="all")p.set("events",state.kind);
 return url.href;
}
function prepare(m){
 map=m;
 initial=parseShare(location.search);
 if(initial){
  initialPending=true;wantsTerrain=initial.terrain;
  $("terrainPublishedGrid").value=initial.area;
  $("terrainLayer").value=initial.layer;
  $("terrainOpacity").value=initial.opacity;$("terrainSlopeMax").value=initial.thresholds.slope;$("terrainDepthMin").value=initial.thresholds.depth;$("terrainAreaMin").value=initial.thresholds.area;
  if($("envLandYear"))$("envLandYear").value=initial.landYear;
  map.setView([initial.lat,initial.lng],initial.zoom);
 }
}
function consumeInitialView(choice){const preserve=preserveNext||(initialPending&&initial?.area===choice);initialPending=false;preserveNext=false;return preserve;}
function change(id,checked){
 const n=$(id);if(!n||n.disabled||n.checked===checked)return;
 n.checked=checked;n.dispatchEvent(new Event("change",{bubbles:true}));
}
function feedback(s){const n=$("gisMapFeedback");n.hidden=!s;n.textContent=s;}
function layerExplanation(){set("gisLayerExplanation",wantsTerrain?explanations[$("terrainLayer").value]||"Historical terrain analysis.":"Reference view only. Tap a point to inspect numerical terrain where available.");}
const referenceNotes={soil:["envSoilStatus","Indicative drainage: green = better drained, blue = poorly drained, grey = other/unknown. Local reference mapping, not current moisture."],permeability:["envPermeabilityStatus","Subsoil permeability: green = high, yellow = moderate, blue = low. Indicative classifications, not measured infiltration."],land:["envLandStatus","CORINE: generalised land-cover mapping, not building-level detail. The active edition and official legend are shown in More map layers."]};
let lastReference=null;
function referenceStatus(){
 const n=$("gisReferenceStatus"),value=$("gisReference").value;
 const k=referenceNotes[value]?value:(lastReference&&referenceNotes[lastReference]&&!$(presets[lastReference]).checked&&/unavailable|no mapped|incomplete/i.test($(referenceNotes[lastReference][0]).textContent)?lastReference:null);
 if(k){const [id,legend]=referenceNotes[k];n.hidden=false;n.textContent=$(id).textContent+" · "+legend;}else{n.hidden=true;n.textContent="";}
}
function syncPreset(){
 if(applying)return;
 const checked=referenceIds.filter(id=>$(id)?.checked);
 let v="custom";
 if(!checked.length)v=coverageOn?(wantsTerrain?"custom":"coverage"):wantsTerrain?"terrain":"street";
 else if(checked.length===1&&!coverageOn&&!wantsTerrain)v=Object.keys(presets).find(k=>presets[k]===checked[0])||"custom";
 $("gisReference").value=v;layerExplanation();referenceStatus();
}
function selectReference(value){
 if(value==="custom")return;
 if(value==="terrain"&&$("terrainPublishedGrid").value==="none"){feedback("No numerical terrain selected. Choose a published area to display terrain.");$("gisReference").value="street";return;}
 lastReference=referenceNotes[value]?value:null;
 applying=true;
 wantsTerrain=value==="terrain";
 for(const id of referenceIds)change(id,presets[value]===id);
 change("terrainVisible",wantsTerrain);
 setCoverage(value==="coverage",{fit:value==="coverage"});
 applying=false;syncPreset();
 if(value==="incidents")$("gisIncidentDetails").open=true;
}
function place(key){
 const v=places[key];if(!v)return;
 map.setView([v.lat,v.lng],v.zoom,{animate:false});
 const select=$("terrainPublishedGrid"),wasNone=select.value==="none";
 if(v.area==="none"){wantsTerrain=false;select.value="none";preserveNext=true;select.dispatchEvent(new Event("change",{bubbles:true}));feedback(v.label+": outside published numerical terrain. Official reference layers are available.");}
 else{if(wasNone||$("gisReference").value==="terrain"||$("gisReference").value==="street"){wantsTerrain=true;}if(select.value!==v.area){select.value=v.area;preserveNext=true;select.dispatchEvent(new Event("change",{bubbles:true}));}else if(wantsTerrain)change("terrainVisible",true);feedback("");}
 window.ParknacrossEnvironment?.inspect(L.latLng(v.lat,v.lng));setPoint(v);
 for(const b of document.querySelectorAll("[data-gis-place]"))b.setAttribute("aria-pressed",String(b.dataset.gisPlace===key));
 syncPreset();
}
function selectedEvents(){const k=$("gisIncidentFilter")?.value||"all";return events.filter(e=>k==="all"||e.type===k).sort((a,b)=>b.date.localeCompare(a.date));}
function eventContent(e){
 const c=document.createElement("div"),title=document.createElement("strong"),d=document.createElement("p"),small=document.createElement("small"),a=document.createElement("a");
 title.textContent=e.place+" · "+typeLabel[e.type]+" · "+e.dateLabel;d.textContent=e.description;small.textContent=e.precision;
 a.href=e.url;a.target="_blank";a.rel="noopener noreferrer";a.textContent=e.source;
 c.append(title,d,small,document.createElement("br"),a);return c;
}
function renderIncidents(){
 const records=selectedEvents(),list=$("gisIncidentList");
 historyGroup?.clearLayers();list?.replaceChildren();
 if(!records.length){if(list)list.textContent="No independently confirmed incidents of this type have been added.";return;}
 for(const e of records){
  if(historyGroup)L.circleMarker([e.lat,e.lng],{radius:8,color:"#fff",weight:2,fillColor:colors[e.type],fillOpacity:.9}).bindPopup(eventContent(e)).addTo(historyGroup);
  if(!list)continue;
  const article=document.createElement("article"),h=document.createElement("h3"),note=document.createElement("small"),d=document.createElement("p"),line=document.createElement("div"),b=document.createElement("button"),a=document.createElement("a");
  h.textContent=e.place+" · "+typeLabel[e.type];note.textContent=e.dateLabel+" · "+e.precision;d.textContent=e.description;
  line.className="gis-event-actions";b.className="button";b.type="button";b.textContent="View on map";b.disabled=!map;b.addEventListener("click",()=>{if(!map)return;selectReference("incidents");map.setView([e.lat,e.lng],15);$("gisMapStage").scrollIntoView({block:"start"});});
  a.href=e.url;a.target="_blank";a.rel="noopener noreferrer";a.textContent=e.source+" ↗";line.append(b,a);article.append(h,note,d,line);list.append(article);
 }
}
function incidentLayer(){historyGroup=L.layerGroup();renderIncidents();return historyGroup;}
function validManifest(m){
 return m&&m.status==="ready"&&m.review?.approved===true&&m.crs==="EPSG:2157"&&Number.isFinite(m.dx)&&m.dx>0&&Number.isFinite(m.grid_coverage_fraction)&&m.grid_coverage_fraction>=0&&m.grid_coverage_fraction<=1&&Array.isArray(m.bbox_wgs84)&&m.bbox_wgs84.length===4&&m.bbox_wgs84.every(Number.isFinite)&&m.bbox_wgs84[0]>=-6.65&&m.bbox_wgs84[2]<=-5.95&&m.bbox_wgs84[1]>=52.35&&m.bbox_wgs84[3]<=52.95&&m.bbox_wgs84[0]<m.bbox_wgs84[2]&&m.bbox_wgs84[1]<m.bbox_wgs84[3];
}
async function loadCoverage(){
 const results=await Promise.all(grids.map(async g=>{
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),12000);
  try{const r=await fetch("terrain/"+g.file,{signal:c.signal,cache:"no-store"});if(!r.ok)throw Error();const m=await r.json();if(!validManifest(m))throw Error();return {...g,m};}catch{return {...g,m:null};}finally{clearTimeout(timer);}
 }));
 coverageData=results;
 return results;
}
function renderCoverage(){
 if(!coverageGroup||!coverageData)return;
 coverageGroup.clearLayers();
 const list=$("gisCoverageList");list.replaceChildren();
 for(const g of coverageData){
  const a=document.createElement("article"),copy=document.createElement("div"),name=document.createElement("strong"),small=document.createElement("small");name.textContent=g.name;copy.append(name,small);a.append(copy);
  if(g.m){
   const b=g.m.bbox_wgs84,bounds=L.latLngBounds([b[1],b[0]],[b[3],b[2]]);
   small.textContent=(100*g.m.grid_coverage_fraction).toFixed(1)+"% valid cells · 2011 survey · footprint includes missing areas";
   const tip=document.createElement("span");tip.textContent=g.name+" · "+small.textContent;
   const footprint=g.m.footprint_wgs84;
   const corners=Array.isArray(footprint)&&footprint.length===5&&footprint.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))?footprint.map(([lon,lat])=>[lat,lon]):null;
   const outline=opts=>corners?L.polygon(corners,opts):L.rectangle(bounds,opts);
   // Keep the true grid extent visible above numerical rasters and terrain annotations.
   // A dark casing makes the bright stroke readable over both pale and dark basemaps.
   const opts={pane:"gridFootprints",fill:false,opacity:1,lineCap:"round",lineJoin:"round"};
   outline({...opts,color:"#10222d",weight:7,interactive:false,className:"gis-grid-outline-halo"}).addTo(coverageGroup);
   outline({...opts,color:g.color,weight:3.5,interactive:true,className:"gis-grid-outline gis-grid-"+g.key}).bindPopup(tip).addTo(coverageGroup);
   const swatch=document.createElement("span");swatch.className="gis-grid-swatch";swatch.style.backgroundColor=g.color;swatch.setAttribute("aria-hidden","true");name.prepend(swatch);
   const button=document.createElement("button");button.type="button";button.className="button";button.textContent="Zoom";button.addEventListener("click",()=>{map.fitBounds(bounds,{maxZoom:16});$("gisMapStage").scrollIntoView({block:"start"});});a.append(button);
  }else small.textContent="Ready reviewed metadata unavailable; footprint not shown.";
  list.append(a);
 }
}
async function setCoverage(on,{fit=false,scroll=false}={}){
 const request=++coverageRequest;coverageOn=on;const button=$("gisCoverageToggle"),status=$("gisCoverageMapStatus");
 button.setAttribute("aria-pressed",String(on));button.textContent=on?"Hide grid footprints":"Show grid footprints on map";
 if(!on){if(coverageGroup)map.removeLayer(coverageGroup);status.hidden=true;status.textContent="";syncPreset();return;}
 $("gisCoverageDetails").open=true;status.hidden=false;status.textContent="Loading grid footprints…";
 if(!coverageData||coverageData.some(g=>!g.m)){
  if(!coverageLoading){set("gisCoverageList","Checking reviewed grid footprints…");coverageLoading=loadCoverage().finally(()=>{coverageLoading=null;});}
  await coverageLoading;
 }
 if(!coverageOn||request!==coverageRequest)return;
 coverageGroup=coverageGroup||L.featureGroup();renderCoverage();coverageGroup.addTo(map);
 const count=coverageData.filter(g=>g.m).length;
 status.textContent=count?count+" of "+grids.length+" grid footprints shown · gold: 20 m · cyan: 5 m.": "Grid footprints unavailable. Hide and show again to retry.";
 if(count&&fit){map.fitBounds(coverageGroup.getBounds(),{paddingTopLeft:[20,20],paddingBottomRight:[20,48],maxZoom:16,animate:false});}
 if(count&&scroll)$("floodMap").scrollIntoView({block:"start"});
 syncPreset();
}
function setPoint(ll){
 selectedPoint={lat:ll.lat,lng:ll.lng};
 const v=window.ParknacrossTerrain?.sampleAt(ll),meta=window.ParknacrossTerrain?.active();
 const fmt=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):"Unavailable";
 set("terrainReadout",!v||!Number.isFinite(v.elevation)?"No numerical terrain result at this point. You can still check official reference classifications.":(meta?meta.label+" · "+meta.survey+" · ":"")+"Elevation "+fmt(v.elevation)+" m · slope "+fmt(v.slope)+"° · terrain fill depth "+fmt(v.depression,2)+" m · in-grid contributing area "+fmt(v.accumulation,0)+" m².");
 syncMapInfo();
}
function syncMapInfo(){
 const ramp=$("terrainRamp"),compact=$("gisCompactRamp");
 if(!compact)return;
 compact.style.background=ramp.style.background;
 $("gisCompactScale").replaceChildren(...Array.from($("terrainScale").children,n=>n.cloneNode(true)));
 set("gisCompactLegendText",$("terrainLegend").textContent);
 set("gisCompactPoint",$("terrainReadout").textContent);
 const ref=$("gisCompactReference"),status=$("gisReferenceStatus");ref.hidden=status.hidden;ref.textContent=status.textContent;
 const extra=$("gisCompactLayerLegends"),out=$("floodLegends");if(extra&&out){extra.replaceChildren(...Array.from(out.children,n=>n.cloneNode(true)));if($("envLand").checked&&!$("envLandLegend").hidden){const im=$("envLandLegend").cloneNode(true);im.removeAttribute("id");extra.append(im);}}
 const layerStatus=$("gisCompactLayerStatus");if(layerStatus)layerStatus.textContent=[$("floodMapStatus").textContent,$("floodLayerStatus").textContent,...["envSoil","envPermeability","envLand"].filter(id=>$(id).checked).map(id=>$(id+"Status").textContent)].join(" · ");
}
let fullscreenDialog=null,fullscreenAnchor=null;
function openFull(on){
 if(on===fullscreen)return;
 const stage=$("gisMapStage"),button=$("gisFullscreen");fullscreen=on;
 if(on){
  fullscreenAnchor=document.createComment("map-stage");
  stage.before(fullscreenAnchor);
  fullscreenDialog=document.createElement("dialog");fullscreenDialog.className="gis-fullscreen-dialog";
  fullscreenDialog.setAttribute("aria-label","Full screen environmental map");
  fullscreenDialog.addEventListener("cancel",e=>{e.preventDefault();openFull(false);});
  stage.after(fullscreenDialog);fullscreenDialog.append(stage);
  stage.classList.add("is-fullscreen");document.body.classList.add("gis-map-expanded");
  fullscreenDialog.showModal();if($("gisMapInfo"))$("gisMapInfo").open=true;syncMapInfo();
 }else{
  fullscreenDialog.close();fullscreenAnchor.replaceWith(stage);fullscreenDialog.remove();
  fullscreenDialog=null;fullscreenAnchor=null;stage.classList.remove("is-fullscreen");document.body.classList.remove("gis-map-expanded");
 }
 button.setAttribute("aria-expanded",String(on));button.textContent=on?"Exit full screen":"Full screen";
 requestAnimationFrame(()=>{map.invalidateSize({pan:false});button.focus({preventScroll:true});});
}
async function copyView(){
 const c=map.getCenter();
 if(c.lat<52.35||c.lat>52.95||c.lng< -6.65||c.lng> -5.95){feedback("Reset to a North Wexford location before sharing.");return;}
 const url=shareUrl({lat:c.lat,lng:c.lng,zoom:map.getZoom(),area:window.ParknacrossTerrain?.active()?.choice||"none",layer:$("terrainLayer").value,base:$("floodBase").value,references:referenceIds.filter(id=>$(id).checked),terrain:$("terrainVisible").checked,coverage:coverageOn,kind:$("gisIncidentFilter").value,opacity:Number($("terrainOpacity").value),thresholds:{slope:$("terrainSlopeMax").value,depth:$("terrainDepthMin").value,area:$("terrainAreaMin").value},landYear:$("envLandYear")?.value,point:$("gisIncludePoint")?.checked?selectedPoint:null},location.href);
 const fallback=$("gisShareFallback");fallback.hidden=true;
 const excluded=$("terrainLayer").value==="catchment"?" Catchment outlet and calculation are not shared; link opens elevation. Re-select the outlet to reproduce it.":"";
 try{await navigator.clipboard.writeText(url);feedback("Map link copied. Includes map centre and public layers."+($("gisIncludePoint")?.checked&&selectedPoint?" Selected point included.":" Selected point excluded.")+" No private surveys."+excluded);}
 catch{fallback.hidden=false;$("gisShareUrl").value=url;$("gisShareUrl").focus();$("gisShareUrl").select();feedback("Copy this map link. Includes map centre and public layers."+($("gisIncludePoint")?.checked&&selectedPoint?" Selected point included.":" Selected point excluded.")+" No private surveys."+excluded);}
}
function photoTools(){
 const urls={A:null,B:null},serial={A:0,B:0};
 const note=$("gisPhotoStatus");
 function status(){
  const a=$("gisPhotoDateA").value,b=$("gisPhotoDateB").value;
  if(!urls.A||!urls.B){note.textContent="Select two photographs to compare.";return;}
  if(a&&b&&b<a){note.textContent="The later capture date precedes the earlier date; check the labels.";return;}
  note.textContent="Comparison ready · "+$("gisPhotoSite").value+($("gisPhotoReference").value.trim()?" · "+$("gisPhotoReference").value.trim():"")+(a&&b?" · "+a+" to "+b:" · capture dates not both entered")+". No measurements or files are uploaded.";
 }
 function clear(key){
  serial[key]++;if(urls[key])URL.revokeObjectURL(urls[key]);urls[key]=null;
  const im=$("gisPhotoImage"+key);im.hidden=true;im.removeAttribute("src");
 }
 for(const key of ["A","B"]){
  const input=$("gisPhoto"+key),im=$("gisPhotoImage"+key);
  input.addEventListener("change",()=>{
   clear(key);const f=input.files[0];if(!f){status();return;}
   if(!["image/jpeg","image/png","image/webp","image/gif","image/avif"].includes(f.type)||f.size>20*1024*1024){input.value="";note.textContent="Choose a supported photograph up to 20 MB.";return;}
   const token=serial[key],url=URL.createObjectURL(f);urls[key]=url;
   im.onload=()=>{if(serial[key]===token){im.hidden=false;status();}};
   im.onerror=()=>{if(serial[key]===token){clear(key);input.value="";note.textContent="This photograph could not be displayed.";}};im.src=url;
  });
  $("gisPhotoDate"+key).addEventListener("change",status);
 }
 $("gisPhotoSite").addEventListener("change",status);$("gisPhotoReference").addEventListener("input",status);
 $("gisPhotoClear").addEventListener("click",()=>{for(const k of ["A","B"]){clear(k);$("gisPhoto"+k).value="";$("gisPhotoDate"+k).value="";}status();});
 window.addEventListener("pagehide",e=>{if(!e.persisted)for(const k of ["A","B"])if(urls[k])URL.revokeObjectURL(urls[k]);});
}
function attach(m){
 map=m;
 const footprintPane=map.getPane("gridFootprints")||map.createPane("gridFootprints");footprintPane.style.zIndex="470";
 for(const b of document.querySelectorAll("[data-gis-place]")){b.setAttribute("aria-pressed","false");b.addEventListener("click",()=>place(b.dataset.gisPlace));}
 map.on("moveend",()=>{const c=map.getCenter();for(const b of document.querySelectorAll("[data-gis-place]")){const p=places[b.dataset.gisPlace];b.setAttribute("aria-pressed",String(Math.abs(c.lat-p.lat)<=.002&&Math.abs(c.lng-p.lng)<=.002&&Math.abs(map.getZoom()-p.zoom)<=1));}});
 $("gisMapReset").addEventListener("click",()=>{$("floodReset").click();feedback("");if($("terrainPublishedGrid").value==="none"){$("terrainPublishedGrid").value="20m";wantsTerrain=true;preserveNext=true;$("terrainPublishedGrid").dispatchEvent(new Event("change",{bubbles:true}));}for(const b of document.querySelectorAll("[data-gis-place]"))b.setAttribute("aria-pressed","false");});
 $("gisFullscreen").addEventListener("click",()=>openFull(!fullscreen));
 document.addEventListener("keydown",e=>{
  if(!fullscreen)return;
  if(e.key==="Escape"){e.preventDefault();openFull(false);}
  if(e.key==="Tab"){
   const stage=$("gisMapStage"),nodes=[...stage.querySelectorAll("button:not(:disabled),select:not(:disabled),input:not(:disabled),a[href],[tabindex]")].filter(n=>n.tabIndex>=0&&n.getClientRects().length);
   if(!nodes.length)return;
   if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes.at(-1).focus();}
   else if(!e.shiftKey&&document.activeElement===nodes.at(-1)){e.preventDefault();nodes[0].focus();}
  }
 });
 $("gisShare").addEventListener("click",copyView);
 $("gisReference").addEventListener("change",e=>selectReference(e.target.value));
 const observer=new MutationObserver(referenceStatus);
 for(const [id] of Object.values(referenceNotes))observer.observe($(id),{childList:true,subtree:true,characterData:true});
 for(const id of referenceIds)$(id).addEventListener("change",syncPreset);
 $("terrainVisible").addEventListener("change",()=>{if(!applying){wantsTerrain=$("terrainVisible").checked;syncPreset();}});
 $("terrainPublishedGrid").addEventListener("change",()=>{if($("terrainPublishedGrid").value!=="none"&&$("gisReference").value==="street"){wantsTerrain=true;}else if($("terrainPublishedGrid").value==="none")wantsTerrain=false;});
 $("terrainLayer").addEventListener("change",()=>{if(!applying){wantsTerrain=true;change("terrainVisible",true);syncPreset();}});
 $("gisCoverageToggle").addEventListener("click",()=>setCoverage(!coverageOn,{fit:true,scroll:true}));
 $("gisIncidentFilter").addEventListener("change",renderIncidents);
 $("gisIncidentsMap").addEventListener("click",()=>{selectReference("incidents");$("gisMapStage").scrollIntoView({block:"start"});});
 map.on("click",e=>{if(!$("terrainMode").disabled&&$("terrainMode").value!=="inspect")return;window.ParknacrossEnvironment?.inspect(e.latlng);setPoint(e.latlng);});
 $("envUseCentre").addEventListener("click",()=>setPoint(map.getCenter()));
 $("gisInspectCentre")?.addEventListener("click",()=>$("envUseCentre").click());
 const infoObserver=new MutationObserver(syncMapInfo);for(const id of ["terrainLegend","terrainRamp","terrainScale","terrainReadout","gisReferenceStatus","floodMapStatus","floodLayerStatus","floodLegends","envLandLegend","envSoilStatus","envPermeabilityStatus","envLandStatus"])if($(id))infoObserver.observe($(id),{childList:true,subtree:true,characterData:true,attributes:true});
 window.addEventListener("parknacross:gis-terrain-metrics",()=>{if(selectedPoint)setPoint(selectedPoint);});
 window.addEventListener("parknacross:gis-terrain-ready",e=>{if(e.detail?.choice==="none")wantsTerrain=false;applying=true;change("terrainVisible",wantsTerrain);applying=false;if(selectedPoint)setPoint(selectedPoint);syncPreset();});
 if(initial){
  applying=true;
  $("floodBase").value=initial.base;$("floodBase").dispatchEvent(new Event("change",{bubbles:true}));
  $("gisIncidentFilter").value=initial.kind;renderIncidents();
  for(const id of initial.references)change(id,true);
  change("terrainVisible",wantsTerrain);setCoverage(initial.coverage);
  if(initial.point){const ll=L.latLng(initial.point.lat,initial.point.lng);window.ParknacrossEnvironment?.inspect(ll);setPoint(ll);}
  applying=false;syncPreset();
 }
 if(location.hash==="#gisCoverageDetails")$("gisCoverageDetails").open=true;
 layerExplanation();
}
document.addEventListener("DOMContentLoaded",()=>{
 photoTools();
 renderIncidents();
 $("gisRiverQuick").addEventListener("click",()=>{$("floodRiverHeading").closest("details").open=true;$("floodRiverRefresh").click();});
 $("gisTrendsQuick").addEventListener("click",()=>{$("gisTrendDetails").open=true;$("envDailyLoad").click();$("gisTrendDetails").scrollIntoView({block:"start"});});
});
window.ParknacrossExplorer={prepare,attach,consumeInitialView,incidentLayer,parseShare,shareUrl,validManifest,events,grids,places};
})();
