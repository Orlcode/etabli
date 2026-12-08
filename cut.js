// =====================================================================
//  cut.js — Couper la pièce en deux, avec des plots d'assemblage
// ---------------------------------------------------------------------
//  Coupe la pièce par un plan (axe X, Y ou Z à la position « at »).
//  Option « plots » : de petits cylindres sortent de la moitié du bas
//  (côté négatif) et entrent dans des trous de la moitié du haut
//  (côté positif). Le trou est un peu plus large (le jeu de la pièce).
//
//  Les plots ne sont placés que là où il y a assez de matière des deux
//  côtés de la coupe (test par lancer de rayon) ; sinon ils sont ignorés
//  et on le dit.
// =====================================================================

import { fromPoly, toPoly, union, subtract, intersect } from './csg.js';
import { buildShape, polyToTris } from './shapes.js';
import { bounds } from './geometry.js';

const M = new Map();
const BIG = 20000;
const trisToPoly = (t) => ({ pos: Float64Array.from(t), sizes: new Uint32Array(t.length / 9).fill(3) });
const listTris = (list) => polyToTris(toPoly(list));

// Grand pavé qui couvre [lo, hi] sur l'axe, et tout le reste de l'espace sinon
function slab(axis, lo, hi) {
  const dims = [BIG, BIG, BIG];
  dims[axis] = hi - lo;
  const pos = [0, 0, 0];
  pos[axis] = (lo + hi) / 2;
  return buildShape({ type: 'box', mode: 'add', p: { L: dims[0], l: dims[1], H: dims[2], r: 0, c: 0, cb: 0 }, pos, rot: [0, 0, 0] }, 0, M);
}

// Cylindre dont l'axe est « axis », entre les positions from et to sur cet axe
function pin(axis, from, to, D, u, v) {
  const others = [0, 1, 2].filter((k) => k !== axis);
  const pos = [0, 0, 0];
  pos[axis] = (from + to) / 2;
  pos[others[0]] = u;
  pos[others[1]] = v;
  const rot = axis === 0 ? [0, 90, 0] : axis === 1 ? [90, 0, 0] : [0, 0, 0];
  return buildShape({ type: 'cyl', mode: 'add', p: { D, H: to - from, Di: 0, c: 0, cb: 0 }, pos, rot }, 0, M);
}

// Le point est-il dans la matière ? (lancer de rayon, nombre de croisements impair)
export function inside(tris, p) {
  const d = [0.5773, 0.4131, 0.7071], inv = 1 / Math.hypot(...d);
  const dx = d[0] * inv, dy = d[1] * inv, dz = d[2] * inv;
  let hits = 0;
  for (let i = 0; i < tris.length; i += 9) {
    const ax = tris[i], ay = tris[i + 1], az = tris[i + 2];
    const e1x = tris[i + 3] - ax, e1y = tris[i + 4] - ay, e1z = tris[i + 5] - az;
    const e2x = tris[i + 6] - ax, e2y = tris[i + 7] - ay, e2z = tris[i + 8] - az;
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) continue;
    const id = 1 / det;
    const tx = p[0] - ax, ty = p[1] - ay, tz = p[2] - az;
    const u = (tx * px + ty * py + tz * pz) * id;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
    const w = (dx * qx + dy * qy + dz * qz) * id;
    if (w < 0 || u + w > 1) continue;
    if ((e2x * qx + e2y * qy + e2z * qz) * id > 0) hits++;
  }
  return hits % 2 === 1;
}

// Plots : positions (u, v) sur le plan de coupe où un cylindre de rayon R,
// de at − len à at + len, tient entièrement dans la matière.
export function pinSpots(tris, axis, at, n, R, len) {
  const b = bounds(tris);
  const others = [0, 1, 2].filter((k) => k !== axis);
  const [a0, a1] = others, ext0 = b.max[a0] - b.min[a0], ext1 = b.max[a1] - b.min[a1];
  const long = ext0 >= ext1 ? 0 : 1; // index (dans others) de l'étendue la plus grande
  const o = others;
  const at01 = (fl, fs) => { // fraction sur la grande étendue, fraction sur la petite
    const f = long === 0 ? [fl, fs] : [fs, fl];
    return [b.min[o[0]] + f[0] * ext0, b.min[o[1]] + f[1] * ext1];
  };
  const targets = {
    1: [[0.5, 0.5]], 2: [[0.25, 0.5], [0.75, 0.5]], 3: [[0.25, 0.5], [0.75, 0.25], [0.75, 0.75]],
    4: [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]],
  }[n] || [];
  const ok = (u, v) => {
    const pts = [[u, v]];
    for (let k = 0; k < 8; k++) pts.push([u + R * Math.cos((k * Math.PI) / 4), v + R * Math.sin((k * Math.PI) / 4)]);
    for (const dz of [-len, 0, len]) for (const [pu, pv] of pts) {
      const p = [0, 0, 0]; p[axis] = at + dz; p[o[0]] = pu; p[o[1]] = pv;
      if (!inside(tris, p)) return false;
    }
    return true;
  };
  // Grille de points possibles, puis pour chaque cible le point valide le plus proche
  const G = 12, cand = [];
  for (let i = 0; i <= G; i++) for (let j = 0; j <= G; j++) {
    const [u, v] = [b.min[o[0]] + (i / G) * ext0, b.min[o[1]] + (j / G) * ext1];
    cand.push([u, v]);
  }
  const chosen = [];
  for (const [fl, fs] of targets) {
    const [tu, tv] = at01(fl, fs);
    const sorted = cand.map(([u, v]) => [u, v, Math.hypot(u - tu, v - tv)]).sort((x, y) => x[2] - y[2]);
    for (const [u, v] of sorted) {
      if (chosen.some(([cu, cv]) => Math.hypot(cu - u, cv - v) < 4 * R)) continue;
      if (ok(u, v)) { chosen.push([u, v]); break; }
    }
  }
  return chosen;
}

// parts : [{ part, tris }]  →  { halves: [{ name, parts: [{part, tris}] }], pins, warnings }
// opts  : { axis: 0|1|2, at, pins: 0..4, D, depth, jeu, flat }
export function cutPiece(parts, opts) {
  const { axis, at } = opts;
  const D = opts.D || 5, depth = opts.depth || 6, jeu = opts.jeu ?? 0.2;
  const warnings = [];
  const all = new Float32Array(parts.reduce((s, p) => s + p.tris.length, 0));
  let o = 0;
  for (const p of parts) { all.set(p.tris, o); o += p.tris.length; }
  const b = bounds(all);
  if (!(at > b.min[axis] + 0.2 && at < b.max[axis] - 0.2)) throw new Error('La coupe doit passer à l\'intérieur de la pièce.');

  // Plots
  let spots = [];
  const holeD = D + 2 * jeu, holeLen = depth + 0.5;
  if (opts.pins > 0) {
    spots = pinSpots(all, axis, at, opts.pins, holeD / 2 + 0.4, holeLen);
    if (spots.length < opts.pins) warnings.push(spots.length ? `Seulement ${spots.length} plot(s) sur ${opts.pins} : pas assez de matière ailleurs.` : 'Aucun plot possible : la section de coupe est trop petite ou trop fine.');
  }

  const low = slab(axis, at - BIG / 2, at), high = slab(axis, at, at + BIG / 2);
  const out = { low: [], high: [] };
  for (const p of parts) {
    const poly = fromPoly(trisToPoly(p.tris));
    let l = intersect(poly, fromPoly(low)), h = intersect(poly, fromPoly(high));
    out.low.push({ part: p.part, list: l });
    out.high.push({ part: p.part, list: h });
  }
  // Les plots et les trous vont dans la première partie qui touche la coupe (même couleur de part et d'autre)
  if (spots.length) {
    const pinsPoly = spots.map(([u, v]) => fromPoly(pin(axis, at - 0.01, at + depth, D, u, v)));
    const holes = spots.map(([u, v]) => fromPoly(pin(axis, at - 0.01, at + holeLen, holeD, u, v)));
    const target = (side) => out[side].find((x) => x.list.length) || out[side][0];
    const L = target('low');
    // Plots : ils s'accrochent dans la moitié du bas, sortent vers le haut
    for (const pn of pinsPoly) L.list = union(L.list, pn);
    for (const hole of holes) for (const x of out.high) if (x.list.length) x.list = subtract(x.list, hole);
  }

  const halves = [
    { name: 'Moitié basse', side: 'low', parts: out.low.filter((x) => x.list.length).map((x) => ({ part: x.part, tris: listTris(x.list) })) },
    { name: 'Moitié haute', side: 'high', parts: out.high.filter((x) => x.list.length).map((x) => ({ part: x.part, tris: listTris(x.list) })) },
  ];
  // Mise à plat : la face de coupe sur le plateau, les deux moitiés côte à côte
  for (const h of halves) {
    const flip = (v) => {
      // axe → −Z pour que la face de coupe soit en bas (moitié basse : sa coupe est du côté +, moitié haute : du côté −)
      const x = v[0], y = v[1], z = v[2];
      if (axis === 2) return h.side === 'low' ? [x, -y, -z] : [x, y, z];
      if (axis === 0) return h.side === 'low' ? [z, y, -x] : [-z, y, x];
      return h.side === 'low' ? [x, z, -y] : [x, -z, y];
    };
    if (opts.flat !== false) for (const p of h.parts) for (let i = 0; i < p.tris.length; i += 3) {
      const r = flip([p.tris[i], p.tris[i + 1], p.tris[i + 2]]);
      p.tris[i] = r[0]; p.tris[i + 1] = r[1]; p.tris[i + 2] = r[2];
    }
  }
  // Positions : bas à 0, côte à côte avec 8 mm d'écart
  const gather = (h) => { const arr = h.parts.flatMap((p) => [p.tris]); const n = arr.reduce((s, t) => s + t.length, 0); const t = new Float32Array(n); let q = 0; for (const a of arr) { t.set(a, q); q += a.length; } return t; };
  const bb = halves.map((h) => bounds(gather(h)));
  let cursor = 0;
  halves.forEach((h, k) => {
    const dx = opts.flat !== false ? cursor - bb[k].min[0] : 0;
    const dz = opts.flat !== false ? -bb[k].min[2] : 0;
    const dy = opts.flat !== false ? -(bb[k].min[1] + bb[k].max[1]) / 2 : 0;
    const extra = opts.flat === false && h.side === 'high' ? 10 : 0; // écartées pour les voir
    for (const p of h.parts) for (let i = 0; i < p.tris.length; i += 3) {
      p.tris[i] += dx + (axis === 0 ? extra : 0);
      p.tris[i + 1] += dy + (axis === 1 ? extra : 0);
      p.tris[i + 2] += dz + (axis === 2 ? extra : 0);
    }
    if (opts.flat !== false) cursor += bb[k].size[0] + 8;
  });
  return { halves, pins: spots.length, warnings };
}
