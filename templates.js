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

// Le fond entre de 0,02 mm sous le cadre : deux formes qui ne font que se toucher
// laisseraient des faces cachées dans la pièce (arêtes non-manifold dans les slicers)
const OVERLAP = 0.02; // (0,2 mm pour l'ovale : deux ellipses presque confondues se croiseraient entre leurs facettes)

// Plaque « en creux » : plaque lisse + prénom creusé (avec jeu) + lettres à coller générées à côté
function buildIncruste(v) {
  const out = [];
  const base = Math.max(0.4, v.base);
  const depth = Math.min(Math.max(0.2, v.depth ?? 0.75), base - 0.2);
  const tl = Math.max(0.2, v.tl ?? 0.55);
  const jeu = Math.max(0, v.jeu ?? 0.2);
  const space = v.space ?? 10;
  const shape = v.shape === 'oval' ? 'oval' : 'rect';
  const wave = v.shape === 'feston' ? v.wave : 0;
  const fw = v.fw > 0 ? v.fw : 0;
  if (fw > 0) {
    // contour (cadre) et fond : deux corps séparés ; le fond entre un peu sous le cadre (pas de faces cachées dans l'export en un bloc)
    const ov = shape === 'oval' ? 0.2 : OVERLAP;
    const ch = v.ch > 0 ? v.ch : base; // hauteur du contour : réglable à part (0 = comme le fond)
    out.push({ key: 'cadre', type: 'plate', name: 'Contour', mode: 'add', part: v.c1, p: { L: v.L, l: v.W, H: ch, r: v.r, fw, wave }, f: { shape }, pos: [0, 0, ch / 2] });
    out.push({ key: 'fond', type: 'plate', name: 'Fond', mode: 'add', part: v.c2, p: { L: r2(v.L - 2 * fw + 2 * ov), l: r2(v.W - 2 * fw + 2 * ov), H: base, r: Math.max(0.3, v.r - fw), fw: 0, wave: 0 }, f: { shape }, pos: [0, 0, base / 2] });
  } else {
    out.push({ key: 'fond', type: 'plate', name: 'Plaque', mode: 'add', part: v.c2, p: { L: v.L, l: v.W, H: base, r: v.r, fw: 0, wave }, f: { shape }, pos: [0, 0, base / 2] });
  }
  let availW = v.L - 2 * fw - 2 * v.margin - 2 * jeu;
  const availH = v.W - 2 * fw - 2 * v.margin - 2 * jeu;
  if (v.holes > 0) {
    const hx = v.L / 2 - fw - v.holes / 2 - 3;
    for (const s of [-1, 1]) out.push({ key: `trou${s}`, type: 'cyl', name: s < 0 ? 'Trou gauche' : 'Trou droit', mode: 'sub', part: 0, p: { D: v.holes, H: base + 1, Di: 0 }, pos: [r2(s * hx), 0, base / 2] });
    availW -= 2 * (v.holes + 4);
  }
  if (v.txt && v.txt.trim() && availW > 2 && availH > 2) {
    const t = textShapes(v.txt, v.font, 10, v.bold, 0, v.italic);
    const S = v.fs > 0 ? v.fs : t.width > 0 ? r2(10 * Math.min(availW / t.width, availH / t.height)) : 10;
    const hh = depth + 0.4; // le creux dépasse un peu du dessus : coupe nette
    const f = { txt: v.txt, font: v.font, bold: v.bold, italic: v.italic };
    out.push({ key: 'creux', type: 'text', name: 'Creux des lettres', mode: 'sub', useJeu: false, part: 0, p: { S, H: hh, G: jeu }, f, pos: [0, 0, r2(base - depth + hh / 2)] });
    const th = textShapes(v.txt, v.font, S, v.bold, 0, v.italic).height;
    out.push({ key: 'lettres', apart: true, type: 'text', name: 'Lettres à coller', mode: 'add', part: v.c3, p: { S, H: tl, G: 0 }, f, pos: v.nest ? [0, 0, r2(base - depth + tl / 2)] : [0, r2(-(v.W / 2 + space + th / 2)), r2(tl / 2)] });
  }
  return out;
}

export const TEMPLATES = {
  // ------------------------------------------------------------------
  plaque: {
    label: 'Plaque prénom',
    icon: '🏷',
    desc: 'Texte en relief sur une plaque, cadre lisse ou festonné, en 1 ou 3 couleurs. Option « en creux » : le prénom est creusé dans la plaque et les lettres sont générées à côté, à imprimer à part et à coller.',
    params: [
      { k: 'txt', label: 'Texte', kind: 'text', def: 'Prénom' },
      { k: 'font', label: 'Police', kind: 'font', def: 'ronde' },
      { k: 'fs', label: 'Taille de la police (0 = auto)', def: 0, step: 1, help: 'Taille des lettres, comme dans un traitement de texte : 12, 14, 20… 0 = automatique, la plus grande taille qui tient dans la plaque.' },
      { k: 'bold', label: 'Lettres épaisses (gras)', kind: 'bool', def: true },
      { k: 'italic', label: 'Italique (lettres penchées)', kind: 'bool', def: false },
      { k: 'style', label: 'Lettres', kind: 'select', def: 'relief', options: [['relief', 'En relief sur la plaque'], ['incruste', 'En creux + lettres à coller à part']] },
      { k: 'shape', label: 'Forme', kind: 'select', def: 'feston', options: [['feston', 'Festonnée (vagues)'], ['rect', 'Rectangle arrondi'], ['oval', 'Ovale']] },
      { k: 'L', label: 'Longueur', def: 120, step: 5, help: 'Taille de la plaque de gauche à droite (sans les vagues).' },
      { k: 'W', label: 'Hauteur', def: 40, step: 5, help: 'Taille de la plaque de haut en bas (sans les vagues).' },
      { k: 'base', label: 'Épaisseur du fond', def: 1.75, step: 0.25, help: 'Le panneau sous les lettres.' },
      { k: 'relief', label: 'Relief des lettres', def: 0.75, step: 0.25, help: 'De combien les lettres dépassent du fond. Le cadre monte à la même hauteur.', when: (v) => v.style !== 'incruste' },
      { k: 'fw', label: 'Largeur du contour (0 = sans)', def: 2, step: 0.5 },
      { k: 'ch', label: 'Épaisseur du contour (0 = auto)', def: 0, step: 0.25, help: 'Hauteur totale du contour, réglée à part du fond. 0 = automatique : à la hauteur des lettres en relief, ou du fond en mode creux.' },
      { k: 'depth', label: 'Profondeur du creux', def: 0.75, step: 0.25, help: 'De combien les lettres s\'enfoncent dans la plaque : le guide de collage. Doit rester plus petit que l\'épaisseur du fond.', when: (v) => v.style === 'incruste' },
      { k: 'jeu', label: 'Jeu autour des lettres', def: 0.2, step: 0.05, help: 'Le creux est plus grand que la lettre de ce nombre de mm de chaque côté, pour qu\'elle rentre malgré l\'imprécision de l\'impression. 0 = creux juste à la taille.', when: (v) => v.style === 'incruste' },
      { k: 'tl', label: 'Épaisseur des lettres à coller', def: 0.55, step: 0.1, help: 'Un peu moins que la profondeur du creux : la lettre collée reste légèrement en retrait.', when: (v) => v.style === 'incruste' },
      { k: 'nest', label: 'Lettres emboîtées dans leur creux (aperçu)', kind: 'bool', def: false, help: 'Coche pour voir l\'assemblage : les lettres sont posées au fond de leur creux. Décoche pour les avoir à côté de la plaque, prêtes à imprimer. Dans les deux cas ce sont des pièces séparées (une couleur chacune).', when: (v) => v.style === 'incruste' },
      { k: 'space', label: 'Écart plaque / lettres à coller', def: 10, step: 1, help: 'Distance entre la plaque et la rangée de lettres à imprimer à part.', when: (v) => v.style === 'incruste' },
      { k: 'wave', label: 'Taille des vagues', def: 6, step: 1, help: 'Longueur d\'une vague (forme festonnée).' },
      { k: 'r', label: 'Arrondi des coins', def: 6, step: 1 },
      { k: 'margin', label: 'Marge autour du texte', def: 4, step: 1, help: 'Espace libre entre les lettres et le cadre. La taille des lettres s\'ajuste toute seule.' },
      { k: 'holes', label: 'Trous de fixation Ø (0 = aucun)', def: 0, step: 0.5 },
      { k: 'c1', label: 'Couleur du cadre', kind: 'color', def: 2 },
      { k: 'c2', label: 'Couleur du fond', kind: 'color', def: 1 },
      { k: 'c3', label: 'Couleur des lettres', kind: 'color', def: 3 },
    ],
    build(v) {
      if (v.style === 'incruste') return buildIncruste(v);
      const out = [];
      const top = v.base + v.relief;
      const ch = v.ch > 0 ? v.ch : top; // hauteur du contour : réglable à part (0 = comme les lettres)
      const shape = v.shape === 'oval' ? 'oval' : 'rect';
      const wave = v.shape === 'feston' ? v.wave : 0;
      const fw = v.fw > 0 ? v.fw : 0;
      if (fw > 0) {
        out.push({ key: 'cadre', type: 'plate', name: 'Cadre', mode: 'add', part: v.c1, p: { L: v.L, l: v.W, H: ch, r: v.r, fw, wave }, f: { shape }, pos: [0, 0, ch / 2] });
        out.push({ key: 'fond', type: 'plate', name: 'Fond', mode: 'add', part: v.c2, p: { L: r2(v.L - 2 * fw + 2 * (shape === 'oval' ? 0.2 : OVERLAP)), l: r2(v.W - 2 * fw + 2 * (shape === 'oval' ? 0.2 : OVERLAP)), H: v.base, r: Math.max(0.3, v.r - fw), fw: 0, wave: 0 }, f: { shape }, pos: [0, 0, v.base / 2] });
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
        const t = textShapes(v.txt, v.font, 10, v.bold, 0, v.italic);
        const S = v.fs > 0 ? v.fs : t.width > 0 ? r2(10 * Math.min(availW / t.width, availH / t.height)) : 10;
        out.push({ key: 'lettres', type: 'text', name: 'Lettres', mode: 'add', part: v.c3, p: { S, H: v.relief }, f: { txt: v.txt, font: v.font, bold: v.bold, italic: v.italic }, pos: [0, 0, v.base + v.relief / 2] });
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


// ----------------------------------------------------------------------
//  Bibliothèque de pièces (v0.8) : charnière, clip à câble, boîtier à vis, support
// ----------------------------------------------------------------------
TEMPLATES.charniere = {
  label: 'Charnière',
  icon: '🚪',
  desc: 'Charnière à axe, imprimée à plat, d\'un seul tenant : les deux ailes pivotent après impression (jeu réglable). Fixe-la avec des vis.',
  params: [
    { k: 'Wy', label: 'Longueur de la charnière', def: 40, step: 5, help: 'Le long de l\'axe.' },
    { k: 'Lf', label: 'Largeur de chaque aile', def: 25, step: 5, help: 'De l\'axe au bord de l\'aile.' },
    { k: 'T', label: 'Épaisseur des ailes', def: 3, step: 0.5, help: 'Pas plus que le Ø des anneaux.' },
    { k: 'n', label: 'Nombre d\'anneaux (impair)', def: 5, step: 2, unit: '', help: '3, 5, 7 ou 9.' },
    { k: 'D', label: 'Ø des anneaux', def: 8, step: 1 },
    { k: 'P', label: 'Ø de l\'axe', def: 3, step: 0.5 },
    { k: 'fit', label: 'Jeu de pivot', def: 0.3, step: 0.05, help: 'Espace autour de l\'axe et entre les anneaux. Trop petit : la charnière reste soudée ; trop grand : elle bat.' },
    { k: 'holes', label: 'Ø des trous de vis (0 = aucun)', def: 3.4, step: 0.2 },
    { k: 'nh', label: 'Trous de vis par aile (1 ou 2)', def: 2, step: 1, unit: '' },
    { k: 'c1', label: 'Couleur aile 1 et axe', kind: 'color', def: 0 },
    { k: 'c2', label: 'Couleur aile 2', kind: 'color', def: 4 },
  ],
  build(v) {
    const n = Math.max(3, Math.min(9, Math.round(v.n) | 1)); // impair : les deux extrémités sont à l'aile 1
    const fit = v.fit, D = v.D, T = Math.min(v.T, D), Wy = v.Wy;
    const seg = r2((Wy - (n - 1) * fit) / n);
    const yi = (i) => r2(-Wy / 2 + seg / 2 + i * (seg + fit));
    const gx = D / 2 + fit; // écart entre l'axe et le bord des plaques
    const Lf = Math.max(v.Lf, gx + 4);
    const out = [];
    for (const side of [-1, 1]) {
      const part = side < 0 ? v.c1 : v.c2, nm = side < 0 ? 'aile 1' : 'aile 2';
      out.push({ key: `plaque${side}`, type: 'box', name: `Plaque ${nm}`, mode: 'add', part, p: { L: r2(Lf - gx), l: Wy, H: T, r: 0 }, pos: [r2(side * (Lf + gx) / 2), 0, T / 2] });
    }
    for (let i = 0; i < n; i++) {
      const side = i % 2 === 0 ? -1 : 1; // anneaux pairs : aile 1 (gauche), impairs : aile 2
      const part = side < 0 ? v.c1 : v.c2;
      out.push({ key: `anneau${i}`, type: 'cyl', name: `Anneau ${i + 1}`, mode: 'add', part, p: { D, H: seg, Di: 0 }, rot: [90, 0, 0], pos: [0, yi(i), D / 2] });
      out.push({ key: `pont${i}`, type: 'box', name: `Pont ${i + 1}`, mode: 'add', part, p: { L: r2(gx + 0.2), l: seg, H: T, r: 0 }, pos: [r2(side * (gx + 0.2) / 2), yi(i), T / 2] });
      if (side > 0) out.push({ key: `logement${i}`, type: 'cyl', name: `Logement d'axe ${i + 1}`, mode: 'sub', part: 0, useJeu: false, p: { D: r2(v.P + 2 * fit), H: r2(seg + 0.1), Di: 0 }, rot: [90, 0, 0], pos: [0, yi(i), D / 2] });
    }
    out.push({ key: 'axe', type: 'cyl', name: 'Axe', mode: 'add', part: v.c1, p: { D: v.P, H: r2(Wy - 0.4), Di: 0 }, rot: [90, 0, 0], pos: [0, 0, D / 2] });
    if (v.holes > 0) {
      const ys = v.nh >= 2 ? [-Wy / 4, Wy / 4] : [0];
      for (const side of [-1, 1]) for (const y of ys) {
        out.push({ key: `vis${side}_${y}`, type: 'cyl', name: 'Trou de vis', mode: 'sub', part: 0, useJeu: false, p: { D: v.holes, H: T + 2, Di: 0 }, pos: [r2(side * (Lf + gx) / 2), r2(y), T / 2] });
      }
    }
    return out;
  },
};

TEMPLATES.clip = {
  label: 'Clip à câble',
  icon: '📎',
  desc: 'Anneau ouvert qui retient un câble ou un tube, sur une base à visser (ou à coller).',
  params: [
    { k: 'dc', label: 'Ø du câble', def: 8, step: 0.5, help: 'Mesure-le avec un pied à coulisse. L\'intérieur du clip fait ce diamètre.' },
    { k: 'wall', label: 'Épaisseur de l\'anneau', def: 2, step: 0.4 },
    { k: 'W', label: 'Largeur du clip', def: 12, step: 1, help: 'Le long du câble.' },
    { k: 'open', label: 'Ouverture (% du Ø du câble)', def: 75, step: 5, help: 'Plus petit = le câble est mieux retenu mais plus dur à enfoncer.' },
    { k: 'baseT', label: 'Épaisseur de la base', def: 3, step: 0.5 },
    { k: 'ear', label: 'Largeur de chaque oreille', def: 10, step: 1, help: 'La partie plate de chaque côté, pour la vis.' },
    { k: 'holes', label: 'Ø des trous de vis (0 = aucun)', def: 3.4, step: 0.2 },
    { k: 'c', label: 'Couleur', kind: 'color', def: 0 },
  ],
  build(v) {
    const R = v.dc / 2 + v.wall, baseL = r2(2 * R + 2 * v.ear);
    const cz = r2(v.baseT + R - v.wall / 2); // l'anneau s'enfonce un peu dans la base
    const wOpen = r2(Math.min(v.dc * v.open / 100, v.dc - 0.5));
    const out = [
      { key: 'base', type: 'box', name: 'Base', mode: 'add', part: v.c, p: { L: baseL, l: v.W, H: v.baseT, r: 0, c: 0, cb: 0 }, pos: [0, 0, v.baseT / 2] },
      { key: 'anneau', type: 'cyl', name: 'Anneau', mode: 'add', part: v.c, p: { D: r2(2 * R), H: v.W, Di: v.dc }, rot: [90, 0, 0], pos: [0, 0, cz] },
      { key: 'ouverture', type: 'box', name: 'Ouverture', mode: 'sub', part: 0, useJeu: false, p: { L: wOpen, l: v.W + 2, H: r2(R + 2), r: 0 }, pos: [0, 0, r2(cz + (R + 2) / 2)] },
    ];
    if (v.holes > 0) for (const s of [-1, 1]) out.push({ key: `vis${s}`, type: 'cyl', name: 'Trou de vis', mode: 'sub', part: 0, useJeu: false, p: { D: v.holes, H: v.baseT + 2, Di: 0 }, pos: [r2(s * (R + v.ear / 2)), 0, v.baseT / 2] });
    return out;
  },
};

TEMPLATES.boitier = {
  label: 'Boîtier à vis',
  icon: '🔩',
  desc: 'Boîtier avec 4 plots de vis dans les coins et son couvercle percé. Les deux sont imprimés côte à côte.',
  params: [
    { k: 'L', label: 'Longueur extérieure', def: 90, step: 5 },
    { k: 'W', label: 'Largeur extérieure', def: 60, step: 5 },
    { k: 'H', label: 'Hauteur du boîtier', def: 35, step: 5, help: 'Sans le couvercle.' },
    { k: 'wall', label: 'Épaisseur des parois', def: 2, step: 0.4 },
    { k: 'floor', label: 'Épaisseur du fond', def: 2, step: 0.4 },
    { k: 'r', label: 'Arrondi des angles', def: 4, step: 1 },
    { k: 'lidT', label: 'Épaisseur du couvercle', def: 2.5, step: 0.5 },
    { k: 'screw', label: 'Vis (Ø nominal)', def: 3, step: 0.5, help: 'M3 = 3. Les plots sont prévus pour des vis à tôle ou des vis qui se vissent dans le plastique.' },
    { k: 'c1', label: 'Couleur du boîtier', kind: 'color', def: 0 },
    { k: 'c2', label: 'Couleur du couvercle', kind: 'color', def: 5 },
  ],
  build(v) {
    const gap = 10, bx = -(v.L / 2 + gap / 2), lx = v.L / 2 + gap / 2;
    const inL = v.L - 2 * v.wall, inW = v.W - 2 * v.wall;
    const pD = r2(v.screw + 4.4), pilot = r2(v.screw * 0.82), pass = r2(v.screw + 0.4);
    const pr = pD / 2, px = r2(inL / 2 - pr + 0.6), py = r2(inW / 2 - pr + 0.6);
    const hPost = r2(v.H - v.floor - 0.4);
    const hin = v.H - v.floor + 1;
    const out = [
      { key: 'corps', type: 'box', name: 'Boîtier', mode: 'add', part: v.c1, p: { L: v.L, l: v.W, H: v.H, r: v.r, c: 0, cb: 0.4 }, f: { edge: 'chamfer' }, pos: [r2(bx), 0, v.H / 2] },
      { key: 'vide', type: 'box', name: 'Intérieur', mode: 'sub', part: 0, useJeu: false, p: { L: r2(inL), l: r2(inW), H: r2(hin), r: Math.max(0.5, v.r - v.wall) }, pos: [r2(bx), 0, r2(v.floor + hin / 2)] },
    ];
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    corners.forEach(([sx, sy], i) => out.push({ key: `plot${i}`, type: 'cyl', name: `Plot ${i + 1}`, mode: 'add', part: v.c1, p: { D: pD, H: hPost, Di: 0 }, pos: [r2(bx + sx * px), r2(sy * py), r2(v.floor + hPost / 2 - 0.2)] }));
    corners.forEach(([sx, sy], i) => out.push({ key: `pilote${i}`, type: 'cyl', name: `Trou de plot ${i + 1}`, mode: 'sub', part: 0, useJeu: false, p: { D: pilot, H: r2(Math.min(hPost, 14)), Di: 0 }, pos: [r2(bx + sx * px), r2(sy * py), r2(v.H - Math.min(hPost, 14) / 2 - 0.4 + 0.02)] }));
    out.push({ key: 'couvercle', type: 'box', name: 'Couvercle', mode: 'add', part: v.c2, p: { L: v.L, l: v.W, H: v.lidT, r: v.r, c: 0, cb: 0.4 }, f: { edge: 'chamfer' }, pos: [r2(lx), 0, v.lidT / 2] });
    corners.forEach(([sx, sy], i) => out.push({ key: `passage${i}`, type: 'cyl', name: `Trou du couvercle ${i + 1}`, mode: 'sub', part: 0, useJeu: false, p: { D: pass, H: v.lidT + 2, Di: 0 }, pos: [r2(lx + sx * px), r2(sy * py), v.lidT / 2] }));
    return out;
  },
};

TEMPLATES.supporttel = {
  label: 'Support téléphone / tablette',
  icon: '📱',
  desc: 'Pupitre incliné avec un rebord devant et une fente pour le câble de charge.',
  params: [
    { k: 'W', label: 'Largeur du support', def: 80, step: 5 },
    { k: 'dev', label: 'Épaisseur de l\'appareil', def: 12, step: 1, help: 'Téléphone avec coque ≈ 12 mm, tablette ≈ 10 à 14 mm.' },
    { k: 'ang', label: 'Inclinaison du dos (° par rapport à la verticale)', def: 25, step: 5 },
    { k: 'Hb', label: 'Hauteur du dos (le long de la pente)', def: 90, step: 5 },
    { k: 'wall', label: 'Épaisseur du dos et du rebord', def: 4, step: 0.5 },
    { k: 'baseT', label: 'Épaisseur de la base', def: 4, step: 0.5 },
    { k: 'lip', label: 'Hauteur du rebord avant', def: 14, step: 1 },
    { k: 'cable', label: 'Fente pour câble : largeur (0 = aucune)', def: 14, step: 2 },
    { k: 'c', label: 'Couleur', kind: 'color', def: 0 },
  ],
  build(v) {
    const a = Math.max(0, Math.min(60, v.ang)) * Math.PI / 180, sa = Math.sin(a), ca = Math.cos(a);
    const tb = v.wall, g = r2(v.dev / ca + 1); // espace horizontal pour l'appareil
    const yb = r2(v.wall + g); // coin avant-bas du dos (le rebord commence à y = 0)
    const yEnd = r2(yb + tb * ca + v.Hb * sa * 0.7 + 4);
    const yc = r2(yEnd / 2); // on centre la base en Y
    const Y = (y) => r2(y - yc);
    const out = [
      { key: 'base', type: 'box', name: 'Base', mode: 'add', part: v.c, p: { L: v.W, l: yEnd, H: v.baseT, r: 0, c: 0, cb: 0 }, pos: [0, 0, v.baseT / 2] },
      { key: 'rebord', type: 'box', name: 'Rebord', mode: 'add', part: v.c, p: { L: v.W, l: v.wall, H: r2(v.lip + 0.5), r: 0, c: 0, cb: 0 }, pos: [0, Y(v.wall / 2), r2(v.baseT + v.lip / 2 - 0.25)] },
      { key: 'dos', type: 'box', name: 'Dos', mode: 'add', part: v.c, p: { L: v.W, l: tb, H: v.Hb, r: 0, c: 0, cb: 0 }, rot: [-v.ang, 0, 0],
        pos: [0, Y(yb + (tb / 2) * ca + (v.Hb / 2) * sa), r2(v.baseT - (tb / 2) * sa + (v.Hb / 2) * ca - 0.5)] },
    ];
    if (v.cable > 0 && v.Hb > 30) {
      out.push({ key: 'fente', type: 'box', name: 'Fente câble', mode: 'sub', part: 0, useJeu: false, p: { L: v.cable, l: tb + 4, H: 18, r: 0 }, rot: [-v.ang, 0, 0],
        pos: [0, Y(yb + (tb / 2) * ca + 10 * sa), r2(v.baseT - (tb / 2) * sa + 10 * ca)] });
    }
    return out;
  },
};

// Ancien modèle « Plaque à incruster » (v0.9.0) devenu une option de la plaque prénom :
// les projets déjà enregistrés continuent de s'ouvrir
TEMPLATES.incruste = {
  hidden: true, label: 'Plaque prénom', toolLabel: 'Plaque à incruster', icon: '🔤', desc: TEMPLATES.plaque.desc,
  params: TEMPLATES.plaque.params,
  build: (v) => TEMPLATES.plaque.build({ ...defaults('plaque'), fw: 0, ...v, style: 'incruste' }),
};

export function defaults(kind) {
  return Object.fromEntries(TEMPLATES[kind].params.map((p) => [p.k, p.def]));
}

// Fabrique les formes complètes (avec identifiants stables)
export function buildTemplate(kind, values) {
  const sep = kind === 'plaque' || kind === 'incruste'; // cadre, fond, lettres : toujours des corps séparés
  return TEMPLATES[kind].build(values).map((o) => ({
    id: `tpl-${o.key}`, tpl: true, rot: [0, 0, 0], useJeu: true, ...(sep && o.mode === 'add' ? { body: o.key } : {}), ...o,
  }));
}
