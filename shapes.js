import { extrudeShapes, triangulate, area } from './polygon.js';
import { textShapes } from './text.js';
import { fromPoly, toPoly, subtract } from './csg.js';

// =====================================================================
//  shapes.js — La mallette : fabrication des formes de base
// ---------------------------------------------------------------------
//  Chaque forme est décrite par un petit objet (son « réglage ») :
//    { type: 'box', mode: 'add', p: { L: 40, l: 20, H: 10, r: 0 },
//      pos: [x, y, z], rot: [rx, ry, rz] }
//
//  - p    : les cotes propres à la forme (longueur, diamètre…)
//  - pos  : position du CENTRE de la forme (X, Y, Z).
//           Deux formes avec la même position sont donc toujours
//           centrées l'une sur l'autre (pratique pour boucher un trou).
//           Le bouton « Poser sur le plateau » calcule le Z qui met le
//           dessous de la forme à 0.
//  - rot  : rotations en degrés autour de X, puis Y, puis Z.
//  - mode : 'add' = ajoute de la matière, 'sub' = creuse.
//
//  La forme est fabriquée en « polygones » (faces plates : triangles,
//  carrés, disques à n côtés). C'est le format attendu par le moteur
//  qui additionne / soustrait les formes (csg.js).
//  Format compact : { pos: Float64Array (x,y,z…), sizes: Uint32Array
//  (nombre de sommets de chaque polygone) }.
// =====================================================================

// Catalogue : nom affiché, icône, cotes réglables (clé, libellé, défaut)
export const SHAPES = {
  box: {
    label: 'Pavé', icon: '▢',
    params: [['L', 'Longueur (X)', 40], ['l', 'Largeur (Y)', 20], ['H', 'Hauteur (Z)', 10], ['r', 'Arrondi des angles', 0],
      ['c', 'Bord du dessus (0 = vif)', 0], ['cb', 'Bord du dessous (0 = vif)', 0]],
    fields: [['edge', 'Type de bord', 'select', 'chamfer', [['chamfer', 'Chanfrein (biseau)'], ['fillet', 'Arrondi (congé)']]]],
  },
  cyl: {
    label: 'Cylindre', icon: '◯',
    params: [['D', 'Diamètre', 20], ['H', 'Hauteur', 10], ['Di', 'Ø intérieur (0 = plein)', 0],
      ['c', 'Bord du dessus (0 = vif)', 0], ['cb', 'Bord du dessous (0 = vif)', 0]],
    fields: [['edge', 'Type de bord', 'select', 'chamfer', [['chamfer', 'Chanfrein (biseau)'], ['fillet', 'Arrondi (congé)']]]],
  },
  cone: {
    label: 'Cône', icon: '△',
    params: [['D1', 'Ø du bas', 20], ['D2', 'Ø du haut (0 = pointe)', 0], ['H', 'Hauteur', 15]],
  },
  sphere: {
    label: 'Sphère', icon: '●',
    params: [['D', 'Diamètre', 20]],
  },
  mesh: {
    label: 'Fichier', icon: '⬢',
    params: [['L', 'Longueur (X)', 0], ['l', 'Largeur (Y)', 0], ['H', 'Hauteur (Z)', 0]],
  },
  text: {
    label: 'Texte', icon: 'A',
    params: [['S', 'Hauteur des lettres', 10], ['H', 'Épaisseur (relief)', 2], ['G', 'Élargissement des lettres (jeu)', 0]],
    // Réglages qui ne sont pas des nombres
    fields: [['txt', 'Texte', 'text', 'Texte'], ['font', 'Police', 'font', 'classique'], ['bold', 'Gras', 'bool', false], ['italic', 'Italique', 'bool', false]],
  },
  prism: {
    label: 'Prisme', icon: '⬡',
    params: [['S', 'Cote (sur plats ou sur angles)', 20], ['H', 'Hauteur', 10], ['Di', 'Ø trou central (0 = plein)', 0]],
    fields: [['n', 'Nombre de côtés', 'select', '6', [['3', '3 (triangle)'], ['4', '4 (carré)'], ['5', '5'], ['6', '6 (hexagone)'], ['8', '8 (octogone)'], ['10', '10'], ['12', '12']]],
      ['meas', 'La cote est mesurée', 'select', 'flats', [['flats', 'Sur plats (comme une clé)'], ['corners', 'Sur angles (pointe à pointe)']]]],
  },
  screw: {
    label: 'Trou de vis', icon: '⊕',
    params: [['H', 'Profondeur du trou', 10], ['Hh', 'Profondeur du logement (0 = auto)', 0]],
    fields: [['size', 'Vis', 'select', 'M3', [['M2', 'M2'], ['M2.5', 'M2,5'], ['M3', 'M3'], ['M4', 'M4'], ['M5', 'M5'], ['M6', 'M6'], ['M8', 'M8']]],
      ['kind', 'Type de trou', 'select', 'passage', [['passage', 'Passage (la vis traverse)'], ['fraise', 'Fraisé (tête plate, 90°)'], ['lame', 'Lamé (tête cylindrique noyée)'],
        ['ecrou', 'Logement d\'écrou hexagonal'], ['insert', 'Insert à chaud (laiton)'], ['taraude', 'Taraudé (la vis se visse dans le plastique)']]]],
  },
  thread: {
    label: 'Filetage', icon: '≋',
    params: [['D', 'Ø extérieur du filet', 10], ['P', 'Pas (distance entre deux filets)', 1.5], ['H', 'Longueur', 15],
      ['T', 'Tours de filet (0 = toute la longueur)', 0], ['Di', 'Ø intérieur (0 = plein)', 0]],
    fields: [['prof', 'Profil du filet', 'select', 'iso', [['iso', 'Métrique 60° (vis, écrous)'], ['trap', 'Trapèze 30° (serrage, gros pas)']]],
      ['starts', 'Nombre de filets (entrées)', 'select', '1', [['1', '1 (normal)'], ['2', '2 (bocal, vissage rapide)'], ['3', '3'], ['4', '4']]],
      ['hand', 'Sens', 'select', 'right', [['right', 'À droite (normal)'], ['left', 'À gauche (inversé)']]],
      ['cham', 'Chanfrein d\'entrée aux bouts', 'bool', true]],
  },
  sketch: {
    label: 'Esquisse', icon: '✎',
    params: [['H', 'Épaisseur (extrusion)', 10], ['A', 'Angle (révolution : 360 = tour complet)', 360]],
    fields: [['op', 'Opération', 'select', 'extrude', [['extrude', 'Extrusion (dessin 2D → épaisseur)'], ['revolve', 'Révolution (profil tourné autour de l\'axe)']]],
      ['pts', 'Dessin', 'sketch', [[-20, -10], [20, -10], [20, 10], [-20, 10]]]],
  },
  plate: {
    label: 'Plaque', icon: '▭',
    params: [['L', 'Longueur (X)', 120], ['l', 'Largeur (Y)', 40], ['H', 'Épaisseur', 2], ['r', 'Arrondi des angles', 6], ['fw', 'Largeur du cadre (0 = pleine)', 0], ['wave', 'Taille des vagues (0 = lisse)', 0]],
    fields: [['shape', 'Forme', 'select', 'rect', [['rect', 'Rectangle arrondi'], ['oval', 'Ovale']]]],
  },
};

// Valeurs par défaut des réglages non numériques
export function defaultFields(type) {
  return Object.fromEntries((SHAPES[type].fields || []).map(([k, , , v]) => [k, v]));
}

// Petit dépassement des formes « creuser » (en mm) : évite qu'un trou de
// même hauteur que la pièce laisse une peau infiniment fine en haut/bas.
export const SUB_EPS = 0.02;

// Nombre de côtés d'un cercle : assez pour que l'impression soit lisse
// (segments d'environ 0,9 mm), multiple de 4 pour rester symétrique.
export function segments(d) {
  const n = Math.ceil((Math.PI * Math.max(d, 0.1)) / 0.9);
  return Math.min(192, Math.max(24, Math.ceil(n / 4) * 4));
}

// --- Assemblage des polygones ----------------------------------------
export class Builder {
  constructor() { this.c = []; this.s = []; }
  add(pts) {
    if (pts.length < 3) return;
    for (const p of pts) this.c.push(p[0], p[1], p[2]);
    this.s.push(pts.length);
  }
  done() { return { pos: new Float64Array(this.c), sizes: new Uint32Array(this.s) }; }
}

// Fait « monter » un contour plat (vu de dessus, sens anti-horaire)
// entre z0 et z1 : fond, dessus et murs.
function extrude(b, outline, z0, z1, withCaps = true) {
  const n = outline.length;
  if (withCaps) {
    b.add(outline.map(([x, y]) => [x, y, z1]));
    b.add(outline.map(([x, y]) => [x, y, z0]).reverse());
  }
  for (let i = 0; i < n; i++) {
    const [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % n];
    b.add([[ax, ay, z0], [bx, by, z0], [bx, by, z1], [ax, ay, z1]]);
  }
}

function circle(r, n) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([r * Math.cos(a), r * Math.sin(a)]);
  }
  return pts;
}

// Rectangle aux coins arrondis (rayon r), centré
function roundedRect(L, l, r) {
  r = Math.min(r, L / 2 - 1e-3, l / 2 - 1e-3);
  if (r <= 0.01) return [[-L / 2, -l / 2], [L / 2, -l / 2], [L / 2, l / 2], [-L / 2, l / 2]];
  const q = Math.max(2, segments(2 * r) / 4); // côtés par quart de cercle
  const pts = [];
  const corners = [[L / 2 - r, -l / 2 + r, -90], [L / 2 - r, l / 2 - r, 0], [-L / 2 + r, l / 2 - r, 90], [-L / 2 + r, -l / 2 + r, 180]];
  for (const [cx, cy, a0] of corners)
    for (let i = 0; i <= q; i++) {
      const a = ((a0 + (90 * i) / q) * Math.PI) / 180;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  return pts;
}

// Rectangle arrondi avec TOUJOURS le même nombre de points (q par coin),
// même si le rayon vaut 0 : indispensable pour relier deux étages d'un
// bord chanfreiné ou arrondi point par point.
function roundedRectFixed(L, l, r, q) {
  r = Math.max(0, Math.min(r, L / 2 - 1e-4, l / 2 - 1e-4));
  const pts = [];
  const corners = [[L / 2 - r, -l / 2 + r, -90], [L / 2 - r, l / 2 - r, 0], [-L / 2 + r, l / 2 - r, 90], [-L / 2 + r, -l / 2 + r, 180]];
  for (const [cx, cy, a0] of corners)
    for (let i = 0; i <= q; i++) {
      const a = ((a0 + (90 * i) / q) * Math.PI) / 180;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  return pts;
}

// Les « étages » d'une forme à bords travaillés : pour chaque étage, de
// combien le contour rentre (inset) et à quelle hauteur (z).
//  - chanfrein : une ligne droite (biseau à 45°)
//  - arrondi   : un quart de cercle découpé en petites marches
function edgeRings(H, c, cb, kind) {
  const z0 = -H / 2, z1 = H / 2;
  const steps = kind === 'fillet' ? 8 : 1;
  const rings = [];
  if (cb > 0) {
    for (let k = 0; k <= steps; k++) {
      const t = (k / steps) * (Math.PI / 2);
      rings.push(kind === 'fillet' ? [cb * (1 - Math.sin(t)), z0 + cb * (1 - Math.cos(t))] : [cb * (1 - k), z0 + cb * k]);
    }
  } else rings.push([0, z0]);
  if (c > 0) {
    for (let k = 0; k <= steps; k++) {
      const t = (k / steps) * (Math.PI / 2);
      const ring = kind === 'fillet' ? [c * (1 - Math.cos(t)), z1 - c + c * Math.sin(t)] : [c * k, z1 - c + c * k];
      if (k === 0 && rings.length && Math.abs(rings[rings.length - 1][1] - ring[1]) < 1e-6) continue;
      rings.push(ring);
    }
  } else rings.push([0, z1]);
  return rings;
}

// Relie les étages : fond, murs entre chaque étage, dessus
function loft(b, outlineAt, rings) {
  const loops = rings.map(([inset, z]) => outlineAt(inset).map(([x, y]) => [x, y, z]));
  b.add(loops[0].slice().reverse());
  b.add(loops[loops.length - 1]);
  for (let k = 0; k < loops.length - 1; k++) {
    const A = loops[k], B = loops[k + 1], n = A.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      b.add([A[i], A[j], B[j], B[i]]);
    }
  }
}

// Limite les bords pour qu'ils restent possibles (pas plus que la forme)
function clampEdges(p, half) {
  let c = Math.max(0, p.c || 0), cb = Math.max(0, p.cb || 0);
  c = Math.min(c, half - 0.05, p.H * 0.98);
  cb = Math.min(cb, half - 0.05, p.H * 0.98 - c);
  return [Math.max(0, c), Math.max(0, cb)];
}

// --- Les formes (fabriquées centrées sur l'origine) -------------------
function makeBox(p, f = {}) {
  const { L, l, H, r } = p;
  const b = new Builder();
  const [c, cb] = clampEdges(p, Math.min(L, l) / 2);
  if (!(c > 0) && !(cb > 0)) {
    extrude(b, roundedRect(L, l, r || 0), -H / 2, H / 2);
    return b.done();
  }
  const q = Math.max(2, segments(2 * Math.max(r || 0, c, cb, 1)) / 4);
  loft(b, (i) => roundedRectFixed(L - 2 * i, l - 2 * i, (r || 0) - i, q), edgeRings(H, c, cb, f.edge));
  return b.done();
}

function makeCyl(p, f = {}) {
  const { D, H, Di } = p;
  const b = new Builder();
  const n = segments(D);
  const outer = circle(D / 2, n);
  if (!(Di > 0) || Di >= D - 0.01) {
    const [c, cb] = clampEdges(p, D / 2);
    if (c > 0 || cb > 0) loft(b, (i) => circle(D / 2 - i, n), edgeRings(H, c, cb, f.edge));
    else extrude(b, outer, -H / 2, H / 2);
    return b.done();
  }
  // Tube : un anneau en haut et en bas, un mur extérieur et un mur intérieur
  const inner = circle(Di / 2, n);
  const z0 = -H / 2, z1 = H / 2;
  extrude(b, outer, z0, z1, false);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [ox, oy] = outer[i], [px, py] = outer[j], [ix, iy] = inner[i], [jx, jy] = inner[j];
    b.add([[ox, oy, z1], [px, py, z1], [jx, jy, z1], [ix, iy, z1]]); // dessus
    b.add([[ix, iy, z0], [jx, jy, z0], [px, py, z0], [ox, oy, z0]]); // dessous
    b.add([[jx, jy, z0], [ix, iy, z0], [ix, iy, z1], [jx, jy, z1]]); // mur intérieur
  }
  return b.done();
}

function makeCone({ D1, D2, H }) {
  const b = new Builder();
  const n = segments(Math.max(D1, D2));
  const r1 = D1 / 2, r2 = D2 / 2, z0 = -H / 2, z1 = H / 2;
  const bot = circle(r1, n), top = circle(r2, n);
  if (r1 > 0.005) b.add(bot.map(([x, y]) => [x, y, z0]).reverse());
  if (r2 > 0.005) b.add(top.map(([x, y]) => [x, y, z1]));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const quad = [];
    if (r1 > 0.005) quad.push([bot[i][0], bot[i][1], z0], [bot[j][0], bot[j][1], z0]);
    else quad.push([0, 0, z0]);
    if (r2 > 0.005) quad.push([top[j][0], top[j][1], z1], [top[i][0], top[i][1], z1]);
    else quad.push([0, 0, z1]);
    b.add(quad);
  }
  return b.done();
}

function makeSphere({ D }) {
  const b = new Builder();
  const n = segments(D), m = n / 2, r = D / 2;
  const v = (j, i) => {
    const lat = -Math.PI / 2 + (j / m) * Math.PI, lon = (i / n) * Math.PI * 2;
    return [r * Math.cos(lat) * Math.cos(lon), r * Math.cos(lat) * Math.sin(lon), r * Math.sin(lat)];
  };
  for (let j = 0; j < m; j++)
    for (let i = 0; i < n; i++) {
      if (j === 0) b.add([v(0, 0), v(1, i + 1), v(1, i)]);
      else if (j === m - 1) b.add([v(j, i), v(j, i + 1), v(m, 0)]);
      else b.add([v(j, i), v(j, i + 1), v(j + 1, i + 1), v(j + 1, i)]);
    }
  return b.done();
}

// Un fichier importé : ses triangles, recentrés puis mis à la taille voulue
function makeMesh({ L, l, H }, base) {
  const src = base.tris;
  const [sx, sy, sz] = base.size;
  const [cx, cy, cz] = base.center;
  const kx = sx > 1e-9 ? L / sx : 1, ky = sy > 1e-9 ? l / sy : 1, kz = sz > 1e-9 ? H / sz : 1;
  const pos = new Float64Array(src.length);
  for (let i = 0; i < src.length; i += 3) {
    pos[i] = (src[i] - cx) * kx;
    pos[i + 1] = (src[i + 1] - cy) * ky;
    pos[i + 2] = (src[i + 2] - cz) * kz;
  }
  return { pos, sizes: new Uint32Array(src.length / 9).fill(3) };
}

// Texte en relief (les contours viennent de text.js)
function makeText(p, f) {
  const b = new Builder();
  const { shapes } = textShapes(f.txt, f.font, p.S, f.bold, p.G, f.italic);
  if (!shapes.length) throw new Error('Texte vide.');
  extrudeShapes(b, shapes, -p.H / 2, p.H / 2);
  return b.done();
}

// --- Prisme à n côtés (hexagone, triangle…) ----------------------------
// Rayon du cercle qui passe par les pointes, selon la façon de mesurer
export function prismRadius(S, n, meas) {
  return meas === 'corners' ? S / 2 : S / 2 / Math.cos(Math.PI / n);
}

function prismOutline(R, n) {
  // Un côté plat en bas (parallèle à X) : plus naturel pour un écrou posé
  const a0 = -Math.PI / 2 + Math.PI / n;
  return Array.from({ length: n }, (_, i) => { const a = a0 + (i / n) * Math.PI * 2; return [R * Math.cos(a), R * Math.sin(a)]; });
}

function makePrism(p, f) {
  const n = Math.max(3, Math.min(64, Math.round(+f.n || 6)));
  const R = prismRadius(p.S, n, f.meas);
  const b = new Builder();
  const outer = prismOutline(R, n);
  const ri = (p.Di || 0) / 2;
  if (!(ri > 0) || ri >= R * Math.cos(Math.PI / n) - 0.01) { extrude(b, outer, -p.H / 2, p.H / 2); return b.done(); }
  // Avec un trou rond au centre : chaque côté du prisme est relié au morceau de cercle en face
  const k = Math.max(2, Math.ceil(segments(2 * ri) / n)); // morceaux de cercle par côté
  const outerPts = [], innerPts = [];
  for (let i = 0; i < n; i++) {
    const A = outer[i], B = outer[(i + 1) % n];
    const aA = Math.atan2(A[1], A[0]);
    for (let s = 0; s < k; s++) {
      const t = s / k;
      outerPts.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]);
      const a = aA + (t * 2 * Math.PI) / n;
      innerPts.push([ri * Math.cos(a), ri * Math.sin(a)]);
    }
  }
  ringSolid(b, outerPts, innerPts, -p.H / 2, p.H / 2);
  return b.done();
}

// Anneau (contour extérieur + trou, même nombre de points) monté entre z0 et z1
function ringSolid(b, outer, inner, z0, z1) {
  const n = outer.length;
  extrude(b, outer, z0, z1, false);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const [ox, oy] = outer[i], [px, py] = outer[j], [ix, iy] = inner[i], [jx, jy] = inner[j];
    b.add([[ox, oy, z1], [px, py, z1], [jx, jy, z1], [ix, iy, z1]]);
    b.add([[ix, iy, z0], [jx, jy, z0], [px, py, z0], [ox, oy, z0]]);
    b.add([[jx, jy, z0], [ix, iy, z0], [ix, iy, z1], [jx, jy, z1]]);
  }
}

// --- Trous normalisés pour vis métriques -----------------------------
// Valeurs courantes (mm) pour l'impression 3D, d'après les normes ISO :
//  pass  : Ø de passage (ISO 273, série moyenne)
//  pilot : Ø pour visser directement dans le plastique (« taraudé »)
//  csk   : Ø de la tête fraisée (90°)
//  cb, cbH : Ø et profondeur du lamage (tête cylindrique ISO 4762 + marge)
//  nut, nutH : écrou hexagonal ISO 4032 : cote sur plats + marge, épaisseur + marge
//  ins, insH : insert laiton à chaud : Ø du trou et longueur
export const SCREWS = {
  'M2': { pass: 2.4, pilot: 1.7, csk: 4.2, cb: 4.4, cbH: 2.2, nut: 4.3, nutH: 1.8, ins: 3.2, insH: 3.5 },
  'M2.5': { pass: 2.9, pilot: 2.1, csk: 5.2, cb: 5.5, cbH: 2.7, nut: 5.3, nutH: 2.2, ins: 3.6, insH: 4 },
  'M3': { pass: 3.4, pilot: 2.5, csk: 6.3, cb: 6.5, cbH: 3.3, nut: 5.8, nutH: 2.6, ins: 4.2, insH: 5 },
  'M4': { pass: 4.5, pilot: 3.3, csk: 8.4, cb: 8, cbH: 4.4, nut: 7.3, nutH: 3.4, ins: 5.6, insH: 6 },
  'M5': { pass: 5.5, pilot: 4.2, csk: 10.4, cb: 10, cbH: 5.4, nut: 8.3, nutH: 4.2, ins: 6.4, insH: 7 },
  'M6': { pass: 6.6, pilot: 5, csk: 12.6, cb: 11, cbH: 6.4, nut: 10.3, nutH: 5.2, ins: 8, insH: 8 },
  'M8': { pass: 9, pilot: 6.8, csk: 16.6, cb: 15, cbH: 8.6, nut: 13.3, nutH: 6.8, ins: 10, insH: 10 },
};

// Les « étages » du trou, de bas en haut : [forme, rayon (ou cote sur plats / 2), z].
// La tête (fraisure, lamage, écrou) est en HAUT : tourner de 180° autour
// de X pour la mettre dessous.
export function screwProfile(p, f, j = 0) {
  const T = SCREWS[f.size] || SCREWS.M3;
  const H = p.H, z0 = -H / 2, z1 = H / 2;
  const auto = !(p.Hh > 0);
  const pocket = (h) => Math.min(Math.max(0.2, h), H * 0.95);
  const r = (d) => (d + j) / 2;
  switch (f.kind) {
    case 'taraude': return [['c', r(T.pilot), z0], ['c', r(T.pilot), z1]];
    case 'insert': return [['c', r(T.ins), z0], ['c', r(T.ins), z1]];
    case 'fraise': {
      const h = Math.min((T.csk - T.pass) / 2, H * 0.95); // cône à 90° : profondeur = (Ø tête − Ø passage) / 2
      return [['c', r(T.pass), z0], ['c', r(T.pass), z1 - h], ['c', r(T.pass) + h, z1]];
    }
    case 'lame': {
      const h = pocket(auto ? T.cbH : p.Hh);
      return [['c', r(T.pass), z0], ['c', r(T.pass), z1 - h], ['c', r(T.cb), z1 - h], ['c', r(T.cb), z1]];
    }
    case 'ecrou': {
      const h = pocket(auto ? T.nutH : p.Hh);
      return [['c', r(T.pass), z0], ['c', r(T.pass), z1 - h], ['h', r(T.nut), z1 - h], ['h', r(T.nut), z1]];
    }
    default: return [['c', r(T.pass), z0], ['c', r(T.pass), z1]];
  }
}

// Plus grand diamètre du trou (pour la taille de la forme)
export function screwMaxD(f, j = 0) {
  const prof = screwProfile({ H: 10, Hh: 0 }, f, j);
  return Math.max(...prof.map(([k, rr]) => (k === 'h' ? 2 * rr / Math.cos(Math.PI / 6) : 2 * rr)));
}

function makeScrew(p, f, j) {
  const prof = screwProfile(p, f, j);
  const maxR = Math.max(...prof.map(([k, rr]) => (k === 'h' ? rr / Math.cos(Math.PI / 6) : rr)));
  // Même nombre de points à chaque étage (multiple de 12 : l'hexagone tombe juste)
  const n = Math.ceil(segments(2 * maxR) / 12) * 12;
  const loop = ([k, rr, z]) => Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    // Hexagone : pointes à 0°, 60°… ; distance au bord selon l'angle
    const d = k === 'h' ? rr / Math.cos(((((a * 180) / Math.PI) % 60) - 30) * (Math.PI / 180)) : rr;
    return [d * Math.cos(a), d * Math.sin(a), z];
  });
  const loops = prof.map(loop);
  const b = new Builder();
  b.add(loops[0].slice().reverse());
  b.add(loops[loops.length - 1]);
  for (let s = 0; s < loops.length - 1; s++) {
    const A = loops[s], B = loops[s + 1];
    for (let i = 0; i < n; i++) { const i2 = (i + 1) % n; b.add([A[i], A[i2], B[i2], B[i]]); }
  }
  return b.done();
}

// --- Filetage (vis ou taraudage) -------------------------------------
// Pas ISO « gros » des tailles métriques courantes (mm)
export const THREAD_SIZES = { M3: 0.5, M4: 0.7, M5: 0.8, M6: 1, M8: 1.25, M10: 1.5, M12: 1.75, M16: 2, M20: 2.5, M24: 3, M30: 3.5 };

// Profil d'un filet sur UN pas, de bas en haut : largeur du fond (creux),
// du flanc, du sommet, et profondeur du filet.
//  - métrique ISO 60° : sommet P/8, fond P/4, profondeur 0,541 × P
//  - trapèze 30°      : sommet ≈ fond ≈ 0,366 × P, profondeur P/2
export function threadProfile(P, prof) {
  if (prof === 'trap') { const depth = P / 2, flank = depth * Math.tan(Math.PI / 12); return { root: (P - 2 * flank) / 2, flank, crest: (P - 2 * flank) / 2, depth }; }
  return { root: P / 4, flank: (5 * P) / 16, crest: P / 8, depth: (5 * Math.sqrt(3) * P) / 16 };
}

// Le filet est une « surface en hélice » : une grille de points dont les
// lignes suivent l'hélice (une ligne par coin du profil) et les colonnes
// font le tour. Les points qui sortent de la longueur sont ramenés sur le
// dessus ou le dessous : le filet est coupé net aux deux bouts.
// mode 'sub' (taraudage) : hors de la zone filetée, le trou est au Ø
// extérieur (la vis passe), et le chanfrein évase l'entrée.
function makeThread(p, f, mode) {
  const P = p.P, H = p.H, R = p.D / 2;
  if (!(P > 0.1)) throw new Error('Pas du filet trop petit (0,1 mm minimum).');
  const pr = threadProfile(P, f.prof);
  const rMin = R - pr.depth;
  if (rMin < 0.3) throw new Error('Pas trop grand pour ce diamètre : le filet serait plus profond que la vis.');
  const ri = mode === 'sub' ? 0 : (p.Di || 0) / 2; // un taraudage n'a pas de Ø intérieur
  if (ri > 0 && ri > rMin - 0.3) throw new Error('Ø intérieur trop grand : il doit rester au moins 0,6 mm sous le fond du filet.');
  const starts = Math.max(1, Math.min(4, Math.round(+f.starts || 1)));
  const lead = P * starts; // avance en un tour
  const z0 = -H / 2, z1 = H / 2;
  const sub = mode === 'sub';
  const zt = p.T > 0 ? Math.max(z0, z1 - p.T * lead) : z0; // début de la zone filetée (le filet est en haut)
  const plainR = sub ? R : rMin;

  // Coins du profil sur un pas : [décalage le long de l'axe, rayon],
  // découpés plus fin si chanfrein (pour bien suivre la pente du biseau)
  const keys = [[0, rMin], [pr.root, rMin], [pr.root + pr.flank, R], [pr.root + pr.flank + pr.crest, R]];
  const rows = []; // [u, rayon] sur un pas
  for (let k = 0; k < 4; k++) {
    const [u0, r0] = keys[k], [u1, r1] = k < 3 ? keys[k + 1] : [P, rMin];
    const m = f.cham ? Math.max(1, Math.ceil((u1 - u0) / (P / 8) - 1e-9)) : 1;
    for (let s = 0; s < m; s++) rows.push([u0 + ((u1 - u0) * s) / m, r0 + ((r1 - r0) * s) / m]);
  }
  const K = rows.length;
  const radiusAt = (u) => { // rayon du profil pour un décalage u (périodique)
    u = ((u % P) + P) % P;
    for (let k = 0; k < 4; k++) {
      const [u0, r0] = keys[k], [u1, r1] = k < 3 ? keys[k + 1] : [P, rMin];
      if (u <= u1 + 1e-12) return u1 - u0 > 1e-12 ? r0 + ((r1 - r0) * (u - u0)) / (u1 - u0) : r1;
    }
    return rMin;
  };
  const cham = (r, z) => { // zone filetée + biseau d'entrée à 45°
    if (z < zt - 1e-9) r = plainR;
    if (f.cham) {
      const dz = Math.min(z1 - z, zt > z0 + 1e-9 ? Infinity : z - z0);
      r = sub ? Math.max(r, R - dz) : Math.min(r, rMin + dz);
    }
    return r;
  };

  const n = Math.max(48, Math.ceil(segments(2 * R) / 4) * 4); // colonnes sur un tour
  const jlo = Math.floor((z0 - lead - P) / P) * K, jhi = Math.ceil((z1 + lead + P) / P) * K;
  const cols = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), rise = (i / n) * lead;
    const col = [];
    for (let j = jlo; j <= jhi; j++) {
      const per = Math.floor(j / K), row = rows[j - per * K];
      let z = per * P + row[0] + rise, r = row[1];
      if (z <= z0) { z = z0; r = radiusAt(z0 - rise); } else if (z >= z1) { z = z1; r = radiusAt(z1 - rise); }
      r = cham(r, z);
      col.push([r * ca, r * sa, z]);
    }
    cols.push(col);
  }

  const b = new Builder();
  const same = (u, v) => u[0] === v[0] && u[1] === v[1] && u[2] === v[2];
  const tri = (A, B, C) => { if (!same(A, B) && !same(B, C) && !same(A, C)) b.add([A, B, C]); };
  const last = jhi - jlo;
  // Surface du filet : chaque colonne reliée à la suivante ; la dernière
  // rejoint la première décalée d'un tour (une avance = K × filets lignes)
  for (let i = 0; i < n; i++) {
    const A = cols[i], wrap = i === n - 1, B = cols[wrap ? 0 : i + 1], sh = wrap ? K * starts : 0;
    for (let j = 0; j + 1 + sh <= last; j++) {
      tri(A[j], B[j + sh], B[j + 1 + sh]);
      tri(A[j], B[j + 1 + sh], A[j + 1]);
    }
  }
  // Dessous et dessus : les points ramenés sur les bouts forment le contour
  const bot = cols.map((c) => c[0]), top = cols.map((c) => c[last]);
  if (ri > 0) {
    const inner = (z) => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [ri * Math.cos(a), ri * Math.sin(a), z]; });
    const ib = inner(z0), it = inner(z1);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      tri(top[i], top[j], it[j]); tri(top[i], it[j], it[i]);
      tri(ib[i], ib[j], bot[j]); tri(ib[i], bot[j], bot[i]);
      tri(ib[j], ib[i], it[i]); tri(ib[j], it[i], it[j]);
    }
  } else {
    const ct = [0, 0, z1], cb = [0, 0, z0];
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(ct, top[i], top[j]); tri(cb, bot[j], bot[i]); }
  }
  const poly = b.done();
  if (f.hand === 'left') return mirrorPoly({ ...poly, min: [0, 0, 0], max: [0, 0, 0] }, 1, 0); // filet à gauche = filet à droite vu dans un miroir
  return poly;
}


// --- Esquisse 2D : extrusion ou révolution (v0.8) ---------------------
// f.pts = [[x, y], …] : contour fermé (le dernier point rejoint le premier).
//  - Extrusion  : le contour est dessiné vu de dessus (x, y), puis monte de H.
//  - Révolution : x = distance à l'axe (≥ 0), y = hauteur ; le profil tourne
//                 autour de l'axe vertical sur l'angle A (360° = tour complet).
export const SKETCH_MAX_POINTS = 200;

function segCross(p1, p2, p3, p4) {
  const c = (a, b, d) => (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
  const d1 = c(p3, p4, p1), d2 = c(p3, p4, p2), d3 = c(p1, p2, p3), d4 = c(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

// Vérifie le contour ; renvoie une copie anti-horaire, ou lance une erreur claire
export function checkSketch(pts) {
  if (!Array.isArray(pts) || pts.length < 3) throw new Error('Esquisse : il faut au moins 3 points.');
  if (pts.length > SKETCH_MAX_POINTS) throw new Error(`Esquisse : ${SKETCH_MAX_POINTS} points au maximum.`);
  const loop = pts.map(([x, y]) => [+x, +y]);
  if (loop.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) throw new Error('Esquisse : un point a une valeur invalide.');
  // pas de points confondus à la suite
  for (let i = 0; i < loop.length; i++) {
    const j = (i + 1) % loop.length;
    if (Math.hypot(loop[i][0] - loop[j][0], loop[i][1] - loop[j][1]) < 1e-6) throw new Error('Esquisse : deux points se touchent (même position).');
  }
  for (let i = 0; i < loop.length; i++) for (let j = i + 1; j < loop.length; j++) {
    if (j === i + 1 || (i === 0 && j === loop.length - 1)) continue;
    if (segCross(loop[i], loop[(i + 1) % loop.length], loop[j], loop[(j + 1) % loop.length])) throw new Error('Esquisse : le contour se croise lui-même.');
  }
  const a = area(loop);
  if (Math.abs(a) < 1e-6) throw new Error('Esquisse : le dessin n\'a aucune surface (points alignés).');
  return a < 0 ? loop.slice().reverse() : loop;
}

function makeSketch(p, f) {
  const loop = checkSketch(f.pts);
  const b = new Builder();
  if (f.op !== 'revolve') {
    extrudeShapes(b, [{ outer: loop, holes: [] }], -p.H / 2, p.H / 2);
    return b.done();
  }
  if (loop.some(([x]) => x < -1e-9)) throw new Error('Révolution : tous les points doivent être à droite de l\'axe (X ≥ 0).');
  const A = Math.max(1, Math.min(360, +p.A || 360));
  const full = A >= 359.999;
  const R = Math.max(...loop.map(([x]) => x));
  const N = Math.max(8, Math.ceil((segments(2 * Math.max(R, 1)) * A) / 360));
  const ring = (k) => {
    const th = ((full && k === N ? 0 : k) / N) * ((A * Math.PI) / 180);
    return [Math.cos(th), Math.sin(th)];
  };
  const P = (i, k) => { const [c, s2] = ring(k); const [x, z] = loop[i]; return [x * c, x * s2, z]; };
  const same = (u, v) => Math.abs(u[0] - v[0]) + Math.abs(u[1] - v[1]) + Math.abs(u[2] - v[2]) < 1e-9;
  const addQuad = (pts) => { const q = pts.filter((pt, i) => !same(pt, pts[(i + 1) % pts.length])); if (q.length >= 3) b.add(q); };
  for (let k = 0; k < N; k++) for (let i = 0; i < loop.length; i++) {
    const j = (i + 1) % loop.length;
    addQuad([P(i, k), P(i, k + 1), P(j, k + 1), P(j, k)]);
  }
  if (!full) {
    for (const [tri0, tri1, tri2] of triangulate(loop)) {
      const q = (pt, k) => { const [c, s2] = ring(k); return [pt[0] * c, pt[0] * s2, pt[1]]; };
      b.add([q(tri0, 0), q(tri1, 0), q(tri2, 0)]); // départ
      b.add([q(tri2, N), q(tri1, N), q(tri0, N)]); // arrivée
    }
  }
  const poly = b.done();
  return poly;
}


// Si les faces regardent vers l'intérieur (volume négatif), on les retourne
function fixSolid(poly) {
  let v = 0, o = 0;
  const a = poly.pos;
  for (const sz of poly.sizes) {
    for (let k = 1; k < sz - 1; k++) {
      const A = o * 3, B = (o + k) * 3, C = (o + k + 1) * 3;
      v += a[A] * (a[B + 1] * a[C + 2] - a[B + 2] * a[C + 1]) - a[A + 1] * (a[B] * a[C + 2] - a[B + 2] * a[C]) + a[A + 2] * (a[B] * a[C + 1] - a[B + 1] * a[C]);
    }
    o += sz;
  }
  if (v >= 0) return poly;
  const out = new Float64Array(a.length);
  o = 0;
  for (const sz of poly.sizes) {
    for (let k = 0; k < sz; k++) { const from = (o + sz - 1 - k) * 3, to = (o + k) * 3; out[to] = a[from]; out[to + 1] = a[from + 1]; out[to + 2] = a[from + 2]; }
    o += sz;
  }
  return { pos: out, sizes: poly.sizes };
}

// --- Symétrie (miroir) ------------------------------------------------
// Retourne la forme par rapport au plan « axe = at » (axe 0 = X, 1 = Y, 2 = Z).
// Chaque face doit aussi être parcourue à l'envers, sinon elle regarderait
// vers l'intérieur.
export function mirrorPoly(poly, axis, at) {
  const src = poly.pos, sizes = poly.sizes;
  const pos = new Float64Array(src.length);
  let o = 0;
  for (const s of sizes) {
    for (let k = 0; k < s; k++) {
      const from = (o + (s - 1 - k)) * 3, to = (o + k) * 3;
      pos[to] = src[from]; pos[to + 1] = src[from + 1]; pos[to + 2] = src[from + 2];
      pos[to + axis] = 2 * at - pos[to + axis];
    }
    o += s;
  }
  const min = poly.min.slice(), max = poly.max.slice();
  min[axis] = 2 * at - poly.max[axis];
  max[axis] = 2 * at - poly.min[axis];
  return { pos, sizes: sizes.slice(), min, max };
}

// --- Plaques (pleines ou en cadre, lisses ou festonnées) ---------------
// Contour de base, finement découpé (sens anti-horaire)
function baseOutline(shape, L, l, r) {
  if (shape === 'oval') {
    const n = Math.max(48, segments(Math.max(L, l)) * 2);
    return Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [(L / 2) * Math.cos(a), (l / 2) * Math.sin(a)]; });
  }
  return roundedRect(L, l, Math.max(r, 0));
}

// Re-découpe un contour en petits pas réguliers (pour les vagues)
function resample(loop, step) {
  const out = [];
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

// Bord festonné : des bosses régulières vers l'extérieur
function scallop(loop, wave) {
  const pts = resample(loop, Math.min(0.25, wave / 16));
  const n = pts.length;
  const len = [0];
  for (let i = 1; i <= n; i++) len.push(len[i - 1] + Math.hypot(pts[i % n][0] - pts[i - 1][0], pts[i % n][1] - pts[i - 1][1]));
  const P = len[n];
  const count = Math.max(4, Math.round(P / wave));
  const lambda = P / count, amp = wave * 0.35;
  return pts.map((p, i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    let nx = b[1] - a[1], ny = -(b[0] - a[0]);
    const l = Math.hypot(nx, ny) || 1;
    const off = amp * Math.abs(Math.sin((Math.PI * len[i]) / lambda));
    return [p[0] + (nx / l) * off, p[1] + (ny / l) * off];
  });
}

function makePlate(p, f) {
  const shape = f.shape || 'rect';
  const base = baseOutline(shape, p.L, p.l, p.r);
  const outer = p.wave > 0 ? scallop(base, p.wave) : base;
  const holes = [];
  if (p.fw > 0 && p.fw * 2 < Math.min(p.L, p.l) - 0.2) {
    const inner = baseOutline(shape, p.L - 2 * p.fw, p.l - 2 * p.fw, Math.max(p.r - p.fw, 0.3));
    holes.push(inner.slice().reverse());
  }
  const b = new Builder();
  extrudeShapes(b, [{ outer, holes }], -p.H / 2, p.H / 2);
  return b.done();
}



// --- Chanfreins / congés sur arêtes choisies (v0.8) ---------------------
// obj.edges = { k: ['x-+', …], s: taille, kind: 'chamfer' | 'fillet' }
// Clé d'une arête : axe (x, y ou z) puis le signe des deux autres axes (dans l'ordre x, y, z).
// Ex. 'x-+' = arête le long de X, côté Y négatif et Z positif (dessus, avant).
export const EDGE_LIST = [
  ['x-+', 'Dessus · avant'], ['x++', 'Dessus · arrière'], ['y-+', 'Dessus · gauche'], ['y++', 'Dessus · droite'],
  ['x--', 'Dessous · avant'], ['x+-', 'Dessous · arrière'], ['y--', 'Dessous · gauche'], ['y+-', 'Dessous · droite'],
  ['z--', 'Vertical · avant gauche'], ['z+-', 'Vertical · avant droite'], ['z-+', 'Vertical · arrière gauche'], ['z++', 'Vertical · arrière droite'],
];

function signedVolume(list) { // positif si les faces regardent vers l'extérieur
  let v = 0;
  for (const poly of list) {
    const a = poly.v[0];
    for (let k = 1; k < poly.v.length - 1; k++) {
      const b = poly.v[k], c = poly.v[k + 1];
      v += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
  }
  return v;
}

// Le « gabarit » qui enlève un coin : un prisme le long de l'arête
function edgeCutter(key, dims, c, kind) {
  const ax = 'xyz'.indexOf(key[0]);
  const others = [0, 1, 2].filter((k) => k !== ax);
  const s1 = key[1] === '+' ? 1 : -1, s2 = key[2] === '+' ? 1 : -1;
  const e = 0.3; // dépasse de la forme pour une coupe nette
  // Profil dans (i, j) = distances vers l'intérieur depuis l'arête, sens anti-horaire
  let prof;
  if (kind === 'fillet') {
    prof = [[-e, -e], [c, -e], [c, 0]];
    const n = 20;
    for (let k = 1; k < n; k++) { const th = (-90 - (90 * k) / n) * (Math.PI / 180); prof.push([c + c * Math.cos(th), c + c * Math.sin(th)]); }
    prof.push([0, c], [-e, c]);
  } else prof = [[-e, -e], [c + e, -e], [-e, c + e]];
  const t0 = -dims[ax] / 2 - e, t1 = dims[ax] / 2 + e;
  const W = (i, j, t) => { const w = [0, 0, 0]; w[others[0]] = s1 * dims[others[0]] / 2 - s1 * i; w[others[1]] = s2 * dims[others[1]] / 2 - s2 * j; w[ax] = t; return w; };
  const b = new Builder();
  const top = prof.map(([i, j]) => W(i, j, t1)), bot = prof.map(([i, j]) => W(i, j, t0));
  for (let k = 1; k < prof.length - 1; k++) { b.add([top[0], top[k], top[k + 1]]); b.add([bot[0], bot[k + 1], bot[k]]); }
  for (let k = 0; k < prof.length; k++) { const m = (k + 1) % prof.length; b.add([bot[k], bot[m], top[m], top[k]]); }
  let list = fromPoly(b.done());
  if (signedVolume(list) < 0) { // symétrie des axes : on retourne les faces
    const p = b.done(); const out = { pos: new Float64Array(p.pos.length), sizes: p.sizes };
    let o = 0;
    for (const sz of p.sizes) { for (let k = 0; k < sz; k++) { const from = (o + sz - 1 - k) * 3, to = (o + k) * 3; out.pos[to] = p.pos[from]; out.pos[to + 1] = p.pos[from + 1]; out.pos[to + 2] = p.pos[from + 2]; } o += sz; }
    list = fromPoly(out);
  }
  return list;
}

function applyEdges(obj, p, poly) {
  const ed = obj.edges;
  const keys = (ed.k || []).filter((k) => EDGE_LIST.some(([x]) => x === k));
  if (!keys.length || !(ed.s > 0)) return poly;
  if (obj.type !== 'box') return poly;
  if ((p.r || 0) > 0 || (p.c || 0) > 0 || (p.cb || 0) > 0) throw new Error('Arêtes choisies : mets d\'abord « Arrondi des angles » et les bords dessus/dessous à 0.');
  const dims = [p.L, p.l, p.H];
  const c = ed.s;
  const m = Math.min(...dims) / 2;
  if (c >= m - 0.05) throw new Error(`Arêtes choisies : taille trop grande (maximum ${Math.floor((m - 0.06) * 100) / 100} mm).`);
  let list = fromPoly(poly);
  for (const k of keys) list = subtract(list, edgeCutter(k, dims, c, ed.kind === 'fillet' ? 'fillet' : 'chamfer'));
  return toPoly(list);
}

// --- Coque creuse (v0.8) -----------------------------------------------
// Formes de base qui savent se vider : la forme moins la même forme rétrécie de
// l'épaisseur de paroi « t » (par-dessus et/ou par-dessous : ouvert).
// obj.shell = { t: épaisseur en mm, open: 'none' | 'top' | 'bottom' }
export const SHELLABLE = ['box', 'cyl', 'cone', 'sphere', 'prism'];

export function shellOK(obj) {
  if (!SHELLABLE.includes(obj.type) || obj.mode !== 'add') return false;
  if (obj.type === 'cyl' && obj.p.Di > 0) return false; // un tube est déjà creux
  if (obj.type === 'prism' && obj.p.Di > 0) return false;
  return true;
}

function innerParams(obj, p, f, t, open) {
  const k = open === 'none' ? 2 * t : t; // épaisseur retirée en hauteur
  const q = { ...p };
  const need = (v, what) => { if (!(v > 0.2)) throw new Error(`Coque : paroi de ${t} mm trop épaisse pour ${what}.`); return v; };
  switch (obj.type) {
    case 'box': q.L = need(p.L - 2 * t, 'la longueur'); q.l = need(p.l - 2 * t, 'la largeur'); q.H = need(p.H - k, 'la hauteur'); q.r = Math.max(0, (p.r || 0) - t); q.c = Math.max(0, (p.c || 0) - t); q.cb = Math.max(0, (p.cb || 0) - t); break;
    case 'cyl': q.D = need(p.D - 2 * t, 'le diamètre'); q.H = need(p.H - k, 'la hauteur'); q.c = Math.max(0, (p.c || 0) - t); q.cb = Math.max(0, (p.cb || 0) - t); break;
    case 'cone': q.D1 = need(p.D1 - 2 * t, 'le diamètre du bas'); q.D2 = p.D2 > 0 ? need(p.D2 - 2 * t, 'le diamètre du haut') : 0; q.H = need(p.H - k, 'la hauteur'); break;
    case 'sphere': q.D = need(p.D - 2 * t, 'le diamètre'); break;
    case 'prism': q.S = need(p.S - 2 * t, 'la cote'); q.H = need(p.H - k, 'la hauteur'); break;
    default: break;
  }
  return q;
}

function applyShell(obj, p, f, poly, make) {
  const sh = obj.shell;
  const t = +sh.t;
  if (!(t > 0) || !shellOK(obj)) return poly;
  const open = obj.type === 'sphere' ? 'none' : sh.open || 'none';
  const q = innerParams(obj, p, f, t, open);
  const inner = make(q);
  // La cavité est centrée ; ouverte, elle est décalée et dépasse un peu du côté ouvert
  const H = p.H || p.D, Hi = q.H || q.D;
  let grow = 0;
  if (open !== 'none' && obj.type !== 'sphere') {
    grow = 0.05; // dépasse un peu pour que l'ouverture soit nette
    
    // cavité de hauteur Hi qui va du fond (z0 + t) au-delà du dessus
    const bottom = open === 'top' ? -H / 2 + t : -H / 2 - grow;
    const top = open === 'top' ? H / 2 + grow : H / 2 - t;
    const cav = make({ ...q, H: top - bottom });
    shiftZ(cav, (top + bottom) / 2);
    return finishShell(poly, cav);
  }
  return finishShell(poly, inner);
}
function shiftZ(poly, dz) { for (let i = 2; i < poly.pos.length; i += 3) poly.pos[i] += dz; }
function finishShell(poly, cavity) {
  const r = toPoly(subtract(fromPoly(poly), fromPoly(cavity)));
  if (!r.sizes.length) throw new Error('Coque vide.');
  return r;
}

// --- Rotation et mise en place ----------------------------------------
export function rotMatrix([rx, ry, rz]) {
  const d = Math.PI / 180;
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx * d), Math.sin(rx * d), Math.cos(ry * d), Math.sin(ry * d), Math.cos(rz * d), Math.sin(rz * d)];
  // R = Rz · Ry · Rx  (d'abord X, puis Y, puis Z)
  const m = [
    cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
    sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
    -sy, cy * sx, cy * cx,
  ];
  // Arrondit les valeurs quasi nulles (90° pile ⇒ 0 exact, pas 6e-17)
  return m.map((v) => (Math.abs(v) < 1e-12 ? 0 : v));
}

// Cotes réellement utilisées : on ajoute le jeu aux formes creusées.
// Le jeu s'applique au diamètre / à la largeur, pas à la hauteur.
export function effectiveParams(obj, jeu) {
  const p = { ...obj.p };
  if (obj.mode !== 'sub') return p;
  const j = obj.useJeu === false ? 0 : jeu;
  if (obj.type === 'screw') { p.j = j + SUB_EPS; p.H += SUB_EPS; return p; } // le jeu s'ajoute à chaque Ø du trou
  const grow = (k, v) => { if (k in p && p[k] > 0) p[k] += v; };
  for (const k of ['L', 'l', 'D', 'D1', 'D2']) grow(k, j + SUB_EPS);
  if ('Di' in p && p.Di > 0) p.Di = Math.max(0, p.Di - j - SUB_EPS);
  grow('H', SUB_EPS);
  return p;
}

// Fabrique la forme finale, tournée et posée à sa place.
// meshes : Map(id → {tris, size, center}) pour les objets « Fichier ».
export function buildShape(obj, jeu, meshes) {
  const p = effectiveParams(obj, jeu);
  // Réglages non numériques : les anciennes formes n'en ont pas toujours
  // (ou pas tous) → on complète avec les valeurs par défaut.
  const f = SHAPES[obj.type] ? { ...defaultFields(obj.type), ...(obj.f || {}) } : {};
  let poly;
  switch (obj.type) {
    case 'box': poly = makeBox(p, f); break;
    case 'cyl': poly = makeCyl(p, f); break;
    case 'cone': poly = makeCone(p); break;
    case 'sphere': poly = makeSphere(p); break;
    case 'text': poly = makeText(p, f); break;
    case 'plate': poly = makePlate(p, f); break;
    case 'prism': poly = makePrism(p, f); break;
    case 'screw': poly = makeScrew(p, f, p.j || 0); break;
    case 'thread': poly = makeThread(p, f, obj.mode); break;
    case 'sketch': poly = fixSolid(makeSketch(p, f)); break;
    case 'mesh': {
      const base = meshes.get(obj.meshId);
      if (!base) throw new Error('Fichier de la forme introuvable.');
      poly = makeMesh(p, base);
      break;
    }
    default: throw new Error(`Forme inconnue : ${obj.type}`);
  }
  if (obj.edges && obj.edges.k && obj.edges.k.length) poly = applyEdges(obj, p, poly);
  if (obj.shell && obj.shell.t > 0 && shellOK(obj)) {
    const mk = { box: makeBox, cyl: makeCyl, cone: (q) => makeCone(q), sphere: (q) => makeSphere(q), prism: makePrism }[obj.type];
    poly = applyShell(obj, p, f, poly, (q) => mk(q, f));
  }

  // 1) Rotation autour du centre de la forme
  const m = rotMatrix(obj.rot || [0, 0, 0]);
  const a = poly.pos;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < a.length; i += 3) {
    const x = a[i], y = a[i + 1], z = a[i + 2];
    a[i] = m[0] * x + m[1] * y + m[2] * z;
    a[i + 1] = m[3] * x + m[4] * y + m[5] * z;
    a[i + 2] = m[6] * x + m[7] * y + m[8] * z;
    for (let k = 0; k < 3; k++) { if (a[i + k] < min[k]) min[k] = a[i + k]; if (a[i + k] > max[k]) max[k] = a[i + k]; }
  }

  // 2) Mise en place : le centre de la forme va à la position demandée
  // (le jeu fait grossir la forme autour de son centre : elle reste centrée)
  const [px, py, pz] = obj.pos || [0, 0, 0];
  const tx = px - (min[0] + max[0]) / 2, ty = py - (min[1] + max[1]) / 2, tz = pz - (min[2] + max[2]) / 2;
  for (let i = 0; i < a.length; i += 3) { a[i] += tx; a[i + 1] += ty; a[i + 2] += tz; }
  poly.min = [min[0] + tx, min[1] + ty, min[2] + tz];
  poly.max = [max[0] + tx, max[1] + ty, max[2] + tz];
  return poly;
}

// Découpe chaque polygone en triangles (« en éventail ») pour l'affichage
export function polyToTris(poly) {
  let n = 0;
  for (const s of poly.sizes) n += s - 2;
  const out = new Float32Array(n * 9);
  let o = 0, base = 0;
  for (const s of poly.sizes) {
    for (let k = 1; k < s - 1; k++) {
      for (const idx of [0, k, k + 1]) {
        const v = (base + idx) * 3;
        out[o++] = poly.pos[v]; out[o++] = poly.pos[v + 1]; out[o++] = poly.pos[v + 2];
      }
    }
    base += s;
  }
  return out;
}

// Taille « vraie » d'une forme (sans le jeu), avant rotation
export function nominalSize(obj) {
  const p = obj.p;
  switch (obj.type) {
    case 'box': case 'mesh': case 'plate': return [p.L, p.l, p.H];
    case 'text': { const f = { ...defaultFields('text'), ...(obj.f || {}) }; const t = textShapes(f.txt, f.font, p.S, f.bold, 0, f.italic); return [t.width, t.height, p.H]; }
    case 'sketch': { const f = { ...defaultFields('sketch'), ...(obj.f || {}) }; const xs = (f.pts || []).map((q) => q[0]), ys = (f.pts || []).map((q) => q[1]); const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys); if (f.op === 'revolve') { const d = 2 * Math.max(...xs); return [d, d, h]; } return [w, h, p.H]; }
    case 'cyl': case 'sphere': case 'thread': return [p.D, p.D, obj.type === 'sphere' ? p.D : p.H];
    case 'cone': { const d = Math.max(p.D1, p.D2); return [d, d, p.H]; }
    case 'prism': { const f = { ...defaultFields('prism'), ...(obj.f || {}) }; const d = 2 * prismRadius(p.S, +f.n, f.meas); return [d, d, p.H]; }
    case 'screw': { const d = screwMaxD({ ...defaultFields('screw'), ...(obj.f || {}) }); return [d, d, p.H]; }
    default: return [0, 0, 0];
  }
}

// Demi-hauteur d'une forme une fois tournée (sans le jeu) : sert à la
// poser sur le plateau (Z du centre = demi-hauteur).
export function halfHeight(obj, meshes) {
  const p = buildShape({ ...obj, mode: 'add', pos: [0, 0, 0] }, 0, meshes);
  return (p.max[2] - p.min[2]) / 2;
}
