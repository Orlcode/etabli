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

// Écart-type de n·v sur une liste de triangles (pondéré par l'aire) :
// proche de 0 si toutes les faces font le même angle avec la direction v.
// C'est vrai pour l'AXE d'un cylindre (angle 90°) comme d'un cône (angle fixe).
function spreadAlong(tris, list, v) {
  let sw = 0, s1 = 0, s2 = 0;
  for (const t of list) {
    const r = rawNormal(tris, t), w = Math.hypot(...r) || 1e-12;
    const d = dot(r, v) / w;
    sw += w; s1 += w * d; s2 += w * d * d;
  }
  const m = s1 / sw;
  return Math.sqrt(Math.max(0, s2 / sw - m * m));
}

// Cercle qui passe au mieux par des points (vus dans l'axe) → centre + rayon
function fitCircle(pts) {
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sz = 0, sxz = 0, syz = 0, n = 0;
  for (const [x, y] of pts) {
    const z = x * x + y * y;
    sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y; sz += z; sxz += x * z; syz += y * z; n++;
  }
  const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]];
  const B = [-sxz, -syz, -sz];
  const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const d = det3(M);
  if (Math.abs(d) < 1e-12) return null;
  const col = (j) => M.map((row, i) => row.map((val, k) => (k === j ? B[i] : val)));
  const D = det3(col(0)) / d, E = det3(col(1)) / d, F = det3(col(2)) / d;
  const cx = -D / 2, cy = -E / 2;
  return { cx, cy, r: Math.sqrt(Math.max(0, cx * cx + cy * cy - F)) };
}

// Analyse l'endroit touché. Renvoie une description de ce qui a été trouvé :
//  { kind: 'plane' } ou
//  { kind: 'cyl', hole, axis, base, D, depth, segments: [ {type:'cyl'|'cone', s0, s1, r0, r1} ] }
//  (s = position le long de l'axe depuis « base », r = rayon à cet endroit)
export function analyze(tris, seed, point) {
  const { vertTris, ids } = adjacency(tris);
  const nSeed = unit(rawNormal(tris, seed));
  const COS = Math.cos((35 * Math.PI) / 180);
  const nT = tris.length / 9;

  // 1) Étalement sur la surface « lisse » autour du point touché
  let seen = new Uint8Array(nT);
  const region = [seed];
  seen[seed] = 1;
  for (let i = 0; i < region.length && region.length < 30000; i++) {
    const t = region[i];
    const nt = unit(rawNormal(tris, t));
    for (let k = 0; k < 3; k++)
      for (const u of vertTris[ids[t * 3 + k]]) {
        if (seen[u]) continue;
        if (dot(nt, unit(rawNormal(tris, u))) >= COS) { seen[u] = 1; region.push(u); }
      }
  }

  // 2) Face plane ou surface courbe ?
  const eig = normalCov(tris, region);
  const total = eig[0].val + eig[1].val + eig[2].val;
  if (eig[1].val < 0.02 * total) return { kind: 'plane', normal: nSeed, point, region };

  // 3) L'axe : la direction avec laquelle toutes les faces font le même angle
  let axis = unit(eig[0].vec), best = Infinity;
  for (const e of eig) {
    const v = unit(e.vec), sp = spreadAlong(tris, region, v);
    if (sp < best) { best = sp; axis = v; }
  }
  if (best > 0.25) return { kind: 'plane', normal: nSeed, point, region }; // surface trop irrégulière
  if (axis[2] < -1e-9 || (Math.abs(axis[2]) < 1e-9 && (axis[0] < 0 || (axis[0] === 0 && axis[1] < 0)))) axis = axis.map((v) => -v);

  // Centre de l'axe : cercle ajusté sur les sommets de la zone touchée
  const centerOf = (list, ax, uu, vv) => {
    const pts = [];
    for (const t of list) for (let k = 0; k < 3; k++) { const o = t * 9 + k * 3; const P = [tris[o], tris[o + 1], tris[o + 2]]; pts.push([dot(P, uu), dot(P, vv)]); }
    const c = fitCircle(pts);
    return c && { O: [0, 1, 2].map((i) => uu[i] * c.cx + vv[i] * c.cy), r: c.r };
  };
  const basis = (ax) => { const uu = unit(Math.abs(ax[2]) < 0.9 ? cross(ax, [0, 0, 1]) : cross(ax, [1, 0, 0])); return [uu, cross(ax, uu)]; };
  let [u, v] = basis(axis);
  let c0 = centerOf(region, axis, u, v);
  if (!c0) return { kind: 'plane', normal: nSeed, point, region };
  let O = c0.O;

  // Position d'un point par rapport à l'axe : s (le long de l'axe), rho (distance à l'axe)
  const local = (P) => {
    const rel = [P[0] - O[0], P[1] - O[1], P[2] - O[2]];
    const s = dot(rel, axis);
    const radial = [rel[0] - axis[0] * s, rel[1] - axis[1] * s, rel[2] - axis[2] * s];
    return { s, rho: Math.hypot(...radial), radial };
  };

  // 4) On rassemble TOUT le trou : faces qui « tournent autour » de l'axe
  //    (paroi droite + cône de fraisure). On les cherche par leur position
  //    autour de l'axe (pas par leurs voisins : les découpes laissent des
  //    petits triangles mal reliés), puis on garde le « tronçon » continu
  //    le long de l'axe qui contient le point touché.
  const collect = () => {
    const cand = [];
    for (let t = 0; t < nT; t++) {
      const n = unit(rawNormal(tris, t));
      if (Math.abs(dot(n, axis)) > 0.95) continue; // face plate (fond, dessus)
      let smin = Infinity, smax = -Infinity, rmax = 0, rsum = 0;
      for (let k = 0; k < 3; k++) {
        const o = t * 9 + k * 3, L = local([tris[o], tris[o + 1], tris[o + 2]]);
        if (L.s < smin) smin = L.s; if (L.s > smax) smax = L.s; if (L.rho > rmax) rmax = L.rho; rsum += L.rho;
      }
      if (rmax > 4 * c0.r + 1) continue;
      const o = t * 9;
      const C = [(tris[o] + tris[o + 3] + tris[o + 6]) / 3, (tris[o + 1] + tris[o + 4] + tris[o + 7]) / 3, (tris[o + 2] + tris[o + 5] + tris[o + 8]) / 3];
      const { rho, radial } = local(C);
      if (rho < 1e-6) continue;
      const tangent = cross(axis, radial.map((x) => x / rho));
      if (Math.abs(dot(n, tangent)) > 0.2) continue; // la normale « tourne » de côté : pas une face du trou
      cand.push({ t, smin, smax });
    }
    // On ne garde que les faces reliées au triangle touché, de proche en
    // proche. « Reliées » = elles se touchent (à 0,02 mm près), même si leurs
    // sommets ne sont pas partagés (petits triangles issus des découpes).
    const idx = new Map(cand.map((c, i) => [c.t, i]));
    if (!idx.has(seed)) return [seed];
    const box = cand.map((c) => {
      const o = c.t * 9;
      const xs = [tris[o], tris[o + 3], tris[o + 6]], ys = [tris[o + 1], tris[o + 4], tris[o + 7]], zs = [tris[o + 2], tris[o + 5], tris[o + 8]];
      return [Math.min(...xs) - 0.02, Math.min(...ys) - 0.02, Math.min(...zs) - 0.02, Math.max(...xs) + 0.02, Math.max(...ys) + 0.02, Math.max(...zs) + 0.02];
    });
    const touch = (p, q) => p[0] <= q[3] && p[3] >= q[0] && p[1] <= q[4] && p[4] >= q[1] && p[2] <= q[5] && p[5] >= q[2];
    const keep = new Uint8Array(cand.length);
    const queue = [idx.get(seed)];
    keep[queue[0]] = 1;
    while (queue.length) {
      const i = queue.pop();
      for (let j = 0; j < cand.length; j++) if (!keep[j] && touch(box[i], box[j])) { keep[j] = 1; queue.push(j); }
    }
    return cand.filter((_, i) => keep[i]).map((c) => c.t);
  };

  // Deux passes : la 2e affine l'axe et le centre sur la paroi droite
  let all = collect();
  for (let pass = 0; pass < 2; pass++) {
    const w = all.filter((t) => Math.abs(dot(unit(rawNormal(tris, t)), axis)) < 0.15);
    if (w.length < 6) break;
    const e = normalCov(tris, w);
    let ax = unit(e[0].vec);
    if (dot(ax, axis) < 0) ax = ax.map((x) => -x);
    axis = ax;
    [u, v] = basis(axis);
    const c = centerOf(w, axis, u, v);
    if (!c) break;
    c0 = c; O = c.O;
    all = collect();
  }

  // 5) On range les faces : paroi droite (cylindre) ou cône
  const walls = [], cones = [];
  for (const t of all) (Math.abs(dot(unit(rawNormal(tris, t)), axis)) < 0.15 ? walls : cones).push(t);
  const stats = (list) => {
    let s0 = Infinity, s1 = -Infinity;
    const pts = [];
    for (const t of list) for (let k = 0; k < 3; k++) {
      const o = t * 9 + k * 3; const L = local([tris[o], tris[o + 1], tris[o + 2]]);
      pts.push(L); if (L.s < s0) s0 = L.s; if (L.s > s1) s1 = L.s;
    }
    return { s0, s1, pts };
  };
  const segments = [];
  if (walls.length) {
    const w = stats(walls);
    const fit = fitCircle(w.pts.map(({ radial }) => [dot(radial, u), dot(radial, v)]));
    const r = fit ? fit.r : w.pts.reduce((acc, p) => acc + p.rho, 0) / w.pts.length;
    segments.push({ type: 'cyl', s0: w.s0, s1: w.s1, r0: r, r1: r });
  }
  if (cones.length) {
    const c = stats(cones);
    // Rayon aux deux bouts du cône : droite qui passe au mieux par (s, rho)
    let n = 0, ss = 0, sr = 0, sss = 0, ssr = 0;
    for (const p of c.pts) { n++; ss += p.s; sr += p.rho; sss += p.s * p.s; ssr += p.s * p.rho; }
    const den = n * sss - ss * ss;
    const k = Math.abs(den) < 1e-12 ? 0 : (n * ssr - ss * sr) / den;
    const b0 = (sr - k * ss) / n;
    if (c.s1 - c.s0 > 0.05) segments.push({ type: 'cone', s0: c.s0, s1: c.s1, r0: Math.max(0, b0 + k * c.s0), r1: Math.max(0, b0 + k * c.s1) });
  }
  if (!segments.length) return { kind: 'plane', normal: nSeed, point, region };

  // 6) Trou ou tenon : les faces regardent-elles vers l'axe ?
  let sgn = 0;
  for (const t of all) {
    const o = t * 9;
    const C = [(tris[o] + tris[o + 3] + tris[o + 6]) / 3, (tris[o + 1] + tris[o + 4] + tris[o + 7]) / 3, (tris[o + 2] + tris[o + 5] + tris[o + 8]) / 3];
    sgn += dot(rawNormal(tris, t), local(C).radial);
  }

  const smin = Math.min(...segments.map((g) => g.s0)), smax = Math.max(...segments.map((g) => g.s1));
  const base = [0, 1, 2].map((i) => O[i] + axis[i] * smin);
  for (const g of segments) { g.s0 -= smin; g.s1 -= smin; }
  segments.sort((a, b) => a.s0 - b.s0);
  const main = segments.find((g) => g.type === 'cyl') || segments[0];
  return {
    kind: 'cyl', hole: sgn < 0, axis, base, segments,
    D: 2 * Math.min(main.r0, main.r1), depth: smax - smin, region: all, point,
  };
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
