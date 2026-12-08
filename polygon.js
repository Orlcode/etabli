// =====================================================================
//  polygon.js — Formes plates (2D) : contours, trous, triangulation
// ---------------------------------------------------------------------
//  Sert au texte et aux plaques. Une forme plate = un contour extérieur
//  + d'éventuels trous (l'intérieur d'un « o », d'un « e »…).
//  Pour en faire un volume, il faut :
//   1. découper le dessus (et le dessous) en triangles : c'est la
//      « triangulation ». On utilise la méthode des « oreilles » : on
//      coupe un à un les coins qui forment un triangle sans rien dedans.
//   2. monter des murs le long de chaque contour.
// =====================================================================

export function area(loop) {
  let a = 0;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) a += (loop[j][0] - loop[i][0]) * (loop[j][1] + loop[i][1]);
  return a / 2; // > 0 : sens anti-horaire
}

export function pointInLoop(p, loop) {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i], [xj, yj] = loop[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Range des contours en formes « extérieur + trous », d'après leur imbrication
export function nestLoops(loops) {
  const items = loops.map((l) => ({ l, a: Math.abs(area(l)), depth: 0, parent: null }));
  for (const it of items) {
    let best = null;
    for (const o of items) {
      if (o === it || o.a <= it.a) continue;
      if (pointInLoop(it.l[0], o.l)) { it.depth++; if (!best || o.a < best.a) best = o; }
    }
    it.parent = best;
  }
  const shapes = [];
  const map = new Map();
  for (const it of items)
    if (it.depth % 2 === 0) {
      const outer = area(it.l) < 0 ? it.l.slice().reverse() : it.l; // extérieur : anti-horaire
      const s = { outer, holes: [] };
      map.set(it, s);
      shapes.push(s);
    }
  for (const it of items)
    if (it.depth % 2 === 1 && map.has(it.parent)) map.get(it.parent).holes.push(area(it.l) > 0 ? it.l.slice().reverse() : it.l); // trou : horaire
  return shapes;
}

// --- Triangulation ---------------------------------------------------
const cross2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function segIntersect(p1, p2, p3, p4) {
  const d1 = cross2(p3, p4, p1), d2 = cross2(p3, p4, p2), d3 = cross2(p1, p2, p3), d4 = cross2(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

// Relie chaque trou au contour par un « pont » pour obtenir un seul contour
function bridgeHoles(outer, holes) {
  let poly = outer.slice();
  const sorted = holes.map((h) => {
    let mi = 0;
    for (let i = 1; i < h.length; i++) if (h[i][0] > h[mi][0]) mi = i;
    return { h, mi };
  }).sort((a, b) => b.h[b.mi][0] - a.h[a.mi][0]);

  for (let k = 0; k < sorted.length; k++) {
    const { h, mi } = sorted[k];
    const M = h[mi];
    // Arêtes qui ne doivent pas être croisées par le pont
    const others = [];
    const addEdges = (l) => { for (let i = 0; i < l.length; i++) others.push([l[i], l[(i + 1) % l.length]]); };
    addEdges(poly);
    for (let j = k; j < sorted.length; j++) addEdges(sorted[j].h);
    // Le sommet le plus proche du contour, visible depuis M
    const cands = poly.map((P, i) => ({ P, i, d: (P[0] - M[0]) ** 2 + (P[1] - M[1]) ** 2 })).sort((a, b) => (b.P[0] >= M[0]) - (a.P[0] >= M[0]) || a.d - b.d);
    let chosen = -1;
    for (const c of cands) {
      let ok = true;
      for (const [a, b] of others) {
        if (a === c.P || b === c.P || a === M || b === M) continue;
        if (segIntersect(M, c.P, a, b)) { ok = false; break; }
      }
      if (ok) { chosen = c.i; break; }
    }
    if (chosen < 0) chosen = cands[0].i;
    const P = poly[chosen];
    const holeSeq = [];
    for (let i = 0; i <= h.length; i++) holeSeq.push(h[(mi + i) % h.length]);
    poly = [...poly.slice(0, chosen + 1), ...holeSeq, P, ...poly.slice(chosen + 1)];
  }
  return poly;
}

// Coupe les « oreilles » une par une. Renvoie des triangles [[a,b,c]…]
export function triangulate(outer, holes = []) {
  const pts = holes.length ? bridgeHoles(outer, holes) : outer.slice();
  const idx = pts.map((_, i) => i);
  const tris = [];
  const isReflex = (i0, i1, i2) => cross2(pts[i0], pts[i1], pts[i2]) <= 1e-12;
  const inTri = (p, a, b, c) => cross2(a, b, p) >= 0 && cross2(b, c, p) >= 0 && cross2(c, a, p) >= 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 100000) {
    let cut = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
      const a = pts[i0], b = pts[i1], c = pts[i2];
      const cr = cross2(a, b, c);
      if (Math.abs(cr) < 1e-14) { idx.splice(k, 1); cut = true; break; } // sommet aligné : on l'enlève
      if (cr < 0) continue; // coin rentrant : pas une oreille
      let empty = true;
      for (const j of idx) {
        if (j === i0 || j === i1 || j === i2) continue;
        const p = pts[j];
        if ((p[0] === a[0] && p[1] === a[1]) || (p[0] === b[0] && p[1] === b[1]) || (p[0] === c[0] && p[1] === c[1])) continue;
        if (inTri(p, a, b, c)) { empty = false; break; }
      }
      if (empty) { tris.push([a, b, c]); idx.splice(k, 1); cut = true; break; }
    }
    if (!cut) {
      // Cas difficile (contour abîmé) : on force la découpe pour ne pas bloquer
      tris.push([pts[idx[0]], pts[idx[1]], pts[idx[2]]]);
      idx.splice(1, 1);
    }
  }
  if (idx.length === 3) tris.push([pts[idx[0]], pts[idx[1]], pts[idx[2]]]);
  return tris.filter((t) => cross2(t[0], t[1], t[2]) > 1e-12);
}

// Fait monter des formes plates entre z0 et z1, dans un « Builder » (shapes.js)
export function extrudeShapes(b, shapes, z0, z1) {
  for (const { outer, holes } of shapes) {
    for (const [p, q, r] of triangulate(outer, holes)) {
      b.add([[p[0], p[1], z1], [q[0], q[1], z1], [r[0], r[1], z1]]);
      b.add([[r[0], r[1], z0], [q[0], q[1], z0], [p[0], p[1], z0]]);
    }
    for (const loop of [outer, ...holes])
      for (let i = 0; i < loop.length; i++) {
        const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length];
        b.add([[ax, ay, z0], [bx, by, z0], [bx, by, z1], [ax, ay, z1]]);
      }
  }
}

// Simplifie un contour fermé (méthode de Douglas-Peucker) : enlève les
// points inutiles tant que l'écart reste sous « tol »
export function simplify(loop, tol) {
  if (loop.length < 8) return loop;
  // On coupe la boucle en deux au point le plus éloigné du premier
  let far = 0, fd = -1;
  for (let i = 1; i < loop.length; i++) { const d = (loop[i][0] - loop[0][0]) ** 2 + (loop[i][1] - loop[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const dp = (pts) => {
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [s, e] = stack.pop();
      const [ax, ay] = pts[s], [bx, by] = pts[e];
      const L = Math.hypot(bx - ax, by - ay) || 1e-12;
      let md = -1, mi = -1;
      for (let i = s + 1; i < e; i++) {
        const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;
        if (d > md) { md = d; mi = i; }
      }
      if (md > tol) { keep[mi] = 1; stack.push([s, mi], [mi, e]); }
    }
    return pts.filter((_, i) => keep[i]);
  };
  const a = dp(loop.slice(0, far + 1)), b = dp([...loop.slice(far), loop[0]]);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}
