import { convexHull } from '../hull.js';
import { buildShape, polyToTris } from '../shapes.js';
import { fromPoly, toPoly, intersect, union } from '../csg.js';
import { evaluate } from '../csg-eval.js';
import { volume } from '../geometry.js';
const M = new Map();
const B = (o) => buildShape({ rot: [0, 0, 0], mode: 'add', useJeu: false, ...o }, 0, M);
// hull d'une sphère : volume ≈ sphère polygonale
const sph = polyToTris(B({ type: 'sphere', p: { D: 20 }, pos: [0, 0, 10] }));
const pts = []; for (let i = 0; i < sph.length; i += 3) pts.push([sph[i], sph[i + 1], sph[i + 2]]);
let t = Date.now(); const h = convexHull(pts);
const hv = volume(new Float32Array(h.flat(2))); console.log('hull sphère', hv.toFixed(1), 'sphère', volume(sph).toFixed(1), h.length, 'faces', Date.now() - t, 'ms');
// encoche : cylindre Ø40 h20 avec une encoche rectangulaire 8x10x6 en bas sur le bord
const sh = (o) => { const p = B(o); return { mode: o.mode, part: 0, pos: p.pos, sizes: p.sizes, min: p.min, max: p.max }; };
const body = { type: 'cyl', mode: 'add', p: { D: 40, H: 20, Di: 0, c: 0, cb: 0 }, pos: [0, 0, 10] };
const notch = { type: 'box', mode: 'sub', p: { L: 8, l: 12, H: 6, r: 0, c: 0, cb: 0 }, pos: [0, -18, 3] };
const piece = evaluate([sh(body), sh(notch)]);
const full = volume(evaluate([sh(body)])), cut = volume(piece);
// remplissage : pavé 12x14x8 sur l'encoche, rogné à l'enveloppe locale de la pièce
const fill = B({ type: 'box', p: { L: 12, l: 14, H: 8, r: 0, c: 0, cb: 0 }, pos: [0, -17, 4] });
const lo = fill.min.map((v) => v - 8), hi = fill.max.map((v) => v + 8);
const near = []; for (let i = 0; i < piece.length; i += 3) { const p = [piece[i], piece[i + 1], piece[i + 2]]; if (p.every((v, k) => v >= lo[k] && v <= hi[k])) near.push(p); }
t = Date.now(); const hull = convexHull(near);
const hullPolys = fromPoly({ pos: new Float64Array(hull.flat(2)), sizes: new Uint32Array(hull.length).fill(3) });
const clipped = intersect(fromPoly(fill), hullPolys);
const res = union(fromPoly({ pos: new Float64Array(piece), sizes: new Uint32Array(piece.length / 9).fill(3) }), clipped);
console.log('encoche : plein', full.toFixed(1), 'entaillé', cut.toFixed(1), 'rempli', volume(polyToTris(toPoly(res))).toFixed(1), Date.now() - t, 'ms');
