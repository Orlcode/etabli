// =====================================================================
//  templates.js — Les modèles personnalisables
// ---------------------------------------------------------------------
//  Un modèle = une liste de réglages (le tableau de l'onglet « Modèle »)
//  + une fonction « build » qui fabrique les formes à partir de ces
//  réglages. Chaque fois qu'un réglage change, les formes sont refaites.
//
//  Les formes fabriquées portent « tpl: true » : elles sont pilotées par
//  le modèle. « Détacher le modèle » les rend modifiables une par une.
// =====================================================================

import { textShapes } from './text.js';

// Couleurs d'aperçu (dans le trancheur, on choisit le vrai filament)
export const PALETTE = [
  // (les 6 premières gardent leur place : les anciens projets s'en servent)
  ['Orange', '#F28C33'], ['Blanc', '#F2F2F2'], ['Violet', '#8E5BD6'],
  ['Rose', '#F27DB8'], ['Bleu', '#4F8FE6'], ['Noir', '#3A3A3A'],
  ['Rouge', '#D93A3A'], ['Jaune', '#F2D43A'], ['Vert', '#3FA34D'],
  ['Vert clair', '#9BD45A'], ['Turquoise', '#2EC4B6'], ['Bleu marine', '#23366B'],
  ['Marron', '#7A4A2A'], ['Beige', '#E3CFA8'], ['Gris', '#9A9EA6'],
  ['Argent', '#C9CED6'], ['Doré', '#C9A227'], ['Transparent', '#D8ECF2'],
];

// Une couleur peut être un numéro de la palette, ou un code libre « #RRGGBB »
export const partHex = (p) => (typeof p === 'string' && /^#[0-9a-f]{6}$/i.test(p) ? p.toUpperCase() : (PALETTE[p] || PALETTE[0])[1]);
export const partName = (p) => (typeof p === 'string' ? `Couleur ${partHex(p)}` : (PALETTE[p] || PALETTE[0])[0]);

const r2 = (v) => Math.round(v * 100) / 100;
const fmtD = (v) => String(r2(v)).replace('.', ',');

export const TEMPLATES = {
  // ------------------------------------------------------------------
  plaque: {
    label: 'Plaque prénom',
    icon: '🏷',
    desc: 'Texte en relief sur une plaque, cadre lisse ou festonné, en 1 ou 3 couleurs.',
    params: [
      { k: 'txt', label: 'Texte', kind: 'text', def: 'Prénom' },
      { k: 'font', label: 'Police', kind: 'font', def: 'ronde' },
      { k: 'bold', label: 'Lettres épaisses (gras)', kind: 'bool', def: true },
      { k: 'shape', label: 'Forme', kind: 'select', def: 'feston', options: [['feston', 'Festonnée (vagues)'], ['rect', 'Rectangle arrondi'], ['oval', 'Ovale']] },
      { k: 'L', label: 'Longueur', def: 120, step: 5, help: 'Taille de la plaque de gauche à droite (sans les vagues).' },
      { k: 'W', label: 'Hauteur', def: 40, step: 5, help: 'Taille de la plaque de haut en bas (sans les vagues).' },
      { k: 'base', label: 'Épaisseur du fond', def: 1.75, step: 0.25, help: 'Le panneau sous les lettres.' },
      { k: 'relief', label: 'Relief des lettres', def: 0.75, step: 0.25, help: 'De combien les lettres dépassent du fond. Le cadre monte à la même hauteur.' },
      { k: 'fw', label: 'Largeur du cadre (0 = sans)', def: 2, step: 0.5 },
      { k: 'wave', label: 'Taille des vagues', def: 6, step: 1, help: 'Longueur d\'une vague (forme festonnée).' },
      { k: 'r', label: 'Arrondi des coins', def: 6, step: 1 },
      { k: 'margin', label: 'Marge autour du texte', def: 4, step: 1, help: 'Espace libre entre les lettres et le cadre. La taille des lettres s\'ajuste toute seule.' },
      { k: 'holes', label: 'Trous de fixation Ø (0 = aucun)', def: 0, step: 0.5 },
      { k: 'c1', label: 'Couleur du cadre', kind: 'color', def: 2 },
      { k: 'c2', label: 'Couleur du fond', kind: 'color', def: 1 },
      { k: 'c3', label: 'Couleur des lettres', kind: 'color', def: 3 },
    ],
    build(v) {
      const out = [];
      const top = v.base + v.relief;
      const shape = v.shape === 'oval' ? 'oval' : 'rect';
      const wave = v.shape === 'feston' ? v.wave : 0;
      const fw = v.fw > 0 ? v.fw : 0;
      if (fw > 0) {
        out.push({ key: 'cadre', type: 'plate', name: 'Cadre', mode: 'add', part: v.c1, p: { L: v.L, l: v.W, H: top, r: v.r, fw, wave }, f: { shape }, pos: [0, 0, top / 2] });
        out.push({ key: 'fond', type: 'plate', name: 'Fond', mode: 'add', part: v.c2, p: { L: r2(v.L - 2 * fw), l: r2(v.W - 2 * fw), H: v.base, r: Math.max(0.3, v.r - fw), fw: 0, wave: 0 }, f: { shape }, pos: [0, 0, v.base / 2] });
      } else {
        out.push({ key: 'fond', type: 'plate', name: 'Fond', mode: 'add', part: v.c2, p: { L: v.L, l: v.W, H: v.base, r: v.r, fw: 0, wave }, f: { shape }, pos: [0, 0, v.base / 2] });
      }
      // Place libre pour le texte
      let availW = v.L - 2 * fw - 2 * v.margin;
      const availH = v.W - 2 * fw - 2 * v.margin;
      if (v.holes > 0) {
        const hx = v.L / 2 - fw - v.holes / 2 - 3;
        for (const s of [-1, 1]) out.push({ key: `trou${s}`, type: 'cyl', name: s < 0 ? 'Trou gauche' : 'Trou droit', mode: 'sub', part: 0, p: { D: v.holes, H: top + 1, Di: 0 }, pos: [r2(s * hx), 0, top / 2] });
        availW -= 2 * (v.holes + 4);
      }
      if (v.txt && v.txt.trim() && availW > 2 && availH > 2) {
        // Taille des lettres : la plus grande qui tient dans la place libre
        const t = textShapes(v.txt, v.font, 10, v.bold);
        const S = t.width > 0 ? r2(10 * Math.min(availW / t.width, availH / t.height)) : 10;
        out.push({ key: 'lettres', type: 'text', name: 'Lettres', mode: 'add', part: v.c3, p: { S, H: v.relief }, f: { txt: v.txt, font: v.font, bold: v.bold }, pos: [0, 0, v.base + v.relief / 2] });
      }
      return out;
    },
  },

  // ------------------------------------------------------------------
  support: {
    label: 'Support à outils',
    icon: '🔧',
    desc: 'Bloc percé d\'une rangée de trous (forets, embouts, tournevis…), diamètres gravés.',
    params: [
      { k: 'n', label: 'Nombre de trous', def: 8, step: 1, unit: '' },
      { k: 'd0', label: 'Ø du premier trou', def: 3, step: 0.5 },
      { k: 'inc', label: 'Ø en plus à chaque trou', def: 1, step: 0.5, help: '0 = tous les trous pareils. 1 = 3, 4, 5, 6… mm.' },
      { k: 'gap', label: 'Paroi entre deux trous', def: 4, step: 0.5 },
      { k: 'depth', label: 'Profondeur des trous', def: 25, step: 5 },
      { k: 'H', label: 'Hauteur du bloc', def: 30, step: 5 },
      { k: 'margin', label: 'Bord autour des trous', def: 5, step: 1 },
      { k: 'engrave', label: 'Graver les diamètres', kind: 'bool', def: true },
      { k: 'ts', label: 'Taille des chiffres', def: 4, step: 0.5 },
      { k: 'c', label: 'Couleur', kind: 'color', def: 0 },
    ],
    build(v) {
      const n = Math.max(1, Math.min(40, Math.round(v.n)));
      const ds = Array.from({ length: n }, (_, i) => r2(v.d0 + i * v.inc)).filter((d) => d > 0);
      const maxD = Math.max(...ds);
      const xs = [];
      let x = v.margin + ds[0] / 2;
      ds.forEach((d, i) => { if (i) x += ds[i - 1] / 2 + v.gap + d / 2; xs.push(x); });
      const L = r2(xs[xs.length - 1] + ds[ds.length - 1] / 2 + v.margin);
      const label = v.engrave ? v.ts + 3 : 0;
      const W = r2(maxD + 2 * v.margin + label);
      const depth = Math.min(v.depth, v.H - 1);
      const yHole = r2(W / 2 - v.margin - maxD / 2);
      const out = [{ key: 'bloc', type: 'box', name: 'Bloc', mode: 'add', part: v.c, p: { L, l: W, H: v.H, r: 2 }, pos: [0, 0, v.H / 2] }];
      ds.forEach((d, i) => {
        const cx = r2(xs[i] - L / 2);
        out.push({ key: `trou${i}`, type: 'cyl', name: `Trou Ø${fmtD(d)}`, mode: 'sub', part: 0, p: { D: d, H: depth, Di: 0 }, pos: [cx, yHole, r2(v.H - depth / 2)] });
        if (v.engrave) {
          out.push({ key: `txt${i}`, type: 'text', name: `Gravure ${fmtD(d)}`, mode: 'sub', part: 0, useJeu: false, p: { S: v.ts, H: 0.8 }, f: { txt: fmtD(d), font: 'classique', bold: true }, pos: [cx, r2(yHole - maxD / 2 - 1.5 - v.ts / 2), r2(v.H - 0.4)] });
        }
      });
      return out;
    },
  },
};

// ----------------------------------------------------------------------
TEMPLATES.boite = {
  label: 'Boîte avec couvercle',
  icon: '📦',
  desc: 'Boîte et couvercle à rebord qui s\'emboîte. Les deux sont imprimés côte à côte, couvercle à l\'envers.',
  params: [
    { k: 'L', label: 'Longueur extérieure', def: 80, step: 5 },
    { k: 'W', label: 'Largeur extérieure', def: 60, step: 5 },
    { k: 'H', label: 'Hauteur de la boîte', def: 40, step: 5, help: 'Sans le couvercle.' },
    { k: 'wall', label: 'Épaisseur des parois', def: 2, step: 0.4, help: 'Idéalement un multiple de la largeur de ligne (0,4 ou 0,45 mm).' },
    { k: 'floor', label: 'Épaisseur du fond', def: 2, step: 0.2 },
    { k: 'r', label: 'Arrondi des angles', def: 4, step: 1 },
    { k: 'lidT', label: 'Épaisseur du couvercle', def: 2, step: 0.2 },
    { k: 'lip', label: 'Hauteur du rebord', def: 6, step: 1, help: 'Partie du couvercle qui rentre dans la boîte.' },
    { k: 'fit', label: 'Jeu du couvercle', def: 0.3, step: 0.05, help: 'Espace entre le rebord et la paroi. Plus grand = couvercle plus libre ; plus petit = plus serré.' },
    { k: 'c1', label: 'Couleur de la boîte', kind: 'color', def: 0 },
    { k: 'c2', label: 'Couleur du couvercle', kind: 'color', def: 4 },
  ],
  build(v) {
    const gap = 10;
    const bx = -(v.L / 2 + gap / 2), lx = v.L / 2 + gap / 2;
    const inL = v.L - 2 * v.wall, inW = v.W - 2 * v.wall;
    const lipL = r2(inL - 2 * v.fit), lipW = r2(inW - 2 * v.fit);
    const hin = v.H - v.floor + 1;
    const lipHole = v.lip + 1;
    return [
      { key: 'boite', type: 'box', name: 'Boîte', mode: 'add', part: v.c1, p: { L: v.L, l: v.W, H: v.H, r: v.r, c: 0, cb: 0.4 }, f: { edge: 'chamfer' }, pos: [r2(bx), 0, v.H / 2] },
      { key: 'vide', type: 'box', name: 'Intérieur', mode: 'sub', part: 0, useJeu: false, p: { L: r2(inL), l: r2(inW), H: r2(hin), r: Math.max(0.5, v.r - v.wall) }, pos: [r2(bx), 0, r2(v.floor + hin / 2)] },
      { key: 'dessus', type: 'box', name: 'Couvercle', mode: 'add', part: v.c2, p: { L: v.L, l: v.W, H: v.lidT, r: v.r, c: 0, cb: 0.4 }, f: { edge: 'chamfer' }, pos: [r2(lx), 0, v.lidT / 2] },
      { key: 'rebord', type: 'box', name: 'Rebord', mode: 'add', part: v.c2, p: { L: lipL, l: lipW, H: v.lip, r: Math.max(0.5, v.r - v.wall - v.fit) }, pos: [r2(lx), 0, r2(v.lidT + v.lip / 2)] },
      { key: 'creux', type: 'box', name: 'Creux du rebord', mode: 'sub', part: 0, useJeu: false, p: { L: r2(lipL - 2 * v.wall), l: r2(lipW - 2 * v.wall), H: lipHole, r: Math.max(0.5, v.r - 2 * v.wall - v.fit) }, pos: [r2(lx), 0, r2(v.lidT + 0.02 + lipHole / 2)] },
    ];
  },
};

export function defaults(kind) {
  return Object.fromEntries(TEMPLATES[kind].params.map((p) => [p.k, p.def]));
}

// Fabrique les formes complètes (avec identifiants stables)
export function buildTemplate(kind, values) {
  return TEMPLATES[kind].build(values).map((o) => ({
    id: `tpl-${o.key}`, tpl: true, rot: [0, 0, 0], useJeu: true, ...o,
  }));
}
