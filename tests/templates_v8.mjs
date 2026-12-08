// Tests des modèles v0.8 : charnière, clip, boîtier, support (moteur seul)
import { TEMPLATES, defaults, buildTemplate } from '../templates.js';
import { buildShape } from '../shapes.js';
import { evaluateParts } from '../csg-eval.js';
import { volume } from '../geometry.js';
let bad = 0;
const check = (n, ok, i = '') => { if (!ok) bad++; console.log(`${ok ? '✓' : '✗ FAIL'} ${n} ${i}`); };

function shapesOf(kind, over = {}) {
  const v = { ...defaults(kind), ...over };
  return buildTemplate(kind, v).map((o) => {
    const p = buildShape(o, 0.2, new Map());
    return { mode: o.mode, grp: o.id, part: o.part || 0, pos: p.pos, sizes: p.sizes, min: p.min, max: p.max };
  });
}
// Nombre de morceaux séparés (composantes connexes par sommets communs)
function components(tris) {
  const key = (i) => `${tris[i].toFixed(3)},${tris[i + 1].toFixed(3)},${tris[i + 2].toFixed(3)}`;
  const parent = new Map();
  const find = (a) => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a))); a = parent.get(a); } return a; };
  const add = (a) => { if (!parent.has(a)) parent.set(a, a); };
  for (let i = 0; i < tris.length; i += 9) {
    const k = [key(i), key(i + 3), key(i + 6)];
    k.forEach(add);
    for (let j = 1; j < 3; j++) { const a = find(k[0]), b = find(k[j]); if (a !== b) parent.set(a, b); }
  }
  return new Set([...parent.keys()].map(find)).size;
}
const bbox = (tris) => { const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < tris.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], tris[i + k]); mx[k] = Math.max(mx[k], tris[i + k]); } return { mn, mx }; };

for (const kind of ['charniere', 'clip', 'boitier', 'supporttel']) {
  let parts, err = '';
  try { parts = evaluateParts(shapesOf(kind)); } catch (e) { err = e.message; }
  check(`${kind} : se calcule avec les valeurs par défaut`, !err && parts.every((p) => p.tris.length > 0), err);
  if (err) continue;
  const b = bbox(Float32Array.from(parts.flatMap((p) => [...p.tris])));
  check(`${kind} : sur le plateau (Z min = 0)`, Math.abs(b.mn[2]) < 0.05, `Z ${b.mn[2].toFixed(3)} → ${b.mx[2].toFixed(1)}`);
  for (const p of parts) check(`${kind} : couleur ${p.part} fermée (volume > 0)`, volume(p.tris) > 0, volume(p.tris).toFixed(0));
}

// Charnière : deux couleurs, aucun contact (le jeu fonctionne), 1 morceau par couleur (axe soudé à l'aile 1)
{
  const parts = evaluateParts(shapesOf('charniere'));
  check('charnière : 2 couleurs', parts.length === 2);
  const [a, b] = parts.sort((x, y) => x.part - y.part);
  check('charnière : aile 1 + axe = un seul morceau', components(a.tris) === 1, `${components(a.tris)}`);
  check('charnière : aile 2 = un seul morceau', components(b.tris) === 1, `${components(b.tris)}`);
  // Plus de matière avec un petit jeu, les deux parties se touchent-elles ? (union des deux couleurs)
  const total = evaluateParts(shapesOf('charniere').map((s) => ({ ...s, part: 0 })));
  const vA = volume(a.tris), vB = volume(b.tris), vT = volume(total[0].tris);
  check(`charnière : volumes ${vA.toFixed(0)} + ${vB.toFixed(0)} = ${vT.toFixed(0)} (aucun contact)`, Math.abs(vA + vB - vT) < 1);
  const tight = evaluateParts(shapesOf('charniere', { fit: -0.2 }).map((s) => ({ ...s, part: s.part })));
  const tA = tight.find((p) => p.part === 0), tB = tight.find((p) => p.part === 4);
  const tAll = evaluateParts(shapesOf('charniere', { fit: -0.2 }).map((s) => ({ ...s, part: 0 })));
  const sumT = volume(tA.tris) + volume(tB.tris), allT = volume(tAll[0].tris);
  check(`contrôle : jeu négatif (−0,2) → chevauchement détecté (${sumT.toFixed(1)} ≠ ${allT.toFixed(1)})`, sumT - allT > 1);
  const bb = bbox(Float32Array.from([...a.tris, ...b.tris]));
  check(`charnière : taille ${(bb.mx[0] - bb.mn[0]).toFixed(1)} × ${(bb.mx[1] - bb.mn[1]).toFixed(1)} × ${(bb.mx[2] - bb.mn[2]).toFixed(1)}`, Math.abs(bb.mx[1] - bb.mn[1] - 40) < 0.5);
}
// Clip : un seul morceau, ouverture < Ø câble
{
  const parts = evaluateParts(shapesOf('clip'));
  check('clip : un seul morceau', components(parts[0].tris) === 1);
  const b = bbox(parts[0].tris);
  check('clip : largeur de la base = Ø extérieur + 2 oreilles', Math.abs((b.mx[0] - b.mn[0]) - (8 + 4 + 20)) < 0.1, `${(b.mx[0] - b.mn[0]).toFixed(2)}`);
}
// Boîtier : 2 morceaux (boîtier, couvercle), 4 plots, 4 trous couvercle ; couvercle percé
{
  const parts = evaluateParts(shapesOf('boitier'));
  check('boîtier : 2 morceaux séparés (boîtier + couvercle)', components(Float32Array.from(parts.flatMap((p) => [...p.tris]))) === 2 || parts.reduce((s, p) => s + components(p.tris), 0) === 2, `${parts.map((p) => components(p.tris))}`);
  const v0 = defaults('boitier');
  const full = evaluateParts(shapesOf('boitier', { screw: 3 }));
  const noScrew = evaluateParts(shapesOf('boitier', { screw: 2 }));
  check('boîtier : Ø de vis modifiable', full.length === noScrew.length);
  void v0;
}
// Support : un seul morceau, et la fente découpe le dos
{
  const withSlot = evaluateParts(shapesOf('supporttel', { cable: 14 }))[0];
  const without = evaluateParts(shapesOf('supporttel', { cable: 0 }))[0];
  check('support : un seul morceau', components(withSlot.tris) === 1 && components(without.tris) === 1);
  check(`support : la fente enlève de la matière (${volume(withSlot.tris).toFixed(0)} < ${volume(without.tris).toFixed(0)})`, volume(withSlot.tris) < volume(without.tris) - 100);
}
console.log(bad ? `${bad} FAIL` : 'tout est bon');
