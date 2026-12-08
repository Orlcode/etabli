// Agent : copies superposées (répétition avec écart 0 / rayon 0) : la pièce doit rester correcte
import { buildShape } from '../shapes.js';
import { evaluate } from '../csg-eval.js';
import { volume } from '../geometry.js';
const M=new Map();
const sh=(o)=>{const p=buildShape({rot:[0,0,0],pos:[0,0,0],mode:'add',useJeu:true,...o},0.2,M);return {mode:o.mode||'add',pos:p.pos,sizes:p.sizes,min:p.min,max:p.max}};
const closed=(t)=>{let s=[0,0,0];for(let i=0;i<t.length;i+=9){const u=[t[i+3]-t[i],t[i+4]-t[i+1],t[i+5]-t[i+2]],v=[t[i+6]-t[i],t[i+7]-t[i+1],t[i+8]-t[i+2]];s[0]+=u[1]*v[2]-u[2]*v[1];s[1]+=u[2]*v[0]-u[0]*v[2];s[2]+=u[0]*v[1]-u[1]*v[0];}return Math.hypot(...s)<1e-2?'fermé':'OUVERT'};
const B={type:'box',p:{L:20,l:10,H:10,r:0}};
let t=evaluate([sh(B),sh(B),sh(B)]); console.log('3 pavés superposés', volume(t).toFixed(1),'/2000', closed(t));
t=evaluate([sh(B),sh({...B,rot:[0,0,60]}),sh({...B,rot:[0,0,120]})]); console.log('étoile (cercle R0 tourné)', volume(t).toFixed(1), closed(t));
const base={type:'box',p:{L:40,l:40,H:10,r:0}}; const h={type:'cyl',mode:'sub',p:{D:5,H:10,Di:0}};
t=evaluate([sh(base),sh(h),sh(h),sh(h)]); console.log('3 trous superposés', volume(t).toFixed(1),'/~', (16000-Math.PI*2.61**2*10).toFixed(1), closed(t));
