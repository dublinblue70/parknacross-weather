/* Off-main-thread experimental routing for a verified numerical grid. */
importScripts("flood-terrain-core.js?v=20261201-catchment");
let grid=null,routing=null;
self.onmessage=({data})=>{
 const {id,source,outlet}=data;
 try{
  if(source){grid=self.ParknacrossTerrainCore.validate(source);routing=null;}
  if(!grid)throw Error("No verified terrain grid");
  routing=routing||self.ParknacrossTerrainCore.analyze(grid);
  const c=self.ParknacrossTerrainCore.upstream(grid,routing.parent,outlet);
  self.postMessage({id,catchment:c},[c.mask.buffer]);
 }catch(e){self.postMessage({id,error:e.message||"Unable to calculate upstream area"});}
};
