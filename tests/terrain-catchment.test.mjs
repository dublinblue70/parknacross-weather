import assert from 'node:assert/strict';
import '../flood-terrain-core.js';
const c=globalThis.ParknacrossTerrainCore;
const g={w:5,h:5,x:718200,y:655100,dx:5,dy:5,z:Float64Array.from([9,9,9,9,9,9,8,7,8,9,9,7,6,7,9,9,6,5,6,9,9,4,3,4,9])};
const a=c.analyze(g);
for(let i=0;i<g.z.length;i++){const u=c.upstream(g,a.parent,i);assert.equal(u.area,a.accumulation[i]);assert.equal(u.cells*25,u.area);assert.equal(u.mask[i],1);}
const d=c.drainage(g,a.accumulation,100);
for(let i=0;i<d.length;i++)assert.equal(Number.isFinite(d[i]),a.accumulation[i]>=100);
g.z[0]=NaN;const b=c.analyze(g);assert.throws(()=>c.upstream(g,b.parent,0));assert.equal(c.upstream(g,b.parent,1).boundary,true);
console.log('PASS: upstream area agrees with flow accumulation, threshold mapping and NoData handling.');
