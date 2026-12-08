// =====================================================================
//  csg-eval.js — Enchaîner les formes pour obtenir la pièce
// ---------------------------------------------------------------------
//  Reçoit la liste des formes déjà fabriquées (dans l'ordre), et les
//  enchaîne : la 1re forme « ajouter » sert de départ, puis chaque forme
//  s'ajoute ou se soustrait au résultat.
//
//  Optimisation : si deux formes ne se touchent pas (leurs « cartons »
//  ne se croisent pas), pas besoin du calcul lourd :
//   - ajouter  → on met simplement les deux ensemble
//   - creuser  → il n'y a rien à creuser, on passe
// =====================================================================

import { fromPoly, toPoly, union, subtract } from './csg.js';
import { polyToTris } from './shapes.js';

const overlap = (a, b) =>
  a.min[0] <= b.max[0] && b.min[0] <= a.max[0] &&
  a.min[1] <= b.max[1] && b.min[1] <= a.max[1] &&
  a.min[2] <= b.max[2] && b.min[2] <= a.max[2];

// shapes : [{ mode, pos, sizes, min, max }] → triangles de la pièce
export function evaluate(shapes) {
  let result = null; // liste de polygones
  let box = null; // carton du résultat
  for (const s of shapes) {
    if (s.mode === 'add') {
      if (!result) { result = fromPoly(s); box = { min: s.min.slice(), max: s.max.slice() }; continue; }
      if (!overlap(box, s)) result = result.concat(fromPoly(s));
      else result = union(result, fromPoly(s));
      for (let k = 0; k < 3; k++) { box.min[k] = Math.min(box.min[k], s.min[k]); box.max[k] = Math.max(box.max[k], s.max[k]); }
    } else if (result && overlap(box, s)) {
      result = subtract(result, fromPoly(s));
    }
  }
  return result ? polyToTris(toPoly(result)) : new Float32Array(0);
}

// Calcul par « partie » (une partie = une couleur d'impression).
// Chaque partie garde ses formes « ajouter » ; les formes « creuser »
// s'appliquent à toutes les parties (un trou traverse tout).
export function evaluateParts(shapes) {
  const parts = [];
  for (const s of shapes) if (s.mode === 'add' && !parts.includes(s.part || 0)) parts.push(s.part || 0);
  if (parts.length <= 1) return [{ part: parts[0] || 0, tris: evaluate(shapes) }];
  return parts.map((p) => ({ part: p, tris: evaluate(shapes.filter((s) => s.mode === 'sub' || (s.part || 0) === p)) }));
}
