/* Experimental terrain screen. No flood probability, depth or prediction. */
(function(root){
"use strict";
const MAX=1048576;
function validate(g){
 if(!Number.isInteger(g.w)||!Number.isInteger(g.h)||g.w<3||g.h<3||g.w*g.h>MAX||g.w>2048||g.h>2048)throw Error("Use a grid of 3–2048 cells per side, at most 1,048,576 cells (crop in QGIS if necessary).");
 if(![g.x,g.y,g.dx,g.dy].every(Number.isFinite)||g.dx<=0||g.dy<=0||g.dx>100||g.dy>100||g.x<300000||g.x+g.w*g.dx>850000||g.y>1000000||g.y-g.h*g.dy<400000)throw Error("Expected north-up Irish Transverse Mercator (EPSG:2157) metre coordinates.");
 if(g.z.length!==g.w*g.h||!g.z.some(Number.isFinite))throw Error("Grid contains no usable elevation data.");
 return g;
}
function ascii(text){
 const lines=text.trim().split(/\r?\n/),head={};let i=0;
 for(;i<lines.length;i++){const m=lines[i].trim().match(/^(ncols|nrows|xllcorner|yllcorner|xllcenter|yllcenter|cellsize|nodata_value)\s+(\S+)$/i);if(!m)break;head[m[1].toLowerCase()]=Number(m[2]);}
 const w=head.ncols,h=head.nrows,d=head.cellsize;
 if(!Number.isInteger(w)||!Number.isInteger(h)||w<3||h<3||w*h>MAX)throw Error("Invalid or oversized ASCII grid.");
 const x=head.xllcorner??(head.xllcenter-d/2),y=(head.yllcorner??(head.yllcenter-d/2))+h*d;
 const tokens=lines.slice(i).join(" ").trim().split(/\s+/);
 if(tokens.length!==w*h)throw Error("Raster cell count differs from header.");
 const z=Float64Array.from(tokens,t=>{const n=Number(t);return Number.isFinite(n)&&n!==(head.nodata_value??-9999)&&n>=-100&&n<=1500?n:NaN;});
 return validate({w,h,x,y,dx:d,dy:d,z});
}
function analyze(g){
 validate(g);const {w,h,z,dx,dy}=g,n=z.length;
 const filled=new Float64Array(z),slope=new Float64Array(n).fill(NaN),depression=new Float64Array(n).fill(NaN),acc=new Float64Array(n).fill(NaN);
 const seen=new Uint8Array(n),parent=new Int32Array(n).fill(-1),order=new Int32Array(n),heap=[];let count=0;
 const valid=i=>i>=0&&i<n&&Number.isFinite(z[i]);
 function neighbors(i,fn){const x=i%w,y=Math.floor(i/w);for(let b=-1;b<=1;b++)for(let a=-1;a<=1;a++){if(!a&&!b)continue;if(x+a>=0&&x+a<w&&y+b>=0&&y+b<h)fn(i+b*w+a,a,b);}}
 function push(i){let k=heap.length;heap.push(i);while(k){const p=(k-1)>>1;if(filled[heap[p]]<=filled[i])break;heap[k]=heap[p];k=p;}heap[k]=i;}
 function pop(){const a=heap[0],last=heap.pop();if(heap.length){let k=0;while(k*2+1<heap.length){let c=k*2+1;if(c+1<heap.length&&filled[heap[c+1]]<filled[heap[c]])c++;if(filled[last]<=filled[heap[c]])break;heap[k]=heap[c];k=c;}heap[k]=last;}return a;}
 for(let i=0;i<n;i++){if(!valid(i))continue;acc[i]=1;const x=i%w,y=Math.floor(i/w);let edge=x===0||y===0||x===w-1||y===h-1;neighbors(i,j=>{if(!valid(j))edge=true;});if(edge){seen[i]=1;push(i);}
 if(x>0&&x<w-1&&y>0&&y<h-1&&[i-1,i+1,i-w,i+w].every(valid))slope[i]=Math.atan(Math.hypot((z[i+1]-z[i-1])/(2*dx),(z[i-w]-z[i+w])/(2*dy)))*180/Math.PI;}
 while(heap.length){const i=pop();order[count++]=i;neighbors(i,j=>{if(!valid(j)||seen[j])return;seen[j]=1;parent[j]=i;filled[j]=Math.max(z[j],filled[i]);push(j);});}
 // The priority-flood parent defines a deterministic, acyclic single-flow
 // route on the filled surface. For non-flat slopes choose the steepest
 // earlier lower neighbor; on flats retain the flood-tree parent.
 const rank=new Int32Array(n).fill(-1);
 for(let k=0;k<count;k++)rank[order[k]]=k;
 for(let k=count-1;k>=0;k--){const i=order[k];depression[i]=Math.max(0,filled[i]-z[i]);let dest=parent[i],best=0;
 if(dest>=0)neighbors(i,(j,a,b)=>{if(rank[j]<0||rank[j]>=k)return;const rate=(filled[i]-filled[j])/Math.hypot(a*dx,b*dy);if(rate>best){best=rate;dest=j;}});
 parent[i]=dest;if(dest>=0)acc[dest]+=acc[i];}
 for(let i=0;i<n;i++)if(valid(i))acc[i]*=dx*dy;
 return {elevation:z,slope,depression,accumulation:acc,parent};
}
function sample(g,x,y,arr=g.z){const c=Math.floor((x-g.x)/g.dx),r=Math.floor((g.y-y)/g.dy);return c>=0&&c<g.w&&r>=0&&r<g.h?arr[r*g.w+c]:NaN;}
// Traverse reverse single-flow links. The result is bounded by the loaded DTM.
function upstream(g,parent,outlet){
 validate(g);const n=g.z.length;
 if(parent.length!==n||!Number.isInteger(outlet)||outlet<0||outlet>=n||!Number.isFinite(g.z[outlet]))throw Error("Choose a covered terrain cell.");
 const head=new Int32Array(n).fill(-1),next=new Int32Array(n).fill(-1);
 for(let i=0;i<n;i++){const p=parent[i];if(p>=0&&p<n&&p!==i&&Number.isFinite(g.z[i])&&Number.isFinite(g.z[p])){next[i]=head[p];head[p]=i;}}
 const mask=new Float32Array(n).fill(NaN),queue=new Int32Array(n);let end=1;queue[0]=outlet;mask[outlet]=1;let boundary=false;
 for(let k=0;k<end;k++){const i=queue[k],x=i%g.w,y=Math.floor(i/g.w);if(x===0||x===g.w-1||y===0||y===g.h-1)boundary=true;
 for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const a=x+dx,b=y+dy;if(a>=0&&a<g.w&&b>=0&&b<g.h&&!Number.isFinite(g.z[b*g.w+a]))boundary=true;}
 for(let j=head[i];j>=0;j=next[j])if(!Number.isFinite(mask[j])){mask[j]=1;queue[end++]=j;}}
 return {mask,cells:end,area:end*g.dx*g.dy,boundary};
}
function drainage(g,a,threshold){
 if(!Number.isFinite(threshold)||threshold<=0||a.length!==g.z.length)throw Error("Invalid drainage threshold.");
 return Float32Array.from(a,(v,i)=>Number.isFinite(g.z[i])&&Number.isFinite(v)&&v>=threshold?v:NaN);
}
root.ParknacrossTerrainCore={validate,ascii,analyze,sample,upstream,drainage};
})(typeof self!=="undefined"?self:globalThis);
