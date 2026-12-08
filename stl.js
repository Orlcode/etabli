// =====================================================================
//  stl.js — Lire et écrire des fichiers STL
// ---------------------------------------------------------------------
//  Un STL n'est qu'une liste de triangles. Chaque triangle = 3 sommets
//  (points), chaque sommet = 3 nombres (x, y, z). Pas d'unité dans le
//  fichier : par convention en impression 3D, on considère des mm.
//
//  Dans toute l'appli, une forme est rangée dans un « Float32Array »
//  (un tableau de nombres à virgule) : x,y,z du sommet 1, x,y,z du
//  sommet 2, x,y,z du sommet 3, puis triangle suivant… soit 9 nombres
//  par triangle.
//
//  Il existe deux variantes de STL :
//   - « binaire » : compact, le plus courant (FreeCAD, Blender…)
//   - « texte » (ASCII) : lisible à l'œil, mais 5 fois plus gros
// =====================================================================

export function parseSTL(buffer) {
  const size = buffer.byteLength;
  const dv = new DataView(buffer);

  // Le STL binaire a une taille exacte : 80 octets d'en-tête + 4 octets
  // (nombre de triangles) + 50 octets par triangle. Si la taille colle,
  // c'est du binaire (même si l'en-tête commence par « solid »).
  if (size >= 84) {
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === size) return parseBinary(dv, n);
  }

  const head = new TextDecoder().decode(new Uint8Array(buffer, 0, Math.min(512, size)));
  if (/^\s*solid/i.test(head)) {
    const pos = parseAscii(new TextDecoder().decode(buffer));
    if (pos.length) return pos;
  }

  // Dernière chance : certains logiciels ajoutent des octets en trop à la fin
  if (size >= 84) {
    const n = dv.getUint32(80, true);
    if (n > 0 && 84 + n * 50 <= size) return parseBinary(dv, n);
  }
  throw new Error("Ce fichier n'est pas un STL lisible.");
}

function parseBinary(dv, n) {
  const pos = new Float32Array(n * 9);
  let o = 84;
  for (let i = 0; i < n; i++) {
    o += 12; // on saute la normale enregistrée : on la recalcule nous-mêmes
    for (let k = 0; k < 9; k++) {
      pos[i * 9 + k] = dv.getFloat32(o, true);
      o += 4;
    }
    o += 2; // 2 octets « attribut », inutilisés
  }
  return pos;
}

function parseAscii(text) {
  const num = '([-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?)';
  const re = new RegExp(`vertex\\s+${num}\\s+${num}\\s+${num}`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(text))) out.push(+m[1], +m[2], +m[3]);
  const usable = out.length - (out.length % 9);
  return new Float32Array(out.slice(0, usable));
}

// --- Écriture : toujours en STL binaire (compact) ----------------------
export function writeSTL(pos, name = 'Etabli') {
  const n = pos.length / 9;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  const header = new TextEncoder().encode(`Etabli 3D - ${name}`.slice(0, 79));
  new Uint8Array(buf).set(header, 0);
  dv.setUint32(80, n, true);

  let o = 84;
  for (let i = 0; i < n; i++) {
    const b = i * 9;
    // Normale = direction vers laquelle « regarde » le triangle
    const ux = pos[b + 3] - pos[b], uy = pos[b + 4] - pos[b + 1], uz = pos[b + 5] - pos[b + 2];
    const vx = pos[b + 6] - pos[b], vy = pos[b + 7] - pos[b + 1], vz = pos[b + 8] - pos[b + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true);
    o += 12;
    for (let k = 0; k < 9; k++) { dv.setFloat32(o, pos[b + k], true); o += 4; }
    o += 2;
  }
  return new Blob([buf], { type: 'model/stl' });
}
