// =====================================================================
//  geometry.js — Calculs sur les formes
// ---------------------------------------------------------------------
//  Principe : on ne touche JAMAIS à la forme d'origine importée.
//  On garde à côté deux réglages :
//   - rot   : l'orientation (rotations par quarts de tour)
//   - scale : l'échelle sur chaque axe [X, Y, Z] (1 = taille d'origine)
//  La forme affichée et exportée est recalculée à partir de l'origine +
//  ces réglages. Avantage : on peut toujours revenir en arrière, et
//  agrandir puis réduire ne dégrade pas la pièce.
//
//  Repère utilisé (le même que les trancheurs) :
//   X = largeur (gauche → droite), Y = profondeur (avant → arrière),
//   Z = hauteur (vers le haut). Le plateau est à Z = 0.
// =====================================================================

export const IDENTITY_ROT = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// Matrice d'un quart de tour (+90°) autour d'un axe
function quarterTurn(axis, dir) {
  const s = dir > 0 ? 1 : -1;
  if (axis === 0) return [1, 0, 0, 0, 0, -s, 0, s, 0]; // autour de X
  if (axis === 1) return [0, 0, s, 0, 1, 0, -s, 0, 0]; // autour de Y
  return [0, -s, 0, s, 0, 0, 0, 0, 1]; // autour de Z
}

function mul3(a, b) {
  const r = new Array(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
}

// Fait tourner la pièce d'un quart de tour.
// Astuce : l'échelle est exprimée sur les axes du plateau. Quand la pièce
// tourne, on échange aussi les valeurs d'échelle pour que la pièce garde
// exactement ses dimensions (elle tourne, elle ne se déforme pas).
export function rotateQuarter(state, axis, dir) {
  const q = quarterTurn(axis, dir);
  const rot = mul3(q, state.rot);
  const scale = [0, 0, 0];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) if (q[i * 3 + j] !== 0) scale[i] = state.scale[j];
  return { ...state, rot, scale };
}

// Boîte englobante = le plus petit carton qui contient la pièce
export function bounds(pos) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = pos[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  if (!pos.length) return { min: [0, 0, 0], max: [0, 0, 0], size: [0, 0, 0] };
  return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

// Applique une rotation à toute la forme
export function applyRot(pos, r) {
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    out[i] = r[0] * x + r[1] * y + r[2] * z;
    out[i + 1] = r[3] * x + r[4] * y + r[5] * z;
    out[i + 2] = r[6] * x + r[7] * y + r[8] * z;
  }
  return out;
}

// Applique l'échelle puis pose la pièce au centre du plateau, à plat (Z=0)
export function scaleAndPlace(rotated, scale) {
  const b = bounds(rotated);
  const cx = (b.min[0] + b.max[0]) / 2;
  const cy = (b.min[1] + b.max[1]) / 2;
  const out = new Float32Array(rotated.length);
  for (let i = 0; i < rotated.length; i += 3) {
    out[i] = (rotated[i] - cx) * scale[0];
    out[i + 1] = (rotated[i + 1] - cy) * scale[1];
    out[i + 2] = (rotated[i + 2] - b.min[2]) * scale[2];
  }
  return out;
}

// Volume de la pièce (en mm³), utile pour estimer la matière.
// Exact si la pièce est « étanche » (sans trou dans sa surface).
export function volume(pos) {
  let v = 0;
  for (let i = 0; i < pos.length; i += 9) {
    const ax = pos[i], ay = pos[i + 1], az = pos[i + 2];
    const bx = pos[i + 3], by = pos[i + 4], bz = pos[i + 5];
    const cx = pos[i + 6], cy = pos[i + 7], cz = pos[i + 8];
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return Math.abs(v / 6);
}

// Normales par face (pour l'éclairage de la vue 3D)
export function faceNormals(pos) {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 9) {
    const ux = pos[i + 3] - pos[i], uy = pos[i + 4] - pos[i + 1], uz = pos[i + 5] - pos[i + 2];
    const vx = pos[i + 6] - pos[i], vy = pos[i + 7] - pos[i + 1], vz = pos[i + 8] - pos[i + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (let k = 0; k < 3; k++) { n[i + k * 3] = nx; n[i + k * 3 + 1] = ny; n[i + k * 3 + 2] = nz; }
  }
  return n;
}
