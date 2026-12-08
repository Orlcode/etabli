import { buildShape } from '../shapes.js';
import { evaluate } from '../csg-eval.js';
import { analyze, rotationForAxis } from '../measure.js';
import { rotMatrix } from '../shapes.js';
const M=new Map();
const sh=(o)=>{const p=buildShape({rot:[0,0,0],pos:[0,0,0],mode:'add',useJeu:true,...o},0,M);return {mode:o.mode||'add',pos:p.pos,sizes:p.sizes,min:p.min,max:p.max}};
// (mis à jour par l'agent : depuis la v0.2.2, la position Z est le CENTRE de la forme)
const tris=evaluate([sh({type:'box',p:{L:40,l:20,H:10,r:0},pos:[0,0,5]}), sh({type:'cyl',mode:'sub',p:{D:3,H:10,Di:0},pos:[10,8,5]}), sh({type:'cyl',mode:'sub',p:{D:6,H:40,Di:0},pos:[-5,0,5],rot:[0,90,0]}), sh({type:'cyl',p:{D:8,H:5,Di:0},pos:[-12,5,12.5]})]);
// trouve un triangle par critère
function findTri(pred){for(let t=0;t<tris.length/9;t++){const o=t*9;const c=[0,1,2].map(k=>(tris[o+k]+tris[o+3+k]+tris[o+6+k])/3);if(pred(c))return [t,c];}}
const show=(r)=>({kind:r.kind,hole:r.hole,D:r.D&&+r.D.toFixed(3),depth:r.depth&&+r.depth.toFixed(2),axis:r.axis&&r.axis.map(v=>+v.toFixed(3)),base:r.base&&r.base.map(v=>+v.toFixed(2)),n:r.region.length});
let [t,c]=findTri(c=>Math.hypot(c[0]-10,c[1]-8)<1.6 && c[2]>1 && c[2]<9); console.log('trou vertical Ø3', show(analyze(tris,t,c)));
[t,c]=findTri(c=>Math.hypot(c[1]-0,c[2]-5)<3.1 && Math.abs(c[0])<15 && Math.hypot(c[1],c[2]-5)>2.5); console.log('trou horizontal Ø6', show(analyze(tris,t,c)), 'rot', rotationForAxis(analyze(tris,t,c).axis));
[t,c]=findTri(c=>Math.hypot(c[0]+12,c[1]-5)>3.9&&Math.hypot(c[0]+12,c[1]-5)<4.1&&c[2]>11); console.log('tenon Ø8', show(analyze(tris,t,c)));
[t,c]=findTri(c=>Math.abs(c[2]-10)<1e-6 && c[0]>14); console.log('face du dessus', show(analyze(tris,t,c)));
// vérif de rotationForAxis : R·(0,0,1) = axe
for (const a of [[1,0,0],[0,1,0],[0.6,0,0.8],[0,0,1]]){const r=rotationForAxis(a), m=rotMatrix(r); console.log(a, r, [m[2],m[5],m[8]].map(v=>+v.toFixed(3)));}
{const [t,c]=findTri(c=>Math.hypot(c[0]+12,c[1]-5)>3.9&&Math.hypot(c[0]+12,c[1]-5)<4.1&&c[2]>11); const o=t*9; console.log('seed', c, Array.from(tris.slice(o,o+9)).map(v=>+v.toFixed(2)));}
{const r=findTri(c=>Math.abs(c[0]+5)<12 && Math.abs(Math.hypot(c[1],c[2]-5)-3)<0.1); console.log('horiz seed', r&&r[1]); if(r) console.log(show(analyze(tris,r[0],r[1])));}
