import { buildShape } from '../shapes.js';
import { evaluate } from '../csg-eval.js';
import { analyze, rotationForAxis } from '../measure.js';
import { volume } from '../geometry.js';
const M = new Map();
const sh = (o) => { const p = buildShape({ rot: [0, 0, 0], useJeu: false, ...o }, 0, M); return { mode: o.mode, part: 0, pos: p.pos, sizes: p.sizes, min: p.min, max: p.max }; };
for (const tilt of [0, 30]) {
  const R = [tilt, 0, 0];
  // plaque 50x43x5 ; trou Ø3,2 traversant + fraisure Ø3,2→Ø6,4 sur 1,6 mm en haut
  const base = [
    { type: 'box', mode: 'add', p: { L: 50, l: 43, H: 5, r: 4, c: 0, cb: 0 }, pos: [0, 0, 2.5] },
    { type: 'cyl', mode: 'sub', p: { D: 3.2, H: 5, Di: 0, c: 0, cb: 0 }, pos: [15, 10, 2.5] },
    { type: 'cone', mode: 'sub', p: { D1: 3.2, D2: 6.4, H: 1.6 }, pos: [15, 10, 5 - 0.8] },
  ];
  // inclinaison : on tourne tout autour de l'origine (positions comprises)
  const rad = tilt * Math.PI / 180, rotP = ([x, y, z]) => [x, y * Math.cos(rad) - z * Math.sin(rad), y * Math.sin(rad) + z * Math.cos(rad)];
  const objs = base.map((o) => ({ ...o, pos: rotP(o.pos), rot: R }));
  const tris = evaluate(objs.map(sh));
  const full = volume(evaluate([sh(objs[0])]));
  const holeC = rotP([15, 10, 2.5]);
  const ax = rotP([0, 0, 1]);
  const find = (pred) => { for (let t = 0; t < tris.length / 9; t++) { const o = t * 9; const c = [0, 1, 2].map((k) => (tris[o + k] + tris[o + 3 + k] + tris[o + 6 + k]) / 3); const rel = c.map((v, k) => v - holeC[k]); const s = rel[0] * ax[0] + rel[1] * ax[1] + rel[2] * ax[2]; const rho = Math.hypot(...rel.map((v, k) => v - ax[k] * s)); const e1 = [3, 4, 5].map((k, i) => tris[o + k] - tris[o + i]), e2 = [6, 7, 8].map((k, i) => tris[o + k] - tris[o + i]); const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const ln = Math.hypot(...n); const na = Math.abs((n[0] * ax[0] + n[1] * ax[1] + n[2] * ax[2]) / ln); if (pred(s, rho, na)) return [t, c]; } };
  for (const [label, pred] of [['paroi', (s, rho, na) => Math.abs(rho - 1.6) < 0.1 && s < 0.5 && na < 0.1], ['fraisure', (s, rho, na) => s > 1.75 && rho > 2 && rho < 3 && na > 0.3 && na < 0.9]]) {
    const f = find(pred);
    if (!f) { console.log(tilt, label, 'triangle introuvable'); continue; }
    const r = analyze(tris, f[0], f[1]);
    if (r.kind !== 'cyl') { console.log(tilt, label, 'PLAN', r.region.length, f[1]); continue; }
    const segs = (r.segments || []).map((g) => `${g.type} Ø${(2 * g.r0).toFixed(2)}→Ø${(2 * g.r1).toFixed(2)} sur ${(g.s1 - g.s0).toFixed(2)}`);
    // bouchage comme l'appli
    const plugs = r.segments.map((g) => {
      const a = r.axis, H = g.s1 - g.s0, rB = g.r0 + 0.2, rT = g.r1 + 0.2;
      const off = [0, 1, 2].map((k) => { const sk = Math.sqrt(Math.max(0, 1 - a[k] * a[k])); const lo = Math.min(-a[k] * H / 2 - rB * sk, a[k] * H / 2 - rT * sk), hi = Math.max(-a[k] * H / 2 + rB * sk, a[k] * H / 2 + rT * sk); return (lo + hi) / 2; });
      const mid = [0, 1, 2].map((k) => r.base[k] + a[k] * ((g.s0 + g.s1) / 2) + off[k]), rot = rotationForAxis(a);
      return g.type === 'cone' ? { type: 'cone', mode: 'add', p: { D1: 2 * g.r0 + 0.4, D2: 2 * g.r1 + 0.4, H }, pos: mid, rot } : { type: 'cyl', mode: 'add', p: { D: 2 * g.r0 + 0.4, H, Di: 0, c: 0, cb: 0 }, pos: mid, rot };
    });
    if (tilt) console.log('   base', r.base.map(v=>v.toFixed(3)), 'attendu', rotP([15,10,0]).map(v=>v.toFixed(3)), 'segments', JSON.stringify(r.segments.map(g=>[g.type,+g.s0.toFixed(3),+g.s1.toFixed(3),+(2*g.r0).toFixed(3),+(2*g.r1).toFixed(3)])));
    const filled = volume(evaluate([...objs, ...plugs].map(sh)));
    console.log(`incl ${tilt}° · touché ${label} → ${r.kind} trou=${r.hole} axe=${r.axis.map((v) => v.toFixed(3))} | ${segs.join(' + ')} | volume plein ${full.toFixed(1)} percé ${volume(tris).toFixed(1)} rebouché ${filled.toFixed(1)}`);
  }
}
