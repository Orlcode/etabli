// =====================================================================
//  measure.js — Mesurer au doigt un trou, un cylindre ou une face
// ---------------------------------------------------------------------
//  Quand on touche la pièce :
//   1. On part du triangle touché et on « s'étale » sur ses voisins tant
//      que la surface tourne doucement (moins de 35° d'un triangle à
//      l'autre). Sur un trou, on récupère ainsi toute sa paroi.
//   2. On cherche l'AXE : sur un cylindre, toutes les faces regardent
//      perpendiculairement à l'axe. L'axe est donc la direction vers
//      laquelle aucune face ne regarde (calcul de « valeurs propres »).
//   3. On projette la paroi à plat (vue dans l'axe) et on cherche le
//      cercle qui passe au mieux par ses points → centre et diamètre.
//   4. Trou ou tenon ? Si les faces regardent vers l'axe, c'est un trou.
// =====================================================================

const adjCache = new WeakMap();

// Voisins de chaque triangle (triangles qui partagent un sommet)
function adjacency(tris) {
  if (adjCache.has(tris)) return adjCache.get(tris);
  const n = tris.length / 9;
  const map = new Map();
  const key = (o) => `${Math.round(tris[o] * 1e4)},${Math.round(tris[o + 1] * 1e4)},${Math.round(tris[o + 2] * 1e4)}`;
  const vertTris = []; // pour chaque sommet : les triangles qui l'utilisent
  const ids = new Int32Array(n * 3); // pour chaque coin de triangle : son sommet
  for (let t = 0; t < n; t++)
    for (let k = 0; k < 3; k++) {
      const kk = key(t * 9 + k * 3);
      let id = map.get(kk);
      if (id === undefined) { id = vertTris.length; map.set(kk, id); vertTris.push([]); }
      vertTris[id].push(t);
      ids[t * 3 + k] = id;
    }
  const res = { vertTris, ids };
  adjCache.set(tris, res);
  return res;
}

// Normale « pondérée » (sa longueur = 2 × l'aire du triangle)
function rawNormal(tris, t) {
  const o = t * 9;
  const ux = tris[o + 3] - tris[o], uy = tris[o + 4] - tris[o + 1], uz = tris[o + 5] - tris[o + 2];
  const vx = tris[o + 6] - tris[o], vy = tris[o + 7] - tris[o + 1], vz = tris[o + 8] - tris[o + 2];
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
}
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// Valeurs et vecteurs propres d'une matrice 3×3 symétrique (méthode de Jacobi)
function eigen(m) {
  const a = [[m[0], m[1], m[2]], [m[1], m[3], m[4]], [m[2], m[4], m[5]]];
  const v = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let it = 0; it < 50; it++) {
    let p = 0, q = 1;
    if (Math.abs(a[0][2]) > Math.abs(a[p][q])) [p, q] = [0, 2];
    if (Math.abs(a[1][2]) > Math.abs(a[p][q])) [p, q] = [1, 2];
    if (Math.abs(a[p][q]) < 1e-12) break;
    const th = 0.5 * Math.atan2(2 * a[p][q], a[q][q] - a[p][p]);
    const c = Math.cos(th), s = Math.sin(th);
    for (let k = 0; k < 3; k++) {
      const akp = a[k][p], akq = a[k][q];
      a[k][p] = c * akp - s * akq; a[k][q] = s * akp + c * akq;
    }
    for (let k = 0; k < 3; k++) {
      const apk = a[p][k], aqk = a[q][k];
      a[p][k] = c * apk - s * aqk; a[q][k] = s * apk + c * aqk;
    }
    for (let k = 0; k < 3; k++) {
      const vkp = v[k][p], vkq = v[k][q];
      v[k][p] = c * vkp - s * vkq; v[k][q] = s * vkp + c * vkq;
    }
  }
  return [0, 1, 2].map((i) => ({ val: a[i][i], vec: [v[0][i], v[1][i], v[2][i]] })).sort((x, y) => x.val - y.val);
}

function normalCov(tris, list) {
  const m = [0, 0, 0, 0, 0, 0];
  for (const t of list) {
    const r = rawNormal(tris, t);
    const l = Math.hypot(...r) || 1;
    const [x, y, z] = [r[0] / l, r[1] / l, r[2] / l];
    const w = l; // pondéré par l'aire
    m[0] += w * x * x; m[1] += w * x * y; m[2] += w * x * z; m[3] += w * y * y; m[4] += w * y * z; m[5] += w * z * z;
  }
  return eigen(m);
}

// Analyse l'endroit touché. Renvoie une description de ce qui a été trouvé.
export function analyze(tris, seed, point) {
  const { vertTris, ids } = adjacency(tris);
  const nSeed = unit(rawNormal(tris, seed));
  const COS = Math.cos((35 * Math.PI) / 180);

  // 1) Étalement sur la surface « lisse » autour du point touché
  const seen = new Uint8Array(tris.length / 9);
  const region = [seed];
  seen[seed] = 1;
  for (let i = 0; i < region.length && region.length < 30000; i++) {
    const t = region[i];
    const nt = unit(rawNormal(tris, t));
    for (let k = 0; k < 3; k++)
      for (const u of vertTris[ids[t * 3 + k]]) {
        if (seen[u]) continue;
        const nu = unit(rawNormal(tris, u));
        if (dot(nt, nu) >= COS) { seen[u] = 1; region.push(u); }
      }
  }

  // 2) Face plane ou surface courbe ?
  let eig = normalCov(tris, region);
  const total = eig[0].val + eig[1].val + eig[2].val;
  if (eig[1].val < 0.02 * total) {
    return { kind: 'plane', normal: nSeed, point, region };
  }
  let axis = unit(eig[0].vec);
  // On ne garde que les faces bien perpendiculaires à l'axe (la paroi)
  let wall = region.filter((t) => Math.abs(dot(unit(rawNormal(tris, t)), axis)) < 0.35);
  if (wall.length < 3) return { kind: 'plane', normal: nSeed, point, region };
  eig = normalCov(tris, wall);
  axis = unit(eig[0].vec);
  if (axis[2] < -1e-9 || (Math.abs(axis[2]) < 1e-9 && (axis[0] < 0 || (axis[0] === 0 && axis[1] < 0)))) axis = axis.map((v) => -v);

  // 3) Cercle qui passe au mieux par les sommets de la paroi
  const u = unit(Math.abs(axis[2]) < 0.9 ? cross(axis, [0, 0, 1]) : cross(axis, [1, 0, 0]));
  const v = cross(axis, u);
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sz = 0, sxz = 0, syz = 0, n = 0;
  let amin = Infinity, amax = -Infinity;
  for (const t of wall)
    for (let k = 0; k < 3; k++) {
      const o = t * 9 + k * 3;
      const P = [tris[o], tris[o + 1], tris[o + 2]];
      const x = dot(P, u), y = dot(P, v), a = dot(P, axis), z = x * x + y * y;
      sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sz += z; sxz += x * z; syz += y * z; n++;
      if (a < amin) amin = a; if (a > amax) amax = a;
    }
  // Résout  [sxx sxy sx; sxy syy sy; sx sy n] · [D E F] = −[sxz syz sz]
  const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
  const B = [-sxz, -syz, -sz];
  const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det3(M);
  if (Math.abs(d) < 1e-12) return { kind: 'plane', normal: nSeed, point, region };
  const col = (j) => M.map((row, i) => row.map((val, k) => (k === j ? B[i] : val)));
  const D = det3(col(0)) / d, E = det3(col(1)) / d, F = det3(col(2)) / d;
  const cx = -D / 2, cy = -E / 2;
  const r = Math.sqrt(Math.max(0, cx * cx + cy * cy - F));

  // Centre en 3D, au bas de la paroi (le long de l'axe)
  const base = [0, 1, 2].map((i) => u[i] * cx + v[i] * cy + axis[i] * amin);

  // 4) Trou ou tenon : les faces regardent-elles vers l'axe ?
  let s = 0;
  for (const t of wall) {
    const o = t * 9;
    const c = [(tris[o] + tris[o + 3] + tris[o + 6]) / 3, (tris[o + 1] + tris[o + 4] + tris[o + 7]) / 3, (tris[o + 2] + tris[o + 5] + tris[o + 8]) / 3];
    const rel = [c[0] - base[0], c[1] - base[1], c[2] - base[2]];
    const along = dot(rel, axis);
    const radial = [rel[0] - axis[0] * along, rel[1] - axis[1] * along, rel[2] - axis[2] * along];
    s += dot(rawNormal(tris, t), radial);
  }

  return { kind: 'cyl', hole: s < 0, axis, base, D: 2 * r, depth: amax - amin, region: wall, point };
}

// Triangles d'une liste d'indices (pour les surligner dans la vue)
export function regionTris(tris, list) {
  const out = new Float32Array(list.length * 9);
  list.forEach((t, i) => out.set(tris.subarray(t * 9, t * 9 + 9), i * 9));
  return out;
}

// Rotation (en degrés X, Y, Z) qui oriente l'axe d'un cylindre selon « axis »
export function rotationForAxis(axis) {
  const ry = (Math.acos(Math.max(-1, Math.min(1, axis[2]))) * 180) / Math.PI;
  const rz = Math.hypot(axis[0], axis[1]) < 1e-9 ? 0 : (Math.atan2(axis[1], axis[0]) * 180) / Math.PI;
  return [0, Math.round(ry * 100) / 100, Math.round(rz * 100) / 100];
}
