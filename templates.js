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
  ['Orange', '#F28C33'], ['Blanc', '#F2F2F2'], ['Violet', '#8E5BD6'],
  ['Rose', '#F27DB8'], ['Bleu', '#4F8FE6'], ['Noir', '#3A3A3A'],
];

const r2 = (v) => Math.round(v * 100) / 100;
const fmtD = (v) => String(r2(v)).replace('.', ',');

export const TEMPLATES = {
  // ------------------------------------------------------------------
  plaque: {
    label: 'Plaque prénom',
    icon: '🏷',
    desc: 'Texte en relief sur une plaque, cadre lisse ou festonné, en 1 ou 3 couleurs.',
    params: [
      { k: 'txt', label: 'Texte', kind: 'text', def: 'Léonie' },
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

export function defaults(kind) {
  return Object.fromEntries(TEMPLATES[kind].params.map((p) => [p.k, p.def]));
}

// Fabrique les formes complètes (avec identifiants stables)
export function buildTemplate(kind, values) {
  return TEMPLATES[kind].build(values).map((o) => ({
    id: `tpl-${o.key}`, tpl: true, rot: [0, 0, 0], useJeu: true, ...o,
  }));
}
