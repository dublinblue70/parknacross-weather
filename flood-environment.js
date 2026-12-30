/* Optional environmental reference layers; no automatic API polling. */
(()=>{
"use strict";
const $=id=>document.getElementById(id),set=(id,s)=>{if($(id))$(id).textContent=s;};
const gsi="https://gsi.geodata.gov.ie/server/rest/services/Groundwater/";
const recharge=gsi+"IE_GSI_Groundwater_Recharge_40K_IE26_ITM/FeatureServer/1/query";
const permeability=gsi+"IE_GSI_Subsoil_Permeability_40K_IE26_ITM/FeatureServer/0/query";
const epa="https://gis.epa.ie/geoserver/EPA/wms",clcLayers={2024:"EPA:LAND_CLC24",2018:"EPA:LAND_CLC18Rev"};
const landYear=()=> $("envLandYear")?.value==="2018"?"2018":"2024";
const landTitle=y=>y==="2018"?"CORINE 2018 revised":"CORINE 2024";
// Keep ArcGIS requests bounded; follow the viewed area, including Gorey and Cahore.
function extentFor(lat,lng){
 const cx=Math.round(lng*50)/50,cy=Math.round(lat*50)/50;
 const box=[cx-.05,cy-.04,cx+.05,cy+.04].map(v=>Number(v.toFixed(5)));
 return box.every(Number.isFinite)&&cx>=-6.65&&cx<=-5.95&&cy>=52.35&&cy<=52.95?box:null;
}
const gsiAttr='Contains Irish Public Sector Data (Geological Survey Ireland) licensed under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
const soilAttr=gsiAttr+" · soil drainage input: Teagasc";
const epaAttr=y=>landTitle(y)+': EPA / EEA / Copernicus Land Monitoring Service · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>';
let map,marker,selected,busy=false;
const cache=new Map();
const normalize=v=>String(v??"").trim().toLowerCase();
function drainageColor(v){
 const t=normalize(v);
 if(/^(poor|poorly drained|poorly|p|wet)$/.test(t))return "#557fc1";
 if(/^(well|well drained|w|dry)$/.test(t))return "#82bc67";
 return "#858b92";
}
function permeabilityColor(v){return ({low:"#2455a8",moderate:"#e8c34b",high:"#71b85b"})[normalize(v)]||"#858b92";}
async function json(url,params,limit=4000000){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),18000);
 try{
 const response=await fetch(url+"?"+new URLSearchParams(params),{signal:controller.signal});
 if(!response.ok)throw Error("HTTP "+response.status);
 const length=Number(response.headers.get("content-length")||0);
 if(length>limit)throw Error("Response exceeds size limit");
 const body=await response.text();if(body.length>limit)throw Error("Response exceeds size limit");
 const data=JSON.parse(body);
 if(data.error||data.exceptions||!Array.isArray(data.features)||data.exceededTransferLimit||data.properties?.exceededTransferLimit)throw Error("Incomplete or unavailable feature response");
 return data;
 }finally{clearTimeout(timer);}
}
function arcParams(geometry,geometryType,fields,featureGeometry){
 return {f:"geojson",where:"1=1",geometry,geometryType,inSR:"4326",outSR:"4326",
 spatialRel:"esriSpatialRelIntersects",outFields:fields,returnGeometry:String(featureGeometry),
 ...(featureGeometry?{maxAllowableOffset:"0.00005",geometryPrecision:"6",resultRecordCount:"2000"}:{resultRecordCount:"20"})};
}
function label(v){return typeof v==="string"&&v.trim()?v.trim().slice(0,120):"Not mapped";}
const clcNames={111:"Continuous urban fabric",112:"Discontinuous urban fabric",121:"Industrial or commercial units",122:"Road and rail networks",123:"Port areas",124:"Airports",131:"Mineral extraction sites",132:"Dump sites",133:"Construction sites",141:"Green urban areas",142:"Sport and leisure facilities",211:"Non-irrigated arable land",212:"Permanently irrigated land",213:"Rice fields",221:"Vineyards",222:"Fruit trees and berry plantations",223:"Olive groves",231:"Pastures",241:"Annual crops with permanent crops",242:"Complex cultivation patterns",243:"Agriculture with significant natural vegetation",244:"Agro-forestry areas",311:"Broad-leaved forest",312:"Coniferous forest",313:"Mixed forest",321:"Natural grasslands",322:"Moors and heathland",323:"Sclerophyllous vegetation",324:"Transitional woodland and shrub",331:"Beaches, dunes and sands",332:"Bare rocks",333:"Sparsely vegetated areas",334:"Burnt areas",335:"Glaciers and perpetual snow",411:"Inland marshes",412:"Peat bogs",421:"Salt marshes",422:"Salines",423:"Intertidal flats",511:"Water courses",512:"Water bodies",521:"Coastal lagoons",522:"Estuaries",523:"Sea and ocean"};
function classLabel(code,description){return [code,clcNames[code]||description].filter(Boolean).join(" · ")||"Feature returned; classification unavailable";}
function explainSoil(v){return v.toLowerCase()==="made"?"Made — mapped artificial or modified ground; drainage not established":v;}

const settings=[
 {id:"envSoil",status:"envSoilStatus",url:recharge,field:"SOIL_DRAIN",name:"Indicative soil drainage",color:drainageColor,attr:soilAttr},
 {id:"envPermeability",status:"envPermeabilityStatus",url:permeability,field:"SSPERMDESC",name:"Subsoil permeability",color:permeabilityColor,attr:gsiAttr}
];
async function toggleVector(s){
 const check=$(s.id);
 const token=(s.token||0)+1;s.token=token;
 if(!check.checked){if(s.layer)map.removeLayer(s.layer);s.pending=false;set(s.status,"Off");return;}
 const c=map.getCenter(),extent=extentFor(c.lat,c.lng);
 if(!extent){if(s.layer)map.removeLayer(s.layer);set(s.status,"Outside the North Wexford query area. Use official source or return to a locality.");return;}
 const key=extent.join(",");
 if(s.layer&&s.key===key){s.layer.addTo(map);set(s.status,s.label);return;}
 if(s.layer)map.removeLayer(s.layer);s.layer=null;
 s.pending=true;s.key=key;set(s.status,"Requesting official features for the viewed locality…");
 try{
 const data=await json(s.url,arcParams(key,"esriGeometryEnvelope",s.field,true));
 if(s.token!==token||!check.checked)return;
 if(!data.features.length){set(s.status,"No mapped features returned for this search area. This is not a classification of the ground.");return;}
 if(data.features.some(f=>!f.geometry||!["Polygon","MultiPolygon"].includes(f.geometry.type)))throw Error("Unexpected geometry");
 s.layer=L.geoJSON(data,{style:f=>({color:s.color(f.properties?.[s.field]),fillColor:s.color(f.properties?.[s.field]),weight:1,opacity:.85,fillOpacity:.42}),attribution:s.attr,interactive:true,onEachFeature:(f,l)=>{
 const n=document.createElement("span");n.textContent=s.name+": "+label(f.properties?.[s.field])+" · indicative 1:40,000 mapping";
 l.bindPopup(n);
 }});
 const bounds=L.latLngBounds([extent[1],extent[0]],[extent[3],extent[2]]);
 s.label=data.features.length+" features intersecting the dashed query area · scale 1:40,000. Outside outline not checked.";
 L.rectangle(bounds,{color:"#f5d490",weight:1,dashArray:"5 5",fill:false,interactive:false}).addTo(s.layer);
 window.dispatchEvent(new CustomEvent("parknacross:gis-retrieval",{detail:{dataset:s.id==="envSoil"?"Soil":"Perm",ok:true}}));
 if(check.checked){s.layer.addTo(map);set(s.status,s.label);}
 else set(s.status,"Off");
 }catch(e){if(s.token===token){window.dispatchEvent(new CustomEvent("parknacross:gis-retrieval",{detail:{dataset:s.id==="envSoil"?"Soil":"Perm",ok:false}}));if(check.checked)set(s.status,"Unavailable or incomplete: "+e.message+". Zoom to another locality or use a point check / official source.");else set(s.status,"Off");}}
 finally{if(s.token===token)s.pending=false;}
}
function selectPoint(ll){
 selected=ll;
 if(marker)marker.remove();
 marker=L.circleMarker(ll,{radius:6,color:"#fff",weight:2,fillColor:"#df9b40",fillOpacity:.9,interactive:false}).addTo(map);
 set("envPointLocation",ll.lat.toFixed(5)+", "+ll.lng.toFixed(5));
 set("envCompareResult","");
 $("envCompare").disabled=busy;
}
async function pointArc(url,field,ll){
 const d=await json(url,arcParams(ll.lng+","+ll.lat,"esriGeometryPoint",field,false),250000);
 const values=[...new Set(d.features.map(f=>label(f.properties?.[field])))];
 return values.length===1?values[0]:values.length?"Boundary / multiple classes: "+values.join("; "):"Not mapped";
}
async function pointCLC(ll,year=landYear()){
 const clc=clcLayers[year];
 const d=0.0005;
 const data=await json(epa,{service:"WMS",version:"1.1.1",request:"GetFeatureInfo",layers:clc,query_layers:clc,styles:"",srs:"EPSG:4326",
 bbox:[ll.lng-d,ll.lat-d,ll.lng+d,ll.lat+d].join(","),width:"101",height:"101",x:"50",y:"50",info_format:"application/json",feature_count:"5",format:"image/png"},250000);
 if(!data.features.length)return "Not mapped";
 const values=data.features.map(f=>{
 const p=f.properties||{},entries=Object.entries(p);
 const code=entries.find(([k,v])=>/^(code_?(18|2018|24|2024)?|clc_?code|clc_?(18|24)|gridcode|code_?18rev)$/i.test(k)&&/^[1-5][1-4][1-4]$/.test(String(v)));
 const name=entries.find(([k,v])=>/^(label(_?3|_?18)?|class_?name|description|landcover|class_?3|name)$/i.test(k)&&typeof v==="string"&&v.trim());
 return classLabel(code?String(code[1]):"",name?String(name[1]).slice(0,100):"");
 });
 return [...new Set(values)].join("; ");
}
function comparison(terrain,soil,perm,land){
 const vals=[];
 if(terrain&&Number.isFinite(terrain.elevation)){
 vals.push(["Elevation",terrain.elevation.toFixed(1)+" m"]);
 vals.push(["Slope",Number.isFinite(terrain.slope)?terrain.slope.toFixed(1)+"°":"No data"]);
 vals.push(["Terrain fill depth",Number.isFinite(terrain.depression)?terrain.depression.toFixed(2)+" m":"No data"]);
 vals.push(["In-grid contributing area",Number.isFinite(terrain.accumulation)?Math.round(terrain.accumulation).toLocaleString("en-IE")+" m²":"No data"]);
 }else vals.push(["Terrain","No numerical terrain coverage"]);
 vals.push(["Indicative soil drainage (1:40,000; recharge baseline 1981–2010)",explainSoil(soil)],["Subsoil permeability (1:40,000; source edition not verified)",perm],["Land cover",land]);
 return vals;
}
async function compare(){
 if(busy||!selected)return;
 const ll=selected,button=$("envCompare");busy=true;button.disabled=true;
 set("envCompareResult","Checking official classifications…");
 try{
 const chosenYear=landYear(),key=ll.lat.toFixed(6)+","+ll.lng.toFixed(6)+","+chosenYear;
 let values=cache.get(key);
 if(!values){
 const res=await Promise.allSettled([pointArc(recharge,"SOIL_DRAIN",ll),pointArc(permeability,"SSPERMDESC",ll),(async()=>{try{const v=await pointCLC(ll,chosenYear);return landTitle(chosenYear)+": "+v;}catch(e){if(chosenYear==="2024"){try{return "2024 query unavailable · "+landTitle("2018")+": "+await pointCLC(ll,"2018");}catch{}}throw e;}})()]);
 values=res.map(x=>x.status==="fulfilled"?x.value:"Source unavailable");
 if(res.every(x=>x.status==="fulfilled")){if(cache.size>=20)cache.delete(cache.keys().next().value);cache.set(key,values);}
 }
 if(selected!==ll)return;
 const t=window.ParknacrossTerrain?.sampleAt(ll);
 const box=$("envCompareResult");box.replaceChildren();
 const dl=document.createElement("dl");dl.className="env-readout";
 for(const [k,v] of comparison(t,...values).slice(-3)){const a=document.createElement("dt"),b=document.createElement("dd");a.textContent=k;b.textContent=v;dl.append(a,b);}
 const p=document.createElement("p");p.className="flood-note";p.textContent="Joint screening evidence only. Low slope, local depressions, concentrated drainage, poorly drained soils, low subsoil permeability and artificial surfaces may be relevant, but the factors have different scales and dates. No weights, hazard classes, flood probability or property assessment are inferred. Missing data is unknown.";
 box.append(dl,p);
 }catch(e){if(selected===ll)set("envCompareResult","Point comparison unavailable: "+e.message);}
 finally{busy=false;button.disabled=!selected;}
}
function attach(m){
 if(map)return;map=m;
 for(const s of settings)$(s.id).addEventListener("change",()=>toggleVector(s));
 let moveTimer;
 map.on("moveend",()=>{clearTimeout(moveTimer);moveTimer=setTimeout(()=>{
  const c=map.getCenter(),key=extentFor(c.lat,c.lng)?.join(",");
  for(const s of settings)if($(s.id).checked&&key!==s.key)toggleVector(s);
 },450);});
 let land=null,landError=false,landToken=0,landTimer;
 function checkLandCentre(){
  clearTimeout(landTimer);const token=++landToken,year=landYear();
  if(!$("envLand").checked)return;
  landTimer=setTimeout(async()=>{
   try{const c=map.getCenter();if(!extentFor(c.lat,c.lng))return;const v=await pointCLC(c,year);
    if(token===landToken&&$("envLand").checked&&!landError)set("envLandStatus",landTitle(year)+" · centre query: "+v+". Coverage elsewhere unverified.");
   }catch{if(token===landToken&&$("envLand").checked&&!landError)set("envLandStatus",landTitle(year)+" · centre classification unavailable. Image receipt does not verify local coverage; try 2018 revised.");}
  },650);
 }
 function updateLand(){
  ++landToken;clearTimeout(landTimer);if(land)map.removeLayer(land);land=null;landError=false;
  const img=$("envLandLegend"),year=landYear(),clc=clcLayers[year];
  if(!$("envLand").checked){img.hidden=true;img.removeAttribute("src");set("envLandStatus","Off");return;}
  land=L.tileLayer.wms(epa,{layers:clc,format:"image/png",transparent:true,version:"1.1.1",opacity:.5,zIndex:5,attribution:epaAttr(year),maxZoom:17});
  land.on("loading",()=>{landError=false;set("envLandStatus","Loading "+landTitle(year)+"…");});
  land.on("tileload",()=>{if(!landError)set("envLandStatus",landTitle(year)+" · image received · classification coverage unverified");});
  land.on("tileerror",()=>{landError=true;set("envLandStatus",landTitle(year)+" · some tiles unavailable; try another edition or use official source.");});
  land.addTo(map);img.hidden=false;img.src=epa+"?"+new URLSearchParams({service:"WMS",version:"1.1.1",request:"GetLegendGraphic",format:"image/png",layer:clc});checkLandCentre();
 }
 $("envLand").addEventListener("change",updateLand);
 $("envLandYear").addEventListener("change",()=>{updateLand();if(selected)compare();});
 map.on("moveend",checkLandCentre);
 $("envLandLegend").addEventListener("error",()=>{$("envLandLegend").hidden=true;});
 $("envUseCentre").addEventListener("click",()=>{selectPoint(map.getCenter());$("envCompare").disabled=false;});
 $("envCompare").addEventListener("click",compare);
 window.ParknacrossField?.attach(map);
}
window.ParknacrossEnvironment={attach,extentFor,classLabel,inspect:ll=>{if(map)selectPoint(ll);}};
})();
