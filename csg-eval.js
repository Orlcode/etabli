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
//   - garder le commun → il ne reste rien
//
//  Mode « garder le commun » (intersection) : on ne garde de la pièce que
//  ce qui est aussi dans la forme. Les copies d'une même forme (répétition,
//  symétrie) portent le même « grp » : elles sont d'abord réunies, puis
//  la pièce est coupée une seule fois par l'ensemble.
// =====================================================================

import { fromPoly, toPoly, union, subtract, intersect } from './csg.js';
import { polyToTris } from './shapes.js';
import { healTJunctions } from './repair.js';

const overlap = (a, b) =>
  a.min[0] <= b.max[0] && b.min[0] <= a.max[0] &&
  a.min[1] <= b.max[1] && b.min[1] <= a.max[1] &&
  a.min[2] <= b.max[2] && b.min[2] <= a.max[2];

// shapes : [{ mode, pos, sizes, min, max }] → triangles de la pièce
export function evaluate(shapes, heal = false) {
  let result = null; // liste de polygones
  let box = null; // carton du résultat
  for (let i = 0; i < shapes.length; i++) {
    const s = shapes[i];
    if (s.mode === 'int') {
      // Toutes les copies de la même forme, réunies
      let tool = fromPoly(s);
      const tb = { min: s.min.slice(), max: s.max.slice() };
      while (s.grp != null && i + 1 < shapes.length && shapes[i + 1].mode === 'int' && shapes[i + 1].grp === s.grp) {
        const c = shapes[++i];
        tool = overlap(tb, c) ? union(tool, fromPoly(c)) : tool.concat(fromPoly(c));
        for (let k = 0; k < 3; k++) { tb.min[k] = Math.min(tb.min[k], c.min[k]); tb.max[k] = Math.max(tb.max[k], c.max[k]); }
      }
      if (!result) continue; // rien avant : rien à garder
      if (!overlap(box, tb)) { result = null; box = null; continue; }
      result = intersect(result, tool);
      for (let k = 0; k < 3; k++) { box.min[k] = Math.max(box.min[k], tb.min[k]); box.max[k] = Math.min(box.max[k], tb.max[k]); }
      if (!result.length) { result = null; box = null; }
      continue;
    }
    if (s.mode === 'add') {
      if (!result) { result = fromPoly(s); box = { min: s.min.slice(), max: s.max.slice() }; continue; }
      if (!overlap(box, s)) result = result.concat(fromPoly(s));
      else result = union(result, fromPoly(s));
      for (let k = 0; k < 3; k++) { box.min[k] = Math.min(box.min[k], s.min[k]); box.max[k] = Math.max(box.max[k], s.max[k]); }
    } else if (result && overlap(box, s)) {
      result = subtract(result, fromPoly(s));
    }
  }
  if (!result) return new Float32Array(0);
  const tris = polyToTris(toPoly(result));
  return heal ? healTJunctions(tris) : tris; // heal : étanche pour les slicers (seulement à l'export : c'est lent sur gros maillage)
}

// Calcul par « partie » (une partie = une couleur d'impression).
// Chaque partie garde ses formes « ajouter » ; les formes « creuser » et
// « garder le commun » s'appliquent à toutes les parties (un trou traverse tout).
export function evaluateParts(shapes, heal = false) {
  // Un corps = une couleur (part) ET, si la forme en donne un, son corps (body) :
  // deux corps de même couleur restent des pièces séparées (modèles : cadre, fond, lettres…)
  const keyOf = (s) => `${s.part || 0}|${s.body ?? ''}`;
  const parts = [];
  for (const s of shapes) if (s.mode === 'add' && !parts.some((p) => p.key === keyOf(s))) parts.push({ key: keyOf(s), part: s.part || 0, body: s.body });
  if (parts.length <= 1) return [{ part: parts[0]?.part || 0, body: parts[0]?.body, tris: evaluate(shapes, heal) }];
  return parts.map((p) => ({ part: p.part, body: p.body, tris: evaluate(shapes.filter((s) => s.mode !== 'add' || keyOf(s) === p.key), heal) }));
}
