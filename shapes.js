import { extrudeShapes } from './polygon.js';
import { textShapes } from './text.js';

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
    params: [['S', 'Hauteur des lettres', 10], ['H', 'Épaisseur (relief)', 2]],
    // Réglages qui ne sont pas des nombres
    fields: [['txt', 'Texte', 'text', 'Texte'], ['font', 'Police', 'font', 'classique'], ['bold', 'Gras', 'bool', false]],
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
  const { shapes } = textShapes(f.txt, f.font, p.S, f.bold);
  if (!shapes.length) throw new Error('Texte vide.');
  extrudeShapes(b, shapes, -p.H / 2, p.H / 2);
  return b.done();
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
    case 'mesh': {
      const base = meshes.get(obj.meshId);
      if (!base) throw new Error('Fichier de la forme introuvable.');
      poly = makeMesh(p, base);
      break;
    }
    default: throw new Error(`Forme inconnue : ${obj.type}`);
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
    case 'text': { const f = { ...defaultFields('text'), ...(obj.f || {}) }; const t = textShapes(f.txt, f.font, p.S, f.bold); return [t.width, t.height, p.H]; }
    case 'cyl': case 'sphere': return [p.D, p.D, obj.type === 'sphere' ? p.D : p.H];
    case 'cone': { const d = Math.max(p.D1, p.D2); return [d, d, p.H]; }
    default: return [0, 0, 0];
  }
}

// Demi-hauteur d'une forme une fois tournée (sans le jeu) : sert à la
// poser sur le plateau (Z du centre = demi-hauteur).
export function halfHeight(obj, meshes) {
  const p = buildShape({ ...obj, mode: 'add', pos: [0, 0, 0] }, 0, meshes);
  return (p.max[2] - p.min[2]) / 2;
}
