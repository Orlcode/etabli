// Agent : renommage des cotes dans les formules + bords travaillés en mode « creuser » (pièce fermée)
import { renameInFormula, usesName, applyFormulas } from '../expr.js';
import { buildShape } from '../shapes.js';
import { evaluate } from '../csg-eval.js';
import { volume } from '../geometry.js';
let fails = 0;
const eq = (name, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); if (!ok) fails++; console.log(ok ? 'OK ' : 'ÉCHEC', name, JSON.stringify(a)); };
eq('renommer ep→x', renameInFormula('=ep2+ep*2-(ep)', 'ep', 'x'), '=ep2+x*2-(x)');
eq('renommer accent', renameInFormula('=épaisseur/2', 'épaisseur', 'e'), '=e/2');
eq('usesName exact', [usesName('=ep2+1', 'ep'), usesName('=ep2+1', 'ep2'), usesName('=3ep', 'ep')], [false, true, true]);
// applyFormulas avec vérification : la valeur impossible est refusée, l'ancienne gardée
const pr = { vars: [{ name: 'a', value: 5 }], objects: [{ name: 'P', type: 'box', p: { L: 10 }, pos: [0, 0, 0], ex: { 'p.L': '=a-10', 'pos.0': '=a-10' } }] };
const errs = applyFormulas(pr, (o, k, v) => (v <= 0 ? 'trop petit' : null));
eq('formule négative refusée', [pr.objects[0].p.L, pr.objects[0].pos[0], errs.length], [10, -5, 1]);
// bords en mode creuser
const M = new Map();
const sh = (o) => { const p = buildShape({ rot: [0, 0, 0], pos: [0, 0, 0], mode: 'add', useJeu: true, ...o }, 0.2, M); return { mode: o.mode || 'add', pos: p.pos, sizes: p.sizes, min: p.min, max: p.max }; };
const closed = (t) => { let s = [0, 0, 0]; for (let i = 0; i < t.length; i += 9) { const u = [t[i + 3] - t[i], t[i + 4] - t[i + 1], t[i + 5] - t[i + 2]], v = [t[i + 6] - t[i], t[i + 7] - t[i + 1], t[i + 8] - t[i + 2]]; s[0] += u[1] * v[2] - u[2] * v[1]; s[1] += u[2] * v[0] - u[0] * v[2]; s[2] += u[0] * v[1] - u[1] * v[0]; } return Math.hypot(...s) < 1e-2; };
const base = { type: 'box', p: { L: 40, l: 40, H: 10, r: 0 } };
for (const [name, o] of [
  ['trou chanfreiné', { type: 'cyl', mode: 'sub', p: { D: 10, H: 10, Di: 0, c: 2, cb: 0 }, f: { edge: 'chamfer' } }],
  ['trou bord arrondi énorme', { type: 'cyl', mode: 'sub', p: { D: 10, H: 10, Di: 0, c: 50, cb: 50 }, f: { edge: 'fillet' } }],
  ['poche arrondie', { type: 'box', mode: 'sub', p: { L: 20, l: 20, H: 6, r: 3, c: 2, cb: 2 }, f: { edge: 'fillet' }, pos: [0, 0, 3] }],
  ['tube chanfreiné (bord ignoré)', { type: 'cyl', mode: 'sub', p: { D: 20, H: 10, Di: 10, c: 2, cb: 2 } }],
]) {
  const t = evaluate([sh(base), sh(o)]);
  const ok = closed(t) && volume(t) < 16000 && volume(t) > 0;
  if (!ok) fails++;
  console.log(ok ? 'OK ' : 'ÉCHEC', name, volume(t).toFixed(1), closed(t) ? 'fermé' : 'OUVERT');
}
process.exit(fails ? 1 : 0);
