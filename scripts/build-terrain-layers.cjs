/* Build static float32 layers with the same tested browser terrain core. */
"use strict";
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
require("../flood-terrain-core.js");
const [spec,raw,out]=process.argv.slice(2);
if(!spec||!raw||!out)throw Error("Usage: node build-terrain-layers.cjs input.json input.f32 staging-directory");
const m=JSON.parse(fs.readFileSync(spec,"utf8")),bytes=fs.readFileSync(raw);
if(m.status!=="ready"||m.review?.approved!==true||m.crs!=="EPSG:2157"||m.kind!=="bare-earth DTM"||!m.sources?.length)throw Error("Reviewed DTM metadata required");
const n=m.width*m.height;if(!Number.isSafeInteger(n)||n>262144||bytes.length!==n*4)throw Error("Unexpected grid size");
const z=Float64Array.from({length:n},(_,i)=>bytes.readFloatLE(i*4));
const g={w:m.width,h:m.height,x:m.x,y:m.y,dx:m.dx,dy:m.dy,z};
const core=globalThis.ParknacrossTerrainCore;
core.validate(g);
const count=Array.from(z).filter(Number.isFinite).length;
if(count!==m.valid_cells||z.some(v=>Number.isFinite(v)&&(v<-100||v>1500)))throw Error("Invalid DTM values or coverage metadata");
const a=core.analyze(g),hash=b=>crypto.createHash("sha256").update(b).digest("hex");
const id=hash(Buffer.concat([Buffer.from(JSON.stringify(m)),bytes])).slice(0,16);
m.layers={};
for(const key of ["elevation","slope","depression","accumulation"]){
 const data=Buffer.alloc(n*4);
 for(let i=0;i<n;i++)data.writeFloatLE(a[key][i],i*4);
 const file="terrain-"+id+"-"+key+".f32";
 fs.writeFileSync(path.join(out,file),data);
 m.layers[key]={file,sha256:hash(data),bytes:data.length};
}
fs.writeFileSync(path.join(out,"manifest.json"),JSON.stringify(m,null,2)+"\n");
console.log("Prepared four static experimental layers; publication requires operator review.");
