// =====================================================================
//  repair.js — Réparation des « jonctions en T » d'un maillage
// ---------------------------------------------------------------------
//  Quand la CSG découpe les faces, une face peut avoir un sommet posé au
//  milieu d'un de ses côtés alors que la face voisine garde ce côté d'une
//  seule pièce. Le maillage est juste, mais les sommets ne se rejoignent
//  pas : les slicers voient des arêtes ouvertes (« non-manifold »).
//  Ici : chaque triangle dont un côté porte un sommet d'un voisin est
//  recoupé en passant par ce sommet. La forme et le volume ne changent pas.
// =====================================================================

const TOL = 2e-4;      // un sommet « posé » sur un côté : à moins de 0,0002 mm
const CELL = 2;        // taille des cases de la grille de recherche (mm)

function recut(input, TOL) {
  const tris = input;
  const nt = tris.length / 9;
  if (!nt) return tris;
  // Sommets uniques (à TOL près) rangés dans une grille
  const q = 1 / 1e-4;
  const seen = new Set();
  const grid = new Map();
  const gk = (x, y, z) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`;
  for (let i = 0; i < tris.length; i += 3) {
    const k = `${Math.round(tris[i] * q)},${Math.round(tris[i + 1] * q)},${Math.round(tris[i + 2] * q)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const c = gk(tris[i], tris[i + 1], tris[i + 2]);
    let l = grid.get(c); if (!l) grid.set(c, l = []);
    l.push([tris[i], tris[i + 1], tris[i + 2]]);
  }
  // Sommets posés sur le côté a→b (triés de a vers b), hors extrémités
  function onEdge(a, b) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const L2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    if (L2 < 4e-8) return null;
    const L = Math.sqrt(L2);
    const steps = Math.max(1, Math.ceil(L / (CELL / 2)));
    const cells = new Set();
    for (let s = 0; s <= steps; s++) {
      const x = a[0] + d[0] * s / steps, y = a[1] + d[1] * s / steps, z = a[2] + d[2] * s / steps;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++)
        cells.add(gk(x + dx * CELL * 0.51, y + dy * CELL * 0.51, z + dz * CELL * 0.51));
    }
    let out = null;
    for (const c of cells) {
      const l = grid.get(c);
      if (!l) continue;
      for (const p of l) {
        const w0 = p[0] - a[0], w1 = p[1] - a[1], w2 = p[2] - a[2];
        const u = (w0 * d[0] + w1 * d[1] + w2 * d[2]) / L2;
        if (u * L <= 1e-4 || (1 - u) * L <= 1e-4) continue; // trop près d'une extrémité
        if (Math.hypot(w0 - u * d[0], w1 - u * d[1], w2 - u * d[2]) > TOL) continue;
        (out || (out = [])).push([u, p]);
      }
    }
    if (!out) return null;
    out.sort((x, y) => x[0] - y[0]);
    return out.map((o) => o[1]);
  }

  const res = [];
  const wk = (p) => `${Math.round(p[0] * q)},${Math.round(p[1] * q)},${Math.round(p[2] * q)}`;
  const push = (a, b, c) => {
    // un triangle dont deux sommets se confondent (à 0,0001 mm) n'a plus de surface : on l'abandonne
    const ka = wk(a), kb = wk(b), kc = wk(c);
    if (ka === kb || kb === kc || ka === kc) return;
    res.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };
  // Triangle a,b,c ; ea sur a→b, eb sur b→c, ec sur c→a (listes de sommets, dans le sens du côté)
  function emit(a, b, c, ea, eb, ec) {
    if (ea) {
      const i = ea.length >> 1, m = ea[i];
      const left = ea.slice(0, i), right = ea.slice(i + 1);
      emit(a, m, c, left.length ? left : null, null, ec);
      emit(m, b, c, right.length ? right : null, eb, null);
    } else if (eb) emit(b, c, a, eb, ec, null);
    else if (ec) emit(c, a, b, ec, null, eb);
    else push(a, b, c);
  }
  let changed = false;
  for (let t = 0; t < tris.length; t += 9) {
    const a = [tris[t], tris[t + 1], tris[t + 2]], b = [tris[t + 3], tris[t + 4], tris[t + 5]], c = [tris[t + 6], tris[t + 7], tris[t + 8]];
    // triangle plat (les trois sommets presque alignés, épaisseur < 0,0001 mm) : on l'abandonne ;
    // ses voisins sont ensuite recoupés au sommet du milieu, ce qui referme la surface
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]));
    if (longest > 0 && area2 / longest < 1e-4) { changed = true; continue; }
    const ea = onEdge(a, b), eb = onEdge(b, c), ec = onEdge(c, a);
    if (!ea && !eb && !ec) { res.push(...tris.subarray(t, t + 9)); continue; }
    changed = true;
    emit(a, b, c, ea, eb, ec);
  }
  return changed ? Float32Array.from(res) : tris;
}

// Arêtes ouvertes (utilisées une seule fois), sommets repérés à 0,0001 mm près
function openVertices(tris) {
  const q = 1e4;
  const key = (i) => `${Math.round(tris[i] * q)},${Math.round(tris[i + 1] * q)},${Math.round(tris[i + 2] * q)}`;
  const E = new Map();
  for (let t = 0; t < tris.length; t += 9) {
    for (let k = 0; k < 3; k++) {
      const i = t + 3 * k, j = t + 3 * ((k + 1) % 3);
      const a = key(i), b = key(j);
      if (a === b) continue;
      const kk = a < b ? `${a}|${b}` : `${b}|${a}`;
      const e = E.get(kk);
      if (e) e.n++; else E.set(kk, { n: 1, i, j });
    }
  }
  const V = new Map(); // clé → coordonnées
  for (const e of E.values()) if (e.n !== 2) {
    V.set(key(e.i), [tris[e.i], tris[e.i + 1], tris[e.i + 2]]);
    V.set(key(e.j), [tris[e.j], tris[e.j + 1], tris[e.j + 2]]);
  }
  return V;
}

// Deux sommets de bord à moins de 0,002 mm l'un de l'autre (une miette de la CSG, là où
// deux arêtes se croisent presque) sont soudés en un seul : cela referme la fente.
const WELD = 2e-3;
function weldOpen(tris, V) {
  const rep = new Map();
  const list = [...V.entries()];
  for (let i = 0; i < list.length; i++) {
    if (rep.has(list[i][0])) continue;
    rep.set(list[i][0], list[i][1]);
    for (let j = i + 1; j < list.length; j++) {
      if (rep.has(list[j][0])) continue;
      const p = list[i][1], r = list[j][1];
      if (Math.hypot(p[0] - r[0], p[1] - r[1], p[2] - r[2]) <= WELD) rep.set(list[j][0], list[i][1]);
    }
  }
  const q = 1e4;
  const out = new Float32Array(tris.length);
  for (let i = 0; i < tris.length; i += 3) {
    const r = rep.get(`${Math.round(tris[i] * q)},${Math.round(tris[i + 1] * q)},${Math.round(tris[i + 2] * q)}`);
    out[i] = r ? r[0] : tris[i]; out[i + 1] = r ? r[1] : tris[i + 1]; out[i + 2] = r ? r[2] : tris[i + 2];
  }
  return dedupe(out);
}

// Triangles sans surface (deux sommets confondus) et triangles en double : un seul si même sens,
// aucun si sens contraires (face repliée sur elle-même, cachée dans la pièce)
function isFlat(a, t) {
  const ux = a[t + 3] - a[t], uy = a[t + 4] - a[t + 1], uz = a[t + 5] - a[t + 2], vx = a[t + 6] - a[t], vy = a[t + 7] - a[t + 1], vz = a[t + 8] - a[t + 2];
  const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  const longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(a[t + 6] - a[t + 3], a[t + 7] - a[t + 4], a[t + 8] - a[t + 5]));
  return longest > 0 && area2 / longest < 1e-4;
}

function dedupe(out) {
  // (deux triangles identiques : un seul si même sens ; aucun si sens contraires, c'est une face cachée)
  const tri = new Map(); // triplet de sommets trié → { idx, sens }
  const drop = new Set();
  const vk = (i) => `${out[i]},${out[i + 1]},${out[i + 2]}`;
  for (let t = 0; t < out.length; t += 9) {
    const a = vk(t), b = vk(t + 3), c = vk(t + 6);
    if (a === b || b === c || a === c) { drop.add(t); continue; }
    const v = [a, b, c];
    const m = v.indexOf([...v].sort()[0]);
    const cyc = [v[m], v[(m + 1) % 3], v[(m + 2) % 3]].join('|');
    const rev = [v[m], v[(m + 2) % 3], v[(m + 1) % 3]].join('|');
    const k1 = tri.get(cyc), k2 = tri.get(rev);
    if (k1 !== undefined) drop.add(t);
    else if (k2 !== undefined) { drop.add(t); drop.add(k2); tri.delete(rev); }
    else tri.set(cyc, t);
  }
  const kept = [];
  for (let t = 0; t < out.length; t += 9) {
    if (drop.has(t)) continue;
    for (let k = 0; k < 9; k++) kept.push(out[t + k]);
  }
  return Float32Array.from(kept);
}

// Dernier recours : une fente minuscule restée ouverte (bord fermé de moins de 1 mm,
// une miette de calcul là où deux surfaces courbes se frôlent) est bouchée par
// quelques triangles. Une vraie ouverture, plus grande, n'est jamais touchée.
const PATCH = 1;
function patchSmallHoles(tris) {
  const q = 1e4;
  const key = (i) => `${Math.round(tris[i] * q)},${Math.round(tris[i + 1] * q)},${Math.round(tris[i + 2] * q)}`;
  const E = new Map(); // arête orientée a→b → nombre
  const P = new Map(); // clé → coordonnées
  for (let t = 0; t < tris.length; t += 9) {
    for (let k = 0; k < 3; k++) {
      const i = t + 3 * k, j = t + 3 * ((k + 1) % 3);
      const a = key(i), b = key(j);
      if (a === b) continue;
      P.set(a, [tris[i], tris[i + 1], tris[i + 2]]);
      E.set(`${a}|${b}`, (E.get(`${a}|${b}`) || 0) + 1);
    }
  }
  // Bords : arête a→b sans son retour b→a. Le bouchon parcourt b→a.
  const next = new Map(), odd = new Set();
  for (const [e, n] of E) {
    const [a, b] = e.split('|');
    const back = E.get(`${b}|${a}`) || 0;
    if (n > back) { if (next.has(b)) odd.add(b); next.set(b, a); }
  }
  const add = [];
  const done = new Set(odd); // un point où plusieurs bords se croisent : on n'y touche pas
  for (const start of next.keys()) {
    if (done.has(start)) continue;
    const loop = [start];
    done.add(start);
    let cur = next.get(start), ok = false;
    while (cur !== undefined && loop.length < 40) {
      if (cur === start) { ok = true; break; }
      if (done.has(cur)) break;
      loop.push(cur); done.add(cur);
      cur = next.get(cur);
    }
    if (!ok || loop.length < 3) continue;
    const pts = loop.map((k) => P.get(k));
    let size = 0;
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) size = Math.max(size, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1], pts[i][2] - pts[j][2]));
    if (size > PATCH) continue;
    for (let i = 1; i < pts.length - 1; i++) add.push(...pts[0], ...pts[i], ...pts[i + 1]);
  }
  if (!add.length) return tris;
  const out = new Float32Array(tris.length + add.length);
  out.set(tris); out.set(add, tris.length);
  return out;
}

// recoupe + nettoyage, répétés tant que le nettoyage change quelque chose
function settle(tris, tol) {
  for (let k = 0; k < 4; k++) {
    const n = tris.length;
    tris = dedupe(recut(tris, tol));
    if (tris.length === n) break;
  }
  return tris;
}

// Répare un maillage et dit ce qui reste : { tris, open } (open = nombre de sommets encore
// au bord d'une arête ouverte ou en trop ; 0 = étanche). S'arrête dès qu'une passe ne
// progresse plus, ou quand le temps (deadline, en ms) est écoulé : un gros maillage ne
// peut donc pas bloquer l'export. onProgress(texte) permet d'afficher l'avancement.
export function healReport(input, { deadline = 45000, onProgress } = {}) {
  const t0 = Date.now();
  let tris = settle(input, TOL);
  let V = openVertices(tris);
  let best = { tris, open: V.size }, stuck = 0;
  const maxPass = input.length > 9 * 50000 ? 3 : 8; // gros maillage : peu de passes, l'export doit rester raisonnable
  for (let pass = 0; pass < maxPass && V.size > 0 && Date.now() - t0 < deadline; pass++) {
    if (onProgress) onProgress(`Réparation du maillage… (${V.size} points à fermer)`);
    tris = settle(weldOpen(tris, V), 1.5 * WELD);
    V = openVertices(tris);
    if (V.size < best.open) { best = { tris, open: V.size }; stuck = 0; } else if (++stuck >= (tris.length > 180000 ? 2 : 8)) break; // sans progrès : on s'arrête vite sur un gros maillage : on s'arrête
  }
  if (best.open > 0) {
    // Fentes minuscules restantes : on les bouche (sans jamais faire pire)
    const p = settle(patchSmallHoles(best.tris), TOL);
    const n = openVertices(p).size;
    if (n < best.open) best = { tris: p, open: n };
  }
  tris = best.tris; V = { size: best.open };
  return { tris, open: V.size };
}

export function healTJunctions(input) {
  return healReport(input).tris;
}
