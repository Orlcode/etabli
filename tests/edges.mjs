import { buildShape, polyToTris } from '../shapes.js';
import { volume } from '../geometry.js';
const M=new Map();
const V=(o)=>{const t=polyToTris(buildShape({rot:[0,0,0],pos:[0,0,0],mode:'add',...o},0,M)); let s=[0,0,0];for(let i=0;i<t.length;i+=9){const u=[t[i+3]-t[i],t[i+4]-t[i+1],t[i+5]-t[i+2]],v=[t[i+6]-t[i],t[i+7]-t[i+1],t[i+8]-t[i+2]];s[0]+=u[1]*v[2]-u[2]*v[1];s[1]+=u[2]*v[0]-u[0]*v[2];s[2]+=u[0]*v[1]-u[1]*v[0];} return volume(t).toFixed(1)+(Math.hypot(...s)<1e-4?' fermé':' OUVERT')};
console.log('pavé chanfrein 2 haut', V({type:'box',p:{L:40,l:20,H:10,r:0,c:2,cb:0},f:{edge:'chamfer'}}), 'attendu', (8000 - 2*(2*2/2)*(40+20) + 4*(8/3)).toFixed(1));
console.log('pavé arrondi 2 haut + bas', V({type:'box',p:{L:40,l:20,H:10,r:3,c:2,cb:2},f:{edge:'fillet'}}));
console.log('pavé r0 avec arrondi', V({type:'box',p:{L:40,l:20,H:10,r:0,c:3,cb:0.6},f:{edge:'fillet'}}));
console.log('cyl chanfrein', V({type:'cyl',p:{D:20,H:10,Di:0,c:1,cb:1},f:{edge:'chamfer'}}), 'cyl plein', V({type:'cyl',p:{D:20,H:10,Di:0,c:0,cb:0}}));
console.log('ancien pavé sans f', V({type:'box',p:{L:40,l:20,H:10,r:0}}));
