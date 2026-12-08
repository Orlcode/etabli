// =====================================================================
//  csg.js — Additionner et soustraire des formes
// ---------------------------------------------------------------------
//  CSG = « Constructive Solid Geometry » (géométrie de construction de
//  solides) : on fabrique une pièce en ajoutant ou en retirant des
//  volumes simples, comme dans FreeCAD.
//
//  Méthode, en 3 temps, pour combiner une pièce A et une forme B :
//   1. Tri rapide : les faces de A loin de B (hors de son « carton »)
//      ne peuvent pas être touchées : on les garde telles quelles.
//   2. Découpe : chaque face proche est coupée là où elle croise les
//      faces de l'autre forme. On obtient des petits morceaux.
//   3. Dedans ou dehors ? Pour chaque morceau, on prend un point juste
//      devant lui et on lance un « rayon » : s'il traverse la surface de
//      l'autre forme un nombre impair de fois, le point est DEDANS.
//      (Comme compter les murs qu'on traverse pour sortir d'une maison.)
//   Puis on garde les bons morceaux :
//   - addition     : A hors de B  +  B hors de A
//   - soustraction : A hors de B  +  B dans A (retourné : ce sont les
//                    parois du creux)
//
//  Cette méthode reste rapide même avec un STL de dizaines de milliers
//  de triangles, car seul le voisinage de la forme ajoutée est calculé.
// =====================================================================

const EPS = 1e-5; // tolérance : 0,00001 mm
const COPLANAR = 0, FRONT = 1, BACK = 2, SPANNING = 3;

// Un polygone = liste de sommets [x,y,z] + son plan (normale n, distance w)
function makePolygon(verts) {
  // Normale par la méthode de Newell : fiable même si 3 sommets sont alignés
  let nx = 0, ny = 0, nz = 0, cx = 0, cy = 0, cz = 0;
  const n = verts.length;
  for (let i = 0; i < n; i++) {
    const a = verts[i], b = verts[(i + 1) % n];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
    cx += a[0]; cy += a[1]; cz += a[2];
  }
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-12) return null; // polygone écrasé : on l'ignore
  nx /= l; ny /= l; nz /= l;
  return { v: verts, n: [nx, ny, nz], w: (nx * cx + ny * cy + nz * cz) / n };
}

function flip(p) {
  return { v: p.v.slice().reverse(), n: [-p.n[0], -p.n[1], -p.n[2]], w: -p.w };
}

// Range un polygone par rapport à un plan, en le coupant s'il traverse
function split(plane, poly, coFront, coBack, front, back) {
  const [nx, ny, nz] = plane.n, w = plane.w;
  const types = new Array(poly.v.length);
  let all = 0;
  for (let i = 0; i < poly.v.length; i++) {
    const p = poly.v[i];
    const t = nx * p[0] + ny * p[1] + nz * p[2] - w;
    const type = t < -EPS ? BACK : t > EPS ? FRONT : COPLANAR;
    all |= type;
    types[i] = type;
  }
  switch (all) {
    case COPLANAR:
      (nx * poly.n[0] + ny * poly.n[1] + nz * poly.n[2] > 0 ? coFront : coBack).push(poly);
      break;
    case FRONT: front.push(poly); break;
    case BACK: back.push(poly); break;
    default: {
      const f = [], b = [];
      const n = poly.v.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const ti = types[i], tj = types[j], vi = poly.v[i], vj = poly.v[j];
        if (ti !== BACK) f.push(vi);
        if (ti !== FRONT) b.push(vi);
        if ((ti | tj) === SPANNING) {
          const den = nx * (vj[0] - vi[0]) + ny * (vj[1] - vi[1]) + nz * (vj[2] - vi[2]);
          const t = (w - (nx * vi[0] + ny * vi[1] + nz * vi[2])) / den;
          const v = [vi[0] + (vj[0] - vi[0]) * t, vi[1] + (vj[1] - vi[1]) * t, vi[2] + (vj[2] - vi[2]) * t];
          f.push(v);
          b.push(v);
        }
      }
      // Les morceaux gardent le plan d'origine (évite d'accumuler des erreurs)
      if (f.length >= 3) front.push({ v: f, n: poly.n, w: poly.w });
      if (b.length >= 3) back.push({ v: b, n: poly.n, w: poly.w });
    }
  }
}

function pushAll(dst, src) { for (let i = 0; i < src.length; i++) dst.push(src[i]); }

// --- Conversions avec le format compact {pos, sizes} -------------------
export function fromPoly(poly) {
  const list = [];
  let o = 0;
  for (const s of poly.sizes) {
    const verts = [];
    for (let k = 0; k < s; k++, o += 3) verts.push([poly.pos[o], poly.pos[o + 1], poly.pos[o + 2]]);
    const p = makePolygon(verts);
    if (p) list.push(p);
  }
  return list;
}

export function toPoly(list) {
  let total = 0;
  for (const p of list) total += p.v.length;
  const pos = new Float64Array(total * 3), sizes = new Uint32Array(list.length);
  let o = 0;
  list.forEach((p, i) => {
    sizes[i] = p.v.length;
    for (const v of p.v) { pos[o++] = v[0]; pos[o++] = v[1]; pos[o++] = v[2]; }
  });
  return { pos, sizes };
}


// --- Outils de « cartons » (boîtes englobantes) ------------------------
function polyBox(p) {
  let a = Infinity, b = Infinity, c = Infinity, d = -Infinity, e = -Infinity, f = -Infinity;
  for (const v of p.v) {
    if (v[0] < a) a = v[0]; if (v[0] > d) d = v[0];
    if (v[1] < b) b = v[1]; if (v[1] > e) e = v[1];
    if (v[2] < c) c = v[2]; if (v[2] > f) f = v[2];
  }
  return [a, b, c, d, e, f];
}

const M = 1e-4; // marge des cartons
const hit = (p, q) =>
  p[0] <= q[3] + M && p[3] >= q[0] - M && p[1] <= q[4] + M && p[4] >= q[1] - M && p[2] <= q[5] + M && p[5] >= q[2] - M;

function boxOfList(list) {
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const p of list) {
    const q = polyBox(p);
    for (let k = 0; k < 3; k++) { if (q[k] < b[k]) b[k] = q[k]; if (q[k + 3] > b[k + 3]) b[k + 3] = q[k + 3]; }
  }
  return b;
}

// 1. Sépare les faces qui touchent un carton de celles qui en sont loin
function nearFar(list, box) {
  const near = [], far = [];
  for (const p of list) (hit(polyBox(p), box) ? near : far).push(p);
  return { near, far };
}

// 2. Coupe chaque face de P le long des faces de Q qui la croisent
function fragment(P, Q) {
  const qb = Q.map(polyBox);
  const out = [];
  for (const p of P) {
    const pb = polyBox(p);
    let frags = [p], boxes = [pb];
    for (let j = 0; j < Q.length; j++) {
      if (!hit(pb, qb[j])) continue;
      const nf = [], nb = [];
      for (let i = 0; i < frags.length; i++) {
        if (!hit(boxes[i], qb[j])) { nf.push(frags[i]); nb.push(boxes[i]); continue; }
        const pieces = [];
        split(Q[j], frags[i], pieces, pieces, pieces, pieces);
        if (pieces.length === 1) { nf.push(pieces[0]); nb.push(boxes[i]); }
        else for (const q of pieces) { nf.push(q); nb.push(polyBox(q)); }
      }
      frags = nf; boxes = nb;
    }
    pushAll(out, frags);
  }
  return out;
}

// 3. Test « dedans / dehors » par lancer de rayon, accéléré par une grille
// (on range les triangles dans des cases vues de dessus, pour ne tester
// que ceux qui sont sous le rayon).
class Classifier {
  constructor(list) {
    const t = [];
    for (const p of list) for (let k = 1; k < p.v.length - 1; k++) t.push(p.v[0], p.v[k], p.v[k + 1]);
    this.n = t.length / 3;
    const tri = (this.tri = new Float64Array(this.n * 9));
    t.forEach((v, i) => { tri[i * 3] = v[0]; tri[i * 3 + 1] = v[1]; tri[i * 3 + 2] = v[2]; });
    this.box = boxOfList(list);
    const [x0, y0, , x1, y1] = this.box;
    const res = Math.max(1, Math.min(256, Math.ceil(Math.sqrt(this.n / 2))));
    this.res = res;
    this.cw = Math.max((x1 - x0) / res, 1e-6);
    this.ch = Math.max((y1 - y0) / res, 1e-6);
    const cells = Array.from({ length: res * res }, () => []);
    for (let i = 0; i < this.n; i++) {
      const o = i * 9;
      const ax = Math.min(tri[o], tri[o + 3], tri[o + 6]), bx = Math.max(tri[o], tri[o + 3], tri[o + 6]);
      const ay = Math.min(tri[o + 1], tri[o + 4], tri[o + 7]), by = Math.max(tri[o + 1], tri[o + 4], tri[o + 7]);
      const [c0, c1, r0, r1] = [this.cx(ax), this.cx(bx), this.cy(ay), this.cy(by)];
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) cells[r * res + c].push(i);
    }
    this.cells = cells;
    this.stamp = new Uint32Array(this.n);
    this.round = 0;
  }
  cx(x) { return Math.min(this.res - 1, Math.max(0, Math.floor((x - this.box[0]) / this.cw))); }
  cy(y) { return Math.min(this.res - 1, Math.max(0, Math.floor((y - this.box[1]) / this.ch))); }

  // Compte les traversées d'un rayon presque vertical (légèrement penché
  // pour ne pas tomber pile sur une arête)
  crossings(p, d) {
    const zEnd = d[2] > 0 ? this.box[5] + 1 : this.box[2] - 1;
    const len = (zEnd - p[2]) / d[2];
    const ex = p[0] + d[0] * len, ey = p[1] + d[1] * len;
    const c0 = this.cx(Math.min(p[0], ex)), c1 = this.cx(Math.max(p[0], ex));
    const r0 = this.cy(Math.min(p[1], ey)), r1 = this.cy(Math.max(p[1], ey));
    const tri = this.tri, stamp = this.stamp, round = ++this.round;
    let count = 0;
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++)
        for (const i of this.cells[r * this.res + c]) {
          if (stamp[i] === round) continue;
          stamp[i] = round;
          const o = i * 9;
          const e1x = tri[o + 3] - tri[o], e1y = tri[o + 4] - tri[o + 1], e1z = tri[o + 5] - tri[o + 2];
          const e2x = tri[o + 6] - tri[o], e2y = tri[o + 7] - tri[o + 1], e2z = tri[o + 8] - tri[o + 2];
          const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-14 && det < 1e-14) continue;
          const inv = 1 / det;
          const tx = p[0] - tri[o], ty = p[1] - tri[o + 1], tz = p[2] - tri[o + 2];
          const u = (tx * px + ty * py + tz * pz) * inv;
          if (u < 0 || u > 1) continue;
          const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
          const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
          if (v < 0 || u + v > 1) continue;
          if ((e2x * qx + e2y * qy + e2z * qz) * inv > 0) count++;
        }
    return count;
  }

  inside(p) {
    const b = this.box;
    if (p[0] < b[0] || p[0] > b[3] || p[1] < b[1] || p[1] > b[4] || p[2] < b[2] || p[2] > b[5]) return false;
    // Deux rayons (vers le haut, vers le bas). S'ils ne sont pas d'accord
    // (rayon tombé sur une arête), un troisième tranche.
    const a = this.crossings(p, RAY_UP) & 1;
    const c = this.crossings(p, RAY_DOWN) & 1;
    if (a === c) return a === 1;
    return (this.crossings(p, RAY_UP2) & 1) === 1;
  }
}

const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const RAY_UP = norm([0.00131, 0.00217, 1]);
const RAY_DOWN = norm([-0.00173, 0.00089, -1]);
const RAY_UP2 = norm([-0.00241, -0.00113, 1]);
const DELTA = 2e-4; // on regarde à 0,0002 mm de part et d'autre de chaque morceau

function probe(p, sign) {
  let x = 0, y = 0, z = 0;
  for (const v of p.v) { x += v[0]; y += v[1]; z += v[2]; }
  const n = p.v.length, d = DELTA * sign;
  return [x / n + p.n[0] * d, y / n + p.n[1] * d, z / n + p.n[2] * d];
}

// --- Les opérations ----------------------------------------------------
// A + B
export function union(A, B) {
  const a = nearFar(A, boxOfList(B)), b = nearFar(B, boxOfList(A));
  const fa = fragment(a.near, b.near), fb = fragment(b.near, a.near);
  const inA = new Classifier(A), inB = new Classifier(B);
  const out = [...a.far, ...b.far];
  for (const f of fa) if (!inB.inside(probe(f, 1))) out.push(f);
  // (le 2e test évite les faces en double quand A et B ont une face commune)
  for (const f of fb) if (!inA.inside(probe(f, 1)) && !inA.inside(probe(f, -1))) out.push(f);
  return out;
}

// A − B
export function subtract(A, B) {
  const a = nearFar(A, boxOfList(B)), b = nearFar(B, boxOfList(A));
  const fa = fragment(a.near, b.near), fb = fragment(b.near, a.near);
  const inA = new Classifier(A), inB = new Classifier(B);
  const out = [...a.far];
  for (const f of fa) if (!inB.inside(probe(f, -1))) out.push(f);
  // (des deux côtés dans A : sinon B ne fait que toucher A, rien à creuser)
  for (const f of fb) if (inA.inside(probe(f, 1)) && inA.inside(probe(f, -1))) out.push(flip(f));
  return out;
}

// A ∩ B : seulement la partie commune aux deux formes
// (sert à « rogner » une forme : par exemple un remplissage à la surface de la pièce)
export function intersect(A, B) {
  const a = nearFar(A, boxOfList(B)), b = nearFar(B, boxOfList(A));
  const fa = fragment(a.near, b.near), fb = fragment(b.near, a.near);
  const inA = new Classifier(A), inB = new Classifier(B);
  const out = [];
  // Faces de A qui sont dans B (une face commune n'est gardée qu'une fois : celle de A)
  for (const f of fa) if (inB.inside(probe(f, -1))) out.push(f);
  for (const f of fb) if (inA.inside(probe(f, -1)) && inA.inside(probe(f, 1))) out.push(f);
  return out;
}
