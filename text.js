// =====================================================================
//  text.js — Transformer un texte en volume 3D
// ---------------------------------------------------------------------
//  Méthode :
//   1. On écrit le texte en blanc sur fond noir dans une image invisible,
//      avec une police du téléphone (pas besoin d'internet).
//   2. On suit la frontière entre blanc et noir (« marching squares » :
//      on regarde chaque carré de 4 pixels et on trace le bout de
//      contour qui le traverse). Le gris de l'anticrénelage permet de
//      placer le contour plus finement qu'un pixel.
//   3. On simplifie les contours, on range extérieurs / trous, et on les
//      fait monter en volume (polygon.js).
// =====================================================================

import { nestLoops, simplify, area } from './polygon.js';

// Polices proposées. Le téléphone utilise la première disponible de la
// liste ; sur Android : Coming Soon (ronde), Dancing Script (manuscrite),
// Roboto (classique), Noto Serif (élégante), Droid Sans Mono (machine).
export const FONTS = [
  ['ronde', 'Ronde (enfant)', '"Coming Soon", casual, "Comic Sans MS", "Comic Neue", cursive, sans-serif'],
  ['manuscrite', 'Manuscrite', '"Dancing Script", cursive, "Brush Script MT", serif'],
  ['classique', 'Classique', 'Roboto, "Helvetica Neue", Arial, "DejaVu Sans", sans-serif'],
  ['elegante', 'Élégante', '"Noto Serif", Georgia, "Times New Roman", "DejaVu Serif", serif'],
  ['machine', 'Machine à écrire', '"Droid Sans Mono", "Courier New", "DejaVu Sans Mono", monospace'],
];

// Polices importées par l'utilisateur (fichiers .ttf / .otf / .woff)
export function addCustomFont(key, label, family) {
  if (!FONTS.some((f) => f[0] === key)) FONTS.push([key, label, family]);
}
export function removeCustomFont(key) {
  const i = FONTS.findIndex((f) => f[0] === key);
  if (i >= 0) FONTS.splice(i, 1);
}

const cache = new Map();

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Renvoie les formes plates du texte, en mm, centrées sur (0,0).
// size = hauteur d'une majuscule (en mm)
export function textShapes(text, fontKey = 'classique', size = 10, bold = false, grow = 0, italic = false) {
  grow = grow > 0 ? grow : 0; // élargissement des lettres, en mm, de chaque côté (creux avec jeu)
  const key = JSON.stringify([text, fontKey, size, bold, grow, !!italic]);
  if (cache.has(key)) return cache.get(key);
  const family = (FONTS.find((f) => f[0] === fontKey) || FONTS[2])[2];
  const weight = `${italic ? 'italic ' : ''}${bold ? 'bold' : 'normal'}`; // vraie italique si la police en a une, sinon le navigateur penche les lettres
  const lines = String(text || '').split('\n').filter((l) => l.trim().length);
  if (!lines.length) return { shapes: [], width: 0, height: 0 };

  // Taille de police en pixels : on vise ~14 pixels par mm, sans dépasser
  // une image de 3 millions de pixels (sinon trop lent sur téléphone)
  const probe = makeCanvas(8, 8).getContext('2d');
  probe.font = `${weight} 100px ${family}`;
  const capRatio = (probe.measureText('H').actualBoundingBoxAscent || 72) / 100;
  let k = 14; // pixels par mm
  const lineH = size / capRatio * 1.25; // interligne en mm
  const estW = Math.max(...lines.map((l) => probe.measureText(l).width)) / 100 * (size / capRatio);
  const estH = lineH * lines.length + size;
  k = Math.max(3, Math.min(k, Math.sqrt(3e6 / Math.max(1, estW * estH))));
  const fontPx = (size / capRatio) * k;

  const ctx0 = makeCanvas(8, 8).getContext('2d');
  ctx0.font = `${weight} ${fontPx}px ${family}`;
  const metrics = lines.map((l) => ctx0.measureText(l));
  const pad = Math.ceil(fontPx * 0.3) + 4 + Math.ceil(grow * k);
  const W = Math.ceil(Math.max(...metrics.map((m) => m.actualBoundingBoxLeft + m.actualBoundingBoxRight))) + pad * 2;
  const lineHpx = lineH * k;
  const H = Math.ceil(lineHpx * (lines.length - 1) + fontPx * 1.4) + pad * 2;

  const cv = makeCanvas(W, H);
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff';
  ctx.font = `${weight} ${fontPx}px ${family}`;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  lines.forEach((l, i) => ctx.fillText(l, W / 2, pad + fontPx * 1.05 + i * lineHpx));
  if (grow > 0) { // contour blanc tout autour : les lettres grossissent partout du même écart
    ctx.strokeStyle = '#fff'; ctx.lineJoin = 'round'; ctx.lineWidth = 2 * grow * k;
    lines.forEach((l, i) => ctx.strokeText(l, W / 2, pad + fontPx * 1.05 + i * lineHpx));
  }
  const img = ctx.getImageData(0, 0, W, H).data;
  const val = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? 0 : img[(y * W + x) * 4]);

  // --- Marching squares ---
  const ISO = 127.5;
  const nb = new Map(); // point de contour → ses deux voisins
  const pos = new Map();
  const link = (a, b) => {
    (nb.get(a) || nb.set(a, []).get(a)).push(b);
    (nb.get(b) || nb.set(b, []).get(b)).push(a);
  };
  // Numéro unique d'une arête de pixel : dir 0 = horizontale (x,y)-(x+1,y),
  // dir 1 = verticale (x,y)-(x,y+1)
  const EID = (x, y, dir) => ((y + 2) * (W + 4) + (x + 2)) * 2 + dir;
  const edgePoint = (id, x0, y0, x1, y1) => {
    if (!pos.has(id)) {
      const v0 = val(x0, y0), v1 = val(x1, y1);
      const t = v1 === v0 ? 0.5 : (ISO - v0) / (v1 - v0);
      pos.set(id, [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    }
    return id;
  };
  for (let y = -1; y < H; y++)
    for (let x = -1; x < W; x++) {
      const a = val(x, y), b = val(x + 1, y), c = val(x + 1, y + 1), d = val(x, y + 1);
      const code = (a > ISO ? 8 : 0) | (b > ISO ? 4 : 0) | (c > ISO ? 2 : 0) | (d > ISO ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const T = () => edgePoint(EID(x, y, 0), x, y, x + 1, y);
      const B = () => edgePoint(EID(x, y + 1, 0), x, y + 1, x + 1, y + 1);
      const L = () => edgePoint(EID(x, y, 1), x, y, x, y + 1);
      const R = () => edgePoint(EID(x + 1, y, 1), x + 1, y, x + 1, y + 1);
      const center = (a + b + c + d) / 4 > ISO;
      switch (code) {
        case 1: case 14: link(L(), B()); break;
        case 2: case 13: link(B(), R()); break;
        case 3: case 12: link(L(), R()); break;
        case 4: case 11: link(T(), R()); break;
        case 6: case 9: link(T(), B()); break;
        case 7: case 8: link(T(), L()); break;
        case 5: if (center) { link(T(), L()); link(B(), R()); } else { link(T(), R()); link(L(), B()); } break;
        case 10: if (center) { link(T(), R()); link(L(), B()); } else { link(T(), L()); link(B(), R()); } break;
      }
    }

  // Enchaîner les bouts de contour en boucles fermées
  const loops = [];
  const used = new Set();
  for (const start of nb.keys()) {
    if (used.has(start)) continue;
    const loop = [];
    let prev = null, cur = start;
    while (cur !== undefined && !used.has(cur)) {
      used.add(cur);
      const p = pos.get(cur);
      loop.push([(p[0] - W / 2) / k, -(p[1] - H / 2) / k]); // pixels → mm, axe Y vers le haut
      const n = nb.get(cur);
      const next = n[0] !== prev ? n[0] : n[1];
      prev = cur;
      cur = next;
    }
    if (loop.length >= 3) {
      let s = simplify(loop, 0.3 / k);
      // points à moins de 0,02 mm l'un de l'autre : on n'en garde qu'un (sinon des
      // côtés microscopiques laissent des fentes dans le maillage, vues par les slicers)
      s = s.filter((p, i) => { const q = s[(i + s.length - 1) % s.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.02; });
      if (s.length >= 3 && Math.abs(area(s)) > 0.02) loops.push(s); // on oublie les poussières
    }
  }

  // Recentrer précisément sur la boîte du texte
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const l of loops) for (const [x, y] of l) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  for (const l of loops) for (const p of l) { p[0] -= cx; p[1] -= cy; }

  const result = { shapes: nestLoops(loops), width: maxX - minX, height: maxY - minY };
  if (cache.size > 40) cache.clear();
  cache.set(key, result);
  return result;
}
