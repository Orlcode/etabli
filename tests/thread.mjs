// Tests du filetage (v0.6) : surface fermée, volume, opérations booléennes
import { buildShape, polyToTris, threadProfile } from '../shapes.js';
import { fromPoly, toPoly, union, subtract } from '../csg.js';
import { volume } from '../geometry.js';
const M = new Map();
const S = (o) => buildShape({ rot: [0, 0, 0], pos: [0, 0, 0], mode: 'add', ...o }, 0.2, M);
const F = { prof: 'iso', starts: '1', hand: 'right', cham: true };
let bad = 0;
const check = (name, ok, info = '') => { if (!ok) bad++; console.log(`${ok ? '✓' : '✗ FAIL'} ${name} ${info}`); };

// Surface fermée : chaque arête est partagée par exactement 2 faces, dans les deux sens
function closed(poly) {
  const t = polyToTris(poly), E = new Map();
  const k = (i) => `${t[i].toFixed(5)},${t[i + 1].toFixed(5)},${t[i + 2].toFixed(5)}`;
  for (let i = 0; i < t.length; i += 9) {
    const v = [k(i), k(i + 3), k(i + 6)];
    for (let e = 0; e < 3; e++) { const a = v[e], b = v[(e + 1) % 3]; E.set(`${a}|${b}`, (E.get(`${a}|${b}`) || 0) + 1); }
  }
  let open = 0;
  for (const [key, c] of E) { const [a, b] = key.split('|'); if (c !== 1 || E.get(`${b}|${a}`) !== 1) open++; }
  return open;
}
const tvol = (poly) => volume(polyToTris(poly));

const cases = [
  ['M10 plein', { D: 10, P: 1.5, H: 15, T: 0, Di: 0 }, F],
  ['M10 sans chanfrein', { D: 10, P: 1.5, H: 15, T: 0, Di: 0 }, { ...F, cham: false }],
  ['M8 creux Ø3', { D: 8, P: 1.25, H: 10, T: 0, Di: 3 }, F],
  ['M20 trapèze 2 filets', { D: 20, P: 3, H: 12, T: 0, Di: 0 }, { ...F, prof: 'trap', starts: '2' }],
  ['M10 à gauche', { D: 10, P: 1.5, H: 15, T: 0, Di: 0 }, { ...F, hand: 'left' }],
  ['M10 3 tours en haut', { D: 10, P: 1.5, H: 15, T: 3, Di: 0 }, F],
  ['bocal Ø40 pas 4, 4 filets', { D: 40, P: 4, H: 10, T: 0, Di: 34 }, { ...F, starts: '4', prof: 'trap' }],
];
for (const [name, p, f] of cases) {
  const poly = S({ type: 'thread', p, f });
  const pr = threadProfile(p.P, f.prof);
  const rm = p.D / 2 - pr.depth, ri = (p.Di || 0) / 2;
  // Volume attendu : entre le cylindre du fond du filet et celui du sommet
  const vMin = Math.PI * (rm * rm - ri * ri) * p.H, vMax = Math.PI * ((p.D / 2) ** 2 - ri * ri) * p.H;
  const v = tvol(poly), o = closed(poly);
  check(`${name} : surface fermée`, o === 0, `(arêtes ouvertes : ${o}, faces : ${poly.sizes.length})`);
  check(`${name} : volume ${v.toFixed(0)} entre ${vMin.toFixed(0)} et ${vMax.toFixed(0)}`, v > vMin && v < vMax);
  check(`${name} : taille`, Math.abs(poly.max[2] - poly.min[2] - p.H) < 1e-6 && poly.max[0] <= p.D / 2 + 1e-6, `${poly.min.map((x) => x.toFixed(2))} ${poly.max.map((x) => x.toFixed(2))}`);
}
// Filet plein sans chanfrein : volume ≈ moyenne du profil (ISO : ~ 1/2 entre les 2 cylindres sur la moitié de la surface)
{
  const p = { D: 10, P: 1.5, H: 15, T: 0, Di: 0 };
  const pr = threadProfile(1.5, 'iso'), rm = 5 - pr.depth;
  // Aire moyenne : ∫ π r(u)² du / P
  let a = 0; const N = 3000;
  for (let i = 0; i < N; i++) { const u = ((i + 0.5) / N) * 1.5; const r = u < pr.root ? rm : u < pr.root + pr.flank ? rm + (u - pr.root) / pr.flank * pr.depth : u < pr.root + pr.flank + pr.crest ? 5 : 5 - (u - pr.root - pr.flank - pr.crest) / pr.flank * pr.depth; a += Math.PI * r * r; }
  const exp = (a / N) * 15, v = tvol(S({ type: 'thread', p, f: { ...F, cham: false } }));
  check('M10 : volume ≈ profil théorique', Math.abs(v - exp) / exp < 0.01, `${v.toFixed(1)} / ${exp.toFixed(1)}`);
}
// Taraudage (mode creuse, jeu 0,2) dans un pavé, puis vis dans l'écrou : pas de contact si le jeu suffit
{
  const box = S({ type: 'box', p: { L: 20, l: 20, H: 10, r: 0 } });
  const tap = S({ type: 'thread', mode: 'sub', p: { D: 10, P: 1.5, H: 10, T: 0, Di: 0 }, f: F });
  let t = Date.now();
  const nut = subtract(fromPoly(box), fromPoly(tap));
  const vn = volume(polyToTris(toPoly(nut)));
  check('écrou M10 : volume plausible', vn > 4000 - Math.PI * 5.2 * 5.2 * 10 && vn < 4000 - Math.PI * 4.2 * 4.2 * 10, `${vn.toFixed(1)} (${Date.now() - t} ms)`);
  const screw = S({ type: 'thread', p: { D: 10, P: 1.5, H: 10, T: 0, Di: 0 }, f: { ...F, cham: false } });
  // La vis tourne d'un peu pour être « en face » : elle ne doit pas toucher l'écrou (jeu)
  const inter = subtract(fromPoly(screw), subtract(fromPoly(S({ type: 'cyl', p: { D: 30, H: 12, Di: 0 } })), nut));
  const vi = Math.abs(volume(polyToTris(toPoly(inter))));
  check('vis M10 dans écrou M10 (jeu 0,2) : pas de chevauchement', vi < 1, `${vi.toFixed(3)} mm³`);
  // Contrôle : une vis trop grosse (Ø 10,6) doit, elle, toucher l'écrou
  const big = S({ type: 'thread', p: { D: 10.6, P: 1.5, H: 10, T: 0, Di: 0 }, f: { ...F, cham: false } });
  const vb = Math.abs(volume(polyToTris(toPoly(subtract(fromPoly(big), subtract(fromPoly(S({ type: 'cyl', p: { D: 30, H: 12, Di: 0 } })), nut))))));
  check('contrôle : vis Ø10,6 dans écrou M10 : chevauchement détecté', vb > 5, `${vb.toFixed(1)} mm³`);
  t = Date.now();
  const head = S({ type: 'cyl', p: { D: 16, H: 5, Di: 0 }, pos: [0, 0, -7.5] });
  const u = union(fromPoly(head), fromPoly(screw));
  const vu = volume(polyToTris(toPoly(u))), ve = tvol(head) + tvol(screw);
  check('tête + vis : volume de l\'union', Math.abs(vu - ve) < 1, `${vu.toFixed(1)} / ${ve.toFixed(1)} (${Date.now() - t} ms)`);
}
// Erreurs claires
for (const [name, p] of [['pas trop grand', { D: 3, P: 3, H: 5, T: 0, Di: 0 }], ['Ø intérieur trop grand', { D: 10, P: 1.5, H: 5, T: 0, Di: 9 }]]) {
  let msg = '';
  try { S({ type: 'thread', p, f: F }); } catch (e) { msg = e.message; }
  check(`erreur « ${name} »`, msg.length > 0, msg);
}
console.log(bad ? `${bad} FAIL` : 'tout est bon');
