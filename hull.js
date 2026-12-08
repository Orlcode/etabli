// =====================================================================
//  hull.js — L'enveloppe convexe d'un nuage de points
// ---------------------------------------------------------------------
//  Imagine un film plastique tendu autour de la pièce : il passe par-dessus
//  les creux et les encoches. C'est « l'enveloppe convexe ». On s'en sert
//  pour REMPLIR une zone : un pavé posé sur une encoche est rogné à cette
//  enveloppe, donc le remplissage affleure la surface autour au lieu de
//  dépasser.
//
//  Méthode « incrémentale » : on part d'un tétraèdre (4 points), puis on
//  ajoute les points un par un. Si un point est dehors, on retire les faces
//  qu'il « voit » et on le relie au bord du trou ainsi créé (l'horizon).
// =====================================================================

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// pts : liste de [x,y,z]. Renvoie des triangles [[a,b,c]…] tournés vers l'extérieur, ou null.
export function convexHull(input, maxPoints = 12000) {
  // Points uniques (au 1/10 000e de mm)
  const seen = new Set();
  let pts = [];
  for (const p of input) {
    const k = `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)},${Math.round(p[2] * 1e4)}`;
    if (!seen.has(k)) { seen.add(k); pts.push(p); }
  }
  // Trop de points : on en garde un échantillon régulier (le calcul reste rapide)
  if (pts.length > maxPoints) {
    const step = pts.length / maxPoints;
    pts = Array.from({ length: maxPoints }, (_, i) => pts[Math.floor(i * step)]);
  }
  if (pts.length < 4) return null;

  // Taille de la scène pour régler la tolérance
  let span = 0;
  for (const p of pts) span = Math.max(span, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]));
  const EPS = Math.max(1e-9, span * 1e-9);

  // 1) Tétraèdre de départ : 4 points bien écartés
  let i0 = 0;
  for (let i = 1; i < pts.length; i++) if (pts[i][0] < pts[i0][0]) i0 = i;
  let i1 = 0, best = -1;
  for (let i = 0; i < pts.length; i++) { const d = dot(sub(pts[i], pts[i0]), sub(pts[i], pts[i0])); if (d > best) { best = d; i1 = i; } }
  const e = sub(pts[i1], pts[i0]);
  let i2 = 0; best = -1;
  for (let i = 0; i < pts.length; i++) { const c = cross(e, sub(pts[i], pts[i0])); const d = dot(c, c); if (d > best) { best = d; i2 = i; } }
  const n0 = cross(e, sub(pts[i2], pts[i0]));
  let i3 = 0; best = -1;
  for (let i = 0; i < pts.length; i++) { const d = Math.abs(dot(n0, sub(pts[i], pts[i0]))); if (d > best) { best = d; i3 = i; } }
  if (best < EPS * 10) return null; // points tous à plat : pas de volume

  const inside = [0, 1, 2].map((k) => (pts[i0][k] + pts[i1][k] + pts[i2][k] + pts[i3][k]) / 4);
  const faces = new Set();
  const makeFace = (a, b, c) => {
    let n = cross(sub(pts[b], pts[a]), sub(pts[c], pts[a]));
    if (dot(n, sub(inside, pts[a])) > 0) { [b, c] = [c, b]; n = n.map((x) => -x); } // vers l'extérieur
    const l = Math.hypot(...n) || 1;
    const f = { a, b, c, n: n.map((x) => x / l) };
    f.d = dot(f.n, pts[a]);
    faces.add(f);
    return f;
  };
  makeFace(i0, i1, i2); makeFace(i0, i1, i3); makeFace(i0, i2, i3); makeFace(i1, i2, i3);

  // 2) On ajoute les autres points un par un
  for (let i = 0; i < pts.length; i++) {
    if (i === i0 || i === i1 || i === i2 || i === i3) continue;
    const p = pts[i];
    const visible = [];
    for (const f of faces) if (dot(f.n, p) - f.d > EPS) visible.push(f);
    if (!visible.length) continue; // le point est dedans
    // L'horizon : arêtes des faces visibles qui ne sont pas partagées entre deux faces visibles
    const edges = new Map();
    for (const f of visible) for (const [u, v] of [[f.a, f.b], [f.b, f.c], [f.c, f.a]]) edges.set(`${u},${v}`, [u, v]);
    for (const f of visible) faces.delete(f);
    for (const [key, [u, v]] of edges) {
      if (edges.has(`${v},${u}`)) continue;
      const nf = { a: u, b: v, c: i };
      const n = cross(sub(pts[v], pts[u]), sub(p, pts[u]));
      const l = Math.hypot(...n);
      if (l < 1e-15) continue;
      nf.n = n.map((x) => x / l);
      nf.d = dot(nf.n, pts[u]);
      faces.add(nf);
      void key;
    }
  }
  return [...faces].map((f) => [pts[f.a], pts[f.b], pts[f.c]]);
}
