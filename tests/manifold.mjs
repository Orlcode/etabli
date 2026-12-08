// Étanchéité : arêtes partagées par autre chose que 2 triangles (comme un slicer)
// Vérifie pour chaque modèle, en export « tout fusionné » (STL) et par parties (3MF),
// que le résultat est étanche et que volume / taille n'ont pas changé par rapport au calcul brut.
import { TEMPLATES, defaults, buildTemplate } from '../templates.js';
import { buildShape, SHAPES, defaultFields } from '../shapes.js';
import { evaluate, evaluateParts } from '../csg-eval.js';
import { volume, bounds } from '../geometry.js';

export function edgeStats(tris, tol = 1e-4) {
  const q = (x) => Math.round(x / tol);
  const vid = new Map();
  const id = (i) => { const k = `${q(tris[i])},${q(tris[i + 1])},${q(tris[i + 2])}`; if (!vid.has(k)) vid.set(k, vid.size); return vid.get(k); };
  const E = new Map();
  let degenerate = 0;
  for (let t = 0; t < tris.length; t += 9) {
    const v = [id(t), id(t + 3), id(t + 6)];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) { degenerate++; continue; }
    for (let k = 0; k < 3; k++) {
      const a = v[k], b = v[(k + 1) % 3];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      const e = E.get(key) || { n: 0, dir: 0 };
      e.n++; e.dir += a < b ? 1 : -1; E.set(key, e);
    }
  }
  let open = 0, over = 0, flipped = 0;
  for (const e of E.values()) { if (e.n === 1) open++; else if (e.n > 2) over++; else if (e.dir !== 0) flipped++; }
  return { tris: tris.length / 9, open, over, flipped, degenerate };
}

export function shapesOf(kind, over = {}, jeu = 0.2) {
  const v = { ...defaults(kind), ...over };
  return buildTemplate(kind, v).map((o) => {
    const p = buildShape(o, jeu, new Map());
    return { mode: o.mode, grp: o.id, part: o.part || 0, pos: p.pos, sizes: p.sizes, min: p.min, max: p.max };
  });
}

const mk = (type, mode, p, pos, extra = {}) => {
  const o = { id: Math.random(), type, mode, p, pos, rot: [0, 0, 0], ...extra };
  const s = buildShape(o, 0, new Map());
  return { mode, grp: o.id, part: 0, pos: s.pos, sizes: s.sizes, min: s.min, max: s.max };
};

export function cases() {
  const out = [];
  for (const kind of Object.keys(TEMPLATES)) {
    try { out.push([`modèle ${kind}`, shapesOf(kind)]); } catch { /* le texte demande un canvas : testé dans le navigateur */ }
  }
  const box = (L, l, H, pos) => mk('box', 'add', { L, l, H, r: 0, c: 0, cb: 0 }, pos);
  const cyl = (D, H, pos, mode = 'add') => mk('cyl', mode, { D, H, Di: 0, c: 0, cb: 0 }, pos);
  out.push(['pavé + trou', [box(40, 20, 10, [0, 0, 5]), cyl(5, 20, [5, 0, 5], 'sub')]]);
  out.push(['2 pavés empilés', [box(40, 20, 10, [0, 0, 5]), box(20, 20, 10, [10, 0, 15])]]);
  out.push(['pavé + 3 trous + rainure', [box(60, 30, 10, [0, 0, 5]), cyl(4, 20, [-15, 0, 5], 'sub'), cyl(4, 20, [0, 5, 5], 'sub'), cyl(6, 20, [15, -5, 5], 'sub'), mk('box', 'sub', { L: 70, l: 3, H: 4, r: 0, c: 0, cb: 0 }, [0, 0, 9])]]);
  out.push(['cylindres croisés', [cyl(10, 30, [0, 0, 15]), mk('cyl', 'add', { D: 10, H: 30, Di: 0, c: 0, cb: 0 }, [0, 0, 15], { rot: [90, 0, 0] })]]);
  out.push(['sphère + cône', [mk('sphere', 'add', { D: 20 }, [0, 0, 10]), mk('cone', 'sub', { D1: 12, D2: 0, H: 15 }, [0, 0, 20])]]);
  // toutes les formes de la mallette, avec leurs réglages par défaut, seules puis percées
  const dflt = (type, mode = 'add', extra = {}) => {
    const p = {}; for (const [k, , v] of SHAPES[type].params) p[k] = v;
    return mk(type, mode, { ...p, ...(extra.p || {}) }, [0, 0, 10], { f: { ...defaultFields(type), ...(extra.f || {}) }, ...(extra.o || {}) });
  };
  for (const type of ['box', 'cyl', 'cone', 'sphere', 'prism', 'thread', 'sketch']) {
    try {
      out.push([`forme ${type}`, [dflt(type)]]);
      out.push([`forme ${type} + trou`, [dflt(type), cyl(3, 80, [0.7, 0.3, 10], 'sub')]]);
    } catch (e) { console.log(`- forme ${type} ignorée (${e.message.slice(0, 50)})`); }
  }
  try { out.push(['esquisse en révolution', [dflt('sketch', 'add', { f: { op: 'revolve' } })]]); } catch (e) { console.log('- révolution ignorée', e.message); }
  try { out.push(['pavé + trou de vis fraisé', [box(30, 30, 10, [0, 0, 5]), mk('screw', 'sub', { H: 12, Hh: 0 }, [0, 0, 10], { f: { ...defaultFields('screw'), kind: 'fraise' } })]]); } catch (e) { console.log('- vis ignorée', e.message); }
  try { out.push(['pavé + taraudage', [box(30, 30, 12, [0, 0, 6]), mk('thread', 'sub', { D: 10, P: 1.5, H: 12, T: 0, Di: 0 }, [0, 0, 6], { f: defaultFields('thread') })]]); } catch (e) { console.log('- taraudage ignoré', e.message); }
  try { out.push(['pavé arrondi + bords + coque', [mk('box', 'add', { L: 40, l: 30, H: 20, r: 5, c: 1.5, cb: 1 }, [0, 0, 10], { f: defaultFields('box'), shell: { t: 2, open: 'top' } })]]); } catch (e) { console.log('- coque ignorée', e.message); }
  return out;
}

if (process.argv[1].endsWith('manifold.mjs')) {
  let bad = 0;
  const check = (n, ok, i = '') => { if (!ok) bad++; console.log(`${ok ? '✓' : '✗ FAIL'} ${n} ${i}`); };
  for (const [name, shapes] of cases()) {
    const raw = evaluate(shapes, false), fixed = evaluate(shapes, true);
    const sr = edgeStats(raw), sf = edgeStats(fixed);
    const vr = volume(raw), vf = volume(fixed);
    const br = bounds(raw), bf = bounds(fixed);
    const same = Math.abs(vf - vr) <= 1e-4 * Math.abs(vr) + 1e-3 && br.min.every((v, i) => Math.abs(v - bf.min[i]) < 1e-3) && br.max.every((v, i) => Math.abs(v - bf.max[i]) < 1e-3);
    check(`${name} : étanche (fusionné)`, sf.open === 0 && sf.over === 0 && sf.flipped === 0, `avant ${sr.open} ouvertes (dégénérés ${sr.degenerate}) → ${JSON.stringify(sf)}`);
    check(`${name} : volume et taille inchangés`, same, `${vr.toFixed(2)} → ${vf.toFixed(2)}`);
    for (const p of evaluateParts(shapes, true)) {
      const s = edgeStats(p.tris);
      check(`${name} : partie ${p.part} étanche`, s.open === 0 && s.over === 0 && s.flipped === 0, JSON.stringify(s));
    }
  }
  console.log(bad ? `${bad} échec(s)` : 'tout est bon');
  process.exit(bad ? 1 : 0);
}
