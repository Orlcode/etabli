import { buildShape, polyToTris, segments } from '../shapes.js';
import { fromPoly, toPoly, union, subtract } from '../csg.js';
import { volume } from '../geometry.js';
const M=new Map(); const S=(o,j=0)=>fromPoly(buildShape({rot:[0,0,0],pos:[0,0,0],mode:'add',...o},j,M));
const V=(l)=>volume(polyToTris(toPoly(l))).toFixed(2);
// arêtes ouvertes (hors T-jonctions on compte la somme des longueurs orientées) : test d'étanchéité par somme vectorielle nulle des aires
const closed=(l)=>{let s=[0,0,0];for(const p of l){const a=p.v.length;for(let i=1;i<a-1;i++){const [o,b,c]=[p.v[0],p.v[i],p.v[i+1]];const u=[b[0]-o[0],b[1]-o[1],b[2]-o[2]],v=[c[0]-o[0],c[1]-o[1],c[2]-o[2]];s[0]+=u[1]*v[2]-u[2]*v[1];s[1]+=u[2]*v[0]-u[0]*v[2];s[2]+=u[0]*v[1]-u[1]*v[0];}}return Math.hypot(...s)<1e-6?'fermé':'OUVERT '+s};
const A=S({type:'box',p:{L:20,l:20,H:10,r:0}});
let r=union(A,S({type:'box',p:{L:20,l:20,H:10,r:0},pos:[0,0,10]})); console.log('empilés', V(r),'/8000', r.length,'faces', closed(r));
r=union(A,S({type:'box',p:{L:10,l:10,H:10,r:0},pos:[0,0,0]})); console.log('même base dedans', V(r),'/4000', closed(r));
r=subtract(A,S({type:'box',mode:'sub',p:{L:10,l:10,H:4,r:0},pos:[0,0,6]})); console.log('poche à fleur', V(r),'/ ~3600', closed(r));
r=subtract(A,S({type:'box',p:{L:10,l:10,H:4,r:0},pos:[0,0,3]})); console.log('cavité interne', V(r),'/3600', closed(r));
r=subtract(A,S({type:'box',p:{L:10,l:10,H:4,r:0},pos:[0,0,10]})); console.log('posé dessus (rien à creuser)', V(r),'/4000', closed(r));
// gros maillage : sphère très fine ~50k triangles via tris
const big=buildShape({type:'sphere',p:{D:60},rot:[0,0,0],pos:[0,0,0],mode:'add'},0,M);
// remaillage fin : sphère à 200 segments
import('../shapes.js');
const n=200,m=100,R=30,pts=[];const vv=(j,i)=>{const la=-Math.PI/2+j/m*Math.PI,lo=i/n*2*Math.PI;return [R*Math.cos(la)*Math.cos(lo),R*Math.cos(la)*Math.sin(lo),R*Math.sin(la)+30]};
const polys=[];for(let j=0;j<m;j++)for(let i=0;i<n;i++){const a=vv(j,i),b=vv(j,i+1),c=vv(j+1,i+1),d=vv(j+1,i); if(j>0) polys.push([a,b,c]); if(j<m-1) polys.push([a,c,d]);}
const flat={pos:new Float64Array(polys.flat(2)),sizes:new Uint32Array(polys.length).fill(3)};
let G=fromPoly(flat); console.log('gros maillage', G.length,'triangles');
let t=Date.now(); r=subtract(G,S({type:'cyl',mode:'sub',p:{D:8,H:80,Di:0},pos:[0,0,-5]},0.2)); console.log('trou traversant', Date.now()-t,'ms', r.length, closed(r));
t=Date.now(); r=union(r,S({type:'cyl',p:{D:8,H:10,Di:0},pos:[0,0,25]})); console.log('rebouché', Date.now()-t,'ms', V(r),'vs plein', V(G), closed(r));
