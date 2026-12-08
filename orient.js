// =====================================================================
//  orient.js — Tourner une forme dans n'importe quelle direction
// ---------------------------------------------------------------------
//  Sert à « Poser à plat » (une face touchée va sur le plateau) et à
//  « Coller sur une face » (une forme se pose sur la face d'une autre).
//
//  Une rotation est rangée dans la forme en 3 angles (degrés X, Y, Z),
//  appliqués dans l'ordre X puis Y puis Z : R = Rz · Ry · Rx (shapes.js).
//  Ici on calcule avec des matrices 3×3 (9 nombres, ligne par ligne),
//  puis on revient aux 3 angles.
// =====================================================================

import { rotMatrix } from './shapes.js';

const D = Math.PI / 180;
export const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Produit de deux matrices 3×3 : a × b
export function mul3(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  return r;
}

export const transpose3 = (m) => [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];

export const apply3 = (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]];

// Rotation d'un angle (degrés) autour d'un axe (formule de Rodrigues)
export function axisAngle(axis, deg) {
  const [x, y, z] = unit(axis), c = Math.cos(deg * D), s = Math.sin(deg * D), t = 1 - c;
  return [
    t * x * x + c, t * x * y - s * z, t * x * z + s * y,
    t * x * y + s * z, t * y * y + c, t * y * z - s * x,
    t * x * z - s * y, t * y * z + s * x, t * z * z + c,
  ];
}

// La plus petite rotation qui amène la direction a sur la direction b
export function rotBetween(a, b) {
  a = unit(a); b = unit(b);
  const c = Math.max(-1, Math.min(1, dot(a, b)));
  if (c > 1 - 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (c < -1 + 1e-12) {
    // Directions opposées : demi-tour autour d'un axe perpendiculaire
    const p = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    return axisAngle(cross(a, p), 180);
  }
  return axisAngle(cross(a, b), Math.acos(c) / D);
}

// Repère d'une face de normale n (vers l'extérieur) : la colonne Z est n,
// la colonne X reste horizontale quand c'est possible (un texte collé sur
// un côté se lit alors de gauche à droite, à l'endroit).
export function frameForNormal(n) {
  const z = unit(n);
  let x = cross([0, 0, 1], z);
  if (Math.hypot(...x) < 1e-6) x = [1, 0, 0]; // face du dessus ou du dessous
  else x = unit(x);
  if (z[2] < -1 + 1e-6) x = [1, 0, 0];
  const y = cross(z, x);
  return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
}

// Matrice → 3 angles (degrés) tels que rotMatrix(angles) = m
export function toEuler(m) {
  const r = (v) => { const a = Math.round(v * 1000) / 1000; return Object.is(a, -0) || Math.abs(a) < 1e-9 ? 0 : a; };
  const norm = (a) => { let v = ((a % 360) + 360) % 360; if (v > 180) v -= 360; return r(v); };
  const sy = Math.max(-1, Math.min(1, -m[6]));
  const ry = Math.asin(sy);
  let rx, rz;
  if (Math.abs(Math.cos(ry)) > 1e-6) {
    rx = Math.atan2(m[7], m[8]);
    rz = Math.atan2(m[3], m[0]);
  } else {
    // Cas particulier (axe Y à ±90°) : on met tout dans Z
    rx = 0;
    rz = Math.atan2(-m[1], m[4]);
  }
  return [norm(rx / D), norm(ry / D), norm(rz / D)];
}

// Nouvelle rotation (angles) après avoir tourné la forme de q
export const turnRot = (q, rot) => toEuler(mul3(q, rotMatrix(rot || [0, 0, 0])));

// Boîte (min / max) des points d'une forme tournée de q autour du point c
export function turnedBox(pos, q, c) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i] - c[0], y = pos[i + 1] - c[1], z = pos[i + 2] - c[2];
    const v = [q[0] * x + q[1] * y + q[2] * z + c[0], q[3] * x + q[4] * y + q[5] * z + c[1], q[6] * x + q[7] * y + q[8] * z + c[2]];
    for (let k = 0; k < 3; k++) { if (v[k] < min[k]) min[k] = v[k]; if (v[k] > max[k]) max[k] = v[k]; }
  }
  return { min, max };
}

// Normale (vers l'extérieur) du triangle n° i d'une liste de triangles
export function triNormal(tris, i) {
  const o = i * 9;
  const u = [tris[o + 3] - tris[o], tris[o + 4] - tris[o + 1], tris[o + 5] - tris[o + 2]];
  const v = [tris[o + 6] - tris[o], tris[o + 7] - tris[o + 1], tris[o + 8] - tris[o + 2]];
  return unit(cross(u, v));
}

// Normale moyenne d'une zone de triangles (pondérée par leur surface) :
// plus juste qu'un seul triangle sur une face un peu irrégulière.
export function regionNormal(tris, list) {
  const s = [0, 0, 0];
  for (const i of list) {
    const o = i * 9;
    const u = [tris[o + 3] - tris[o], tris[o + 4] - tris[o + 1], tris[o + 5] - tris[o + 2]];
    const v = [tris[o + 6] - tris[o], tris[o + 7] - tris[o + 1], tris[o + 8] - tris[o + 2]];
    const n = cross(u, v);
    s[0] += n[0]; s[1] += n[1]; s[2] += n[2];
  }
  return unit(s);
}
