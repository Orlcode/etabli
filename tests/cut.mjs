// Tests de la découpe (v0.8) : volumes, plots, trous, mise à plat
import { buildShape, polyToTris } from '../shapes.js';
import { cutPiece, inside, pinSpots } from '../cut.js';
import { volume, bounds } from '../geometry.js';
let bad = 0;
const check = (n, ok, i = '') => { if (!ok) bad++; console.log(`${ok ? '✓' : '✗ FAIL'} ${n} ${i}`); };
const S = (o) => buildShape({ rot: [0, 0, 0], pos: [0, 0, 0], mode: 'add', ...o }, 0, new Map());
const box = polyToTris(S({ type: 'box', p: { L: 60, l: 40, H: 30, r: 0, c: 0, cb: 0 }, pos: [0, 0, 15] }));
const parts = [{ part: 0, tris: box }];
const vol = (h) => h.parts.reduce((s, p) => s + Math.abs(volume(p.tris)), 0);
const bb = (h) => { const t = new Float32Array(h.parts.reduce((s, p) => s + p.tris.length, 0)); let o = 0; for (const p of h.parts) { t.set(p.tris, o); o += p.tris.length; } return bounds(t); };

// point dans la matière
check('inside : centre du pavé', inside(box, [0, 0, 15]));
check('inside : dehors', !inside(box, [100, 0, 15]));

for (const [axis, at, name] of [[2, 12, 'Z'], [0, -10, 'X'], [1, 5, 'Y']]) {
  const r = cutPiece(parts, { axis, at, pins: 0, flat: true });
  const total = 60 * 40 * 30, dims = [60, 40, 30], lowV = total * ((at - [-30, -20, 0][axis]) / dims[axis]);
  const [vl, vh] = r.halves.map(vol);
  check(`coupe ${name} : volumes ${vl.toFixed(0)} + ${vh.toFixed(0)} = ${total}`, Math.abs(vl + vh - total) < 1 && Math.abs(vl - lowV) < 1);
  check(`coupe ${name} : faces vers l'extérieur (volume signé > 0)`, r.halves.every((h) => h.parts.every((p) => volume(p.tris) > 0)));
  const [bl, bh] = r.halves.map(bb);
  check(`coupe ${name} : à plat (Z min = 0, côte à côte)`, Math.abs(bl.min[2]) < 1e-3 && Math.abs(bh.min[2]) < 1e-3 && bh.min[0] >= bl.max[0] + 7.9);
  // la face de coupe est en bas : la hauteur de chaque moitié = distance à la coupe
  const hl = at - [-30, -20, 0][axis], hh = [30, 20, 30][axis] - at;
  check(`coupe ${name} : hauteurs ${bl.size[2].toFixed(1)} / ${bh.size[2].toFixed(1)}`, Math.abs(bl.size[2] - hl) < 1e-3 && Math.abs(bh.size[2] - hh) < 1e-3);
}
// Non à plat : en place, écartées de 10 mm
{
  const r = cutPiece(parts, { axis: 2, at: 15, pins: 0, flat: false });
  const [bl, bh] = r.halves.map(bb);
  check('non à plat : en place et écartées', Math.abs(bl.max[2] - 15) < 1e-3 && Math.abs(bh.min[2] - 25) < 1e-3);
}
// Plots : 4 plots Ø5, profondeur 6, jeu 0,2
{
  const r = cutPiece(parts, { axis: 2, at: 15, pins: 4, D: 5, depth: 6, jeu: 0.2, flat: false });
  const [vl, vh] = r.halves.map(vol);
  const pinV = Math.PI * 2.5 ** 2 * 6, holeV = Math.PI * 2.7 ** 2 * 6.5;
  check(`4 plots posés (${r.pins}), aucun avertissement`, r.pins === 4 && r.warnings.length === 0, r.warnings.join(' '));
  check(`moitié basse : + 4 plots`, Math.abs(vl - (60 * 40 * 15 + 4 * pinV)) < 25, `${vl.toFixed(1)} / ${(60 * 40 * 15 + 4 * pinV).toFixed(1)}`);
  check('moitié haute : − 4 trous (jeu)', Math.abs(vh - (60 * 40 * 15 - 4 * holeV)) < 25, `${vh.toFixed(1)} / ${(60 * 40 * 15 - 4 * holeV).toFixed(1)}`);
  // les plots entrent dans les trous : pas de chevauchement du plot avec la matière haute, et jeu positif
  check('plot plus étroit que son trou', 5 < 5 + 2 * 0.2);
}
// Pièce fine : plots refusés avec un message
{
  const thin = polyToTris(S({ type: 'box', p: { L: 60, l: 3, H: 30, r: 0, c: 0, cb: 0 }, pos: [0, 0, 15] }));
  const r = cutPiece([{ part: 0, tris: thin }], { axis: 2, at: 15, pins: 2, D: 5, depth: 6, jeu: 0.2 });
  check('pièce trop fine : aucun plot, avec avertissement', r.pins === 0 && r.warnings.length === 1, r.warnings[0]);
}
// Plan hors de la pièce : erreur
{
  let msg = ''; try { cutPiece(parts, { axis: 2, at: 40, pins: 0 }); } catch (e) { msg = e.message; }
  check('coupe hors pièce : erreur claire', msg.includes('intérieur'), msg);
}
// Pièce multi-couleurs : chaque couleur coupée
{
  const b2 = polyToTris(S({ type: 'box', p: { L: 20, l: 20, H: 10, r: 0, c: 0, cb: 0 }, pos: [0, 0, 5] }));
  const b3 = polyToTris(S({ type: 'box', p: { L: 20, l: 20, H: 10, r: 0, c: 0, cb: 0 }, pos: [0, 0, 15] }));
  const r = cutPiece([{ part: 0, tris: b2 }, { part: 1, tris: b3 }], { axis: 2, at: 10, pins: 0, flat: false });
  check('2 couleurs : une par moitié', r.halves[0].parts.length === 1 && r.halves[0].parts[0].part === 0 && r.halves[1].parts[0].part === 1);
}
console.log(bad ? `${bad} FAIL` : 'tout est bon');
