// =====================================================================
//  app.js — Le « chef d'orchestre » de l'appli
// ---------------------------------------------------------------------
//  Un projet = une liste de formes (objects), calculées dans l'ordre :
//    { id, type, name, mode: 'add'|'sub', p: {cotes}, pos, rot, useJeu, meshId? }
//  + le jeu de la pièce (jeu, en mm).
//
//  Les modules :
//   shapes.js       → fabriquer chaque forme de la mallette
//   csg-worker.js   → combiner les formes (en arrière-plan)
//   viewer.js       → afficher en 3D et repérer la forme touchée
//   stl.js/threemf.js → lire / écrire les fichiers
//   storage.js      → enregistrer dans le téléphone
// =====================================================================

import { parseSTL, writeSTL } from './stl.js';
import { parse3MF, write3MF } from './threemf.js';
import { bounds, volume, applyRot, rayHit, rayPick } from './geometry.js';
import { analyze, regionTris, rotationForAxis } from './measure.js';
import { rotBetween, turnRot, turnedBox, triNormal, regionNormal, frameForNormal, mul3, axisAngle, apply3, unit, dot, cross, transpose3 } from './orient.js';
import { SHAPES, SCREWS, THREAD_SIZES, EDGE_LIST, shellOK, checkSketch, buildShape, rotMatrix, polyToTris, nominalSize, halfHeight, defaultFields, mirrorPoly, screwProfile, threadProfile } from './shapes.js';
import { TEMPLATES, PALETTE, partHex, partName, defaults as tplDefaults, buildTemplate } from './templates.js';
import { FONTS, addCustomFont, removeCustomFont } from './text.js';
import { evaluate as evalFormula, applyFormulas, varTable, isValidName, usesName, renameInFormula } from './expr.js';
import { convexHull } from './hull.js';
import { cutPiece } from './cut.js';
import { helpFor, SECTION_HELP, LABEL_HELP, HELP } from './help.js';
import { fromPoly, toPoly, intersect, subtract, union } from './csg.js';
import { evaluate as evalShapes } from './csg-eval.js';
import { Viewer } from './viewer.js';
import * as db from './storage.js';
import { foldSections, titleSection, initHintClamp, rememberScroll, resetScrolls, buzz, onLongPress, paintIcons, allOpen, ICONS } from './ui.js';

export const VERSION = '0.16.7';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const COLOR_BAD = [0.9, 0.3, 0.28];
const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const partColor = (i) => hexToRgb(partHex(i));
const GHOST_ADD = [0.35, 0.65, 1];
const GHOST_SUB = [1, 0.3, 0.3];
const GHOST_INT = [0.75, 0.45, 1];

// --- L'état de l'appli : tout ce qu'elle « sait » à un instant donné ---
const state = {
  settings: db.loadSettings(),
  project: null,
  meshes: new Map(), // fichiers importés : meshId → { tris, size, center }
  cache: new Map(), // formes déjà fabriquées : objId → { key, poly, tris }
  selected: null, // id de la forme choisie
  result: new Float32Array(0), // la pièce finale (tous les triangles)
  parts: [], // la pièce, couleur par couleur : [{ part, tris }]
  resultBox: null,
  undo: [],
  redo: [],
  lock: true, // cadenas des proportions (fichiers importés)
  measuring: false, // outil Mesurer actif ?
  lastPoint: null, // dernier point mesuré (pour la distance)
  lastHole: null, // dernier trou mesuré (pour « Boucher ce trou »)
};

// Le bouchon est un peu plus large que le trou mesuré pour bien fusionner
// avec ses parois (le surplus disparaît dans la matière autour).
const PLUG_EXTRA = 0.4;

let viewer;

// --- Petits outils ----------------------------------------------------
const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const fmt = (v) => nf.format(Math.abs(v) < 0.005 ? 0 : v);
const parseNum = (s) => parseFloat(String(s).replace(',', '.').replace(/\s/g, ''));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
const round2 = (v) => Math.round(v * 100) / 100;

function toast(msg, isError = false, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('error', isError);
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), ms);
}

function busy(text) {
  $('#busy-text').textContent = text || 'Patiente…';
  $('#busy').hidden = !text;
}

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e) e[k] = v;
    else e.setAttribute(k, v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

// =====================================================================
//  LECTURE DES FICHIERS
// =====================================================================
async function readModelFile(file) {
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  const isZip = head[0] === 0x50 && head[1] === 0x4b; // « PK » = début d'un zip
  const ext = file.name.split('.').pop().toLowerCase();
  let positions, note = '';
  if (ext === '3mf' || isZip) {
    const r = await parse3MF(buf);
    positions = r.positions;
    if (r.objectCount > 1) note = ` (${r.objectCount} objets regroupés en un seul)`;
  } else {
    positions = parseSTL(buf);
  }
  if (!positions.length) throw new Error('Le fichier ne contient aucun triangle.');
  if (positions.some((v) => !Number.isFinite(v))) throw new Error('Le fichier contient des coordonnées invalides.');
  return { positions, note };
}

function registerMesh(id, tris) {
  const b = bounds(tris);
  const info = {
    tris,
    size: b.size,
    center: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2],
  };
  state.meshes.set(id, info);
  return info;
}

// Crée la forme « Fichier » à partir de triangles importés
async function meshObject(name, positions) {
  const meshId = uid();
  await db.putMesh(meshId, positions);
  const info = registerMesh(meshId, positions);
  return {
    id: uid(), type: 'mesh', name, mode: 'add', meshId,
    p: { L: round2(info.size[0]), l: round2(info.size[1]), H: round2(info.size[2]) },
    pos: [0, 0, round2(info.size[2] / 2)], rot: [0, 0, 0], useJeu: true, // posé sur le plateau
  };
}

// =====================================================================
//  BIBLIOTHÈQUE
// =====================================================================
async function showLibrary() {
  if (state.reloadOnLibrary) { await db.saveProject(state.project).catch(() => {}); location.reload(); return; }
  $('#editor').hidden = true;
  $('#library').hidden = false;
  state.project = null;
  state.cache.clear();
  await renderList();
}

async function renderList() {
  const list = await db.listProjects();
  const ul = $('#project-list');
  ul.replaceChildren();
  $('#empty').hidden = list.length > 0;
  $('.lib-main').classList.toggle('has-projects', list.length > 0);
  for (const p of list) {
    const open = () => openFromList(p.id);
    const img = p.thumb ? el('img', { src: p.thumb, alt: '', onclick: open }) : el('div', { class: 'noimg', onclick: open });
    const d = p.size ? `${fmt(p.size[0])} × ${fmt(p.size[1])} × ${fmt(p.size[2])} mm · ` : '';
    const meta = el('div', { class: 'meta', onclick: open }, el('b', { textContent: p.name }),
      el('span', { textContent: d + new Date(p.updated).toLocaleDateString('fr-FR') }));
    const del = el('button', {
      class: 'del', textContent: '🗑', 'aria-label': `Supprimer ${p.name}`,
      onclick: async () => {
        if (!confirm(`Supprimer « ${p.name} » ? (Les fichiers d'origine sur ton téléphone ne sont pas touchés.)`)) return;
        const ids = (p.objects || []).filter((o) => o.meshId).map((o) => o.meshId);
        if (!p.objects) ids.push(p.id); // ancien format (v0.1)
        await db.deleteMeshes(ids);
        await db.deleteProject(p.id);
        renderList();
      },
    });
    ul.append(el('li', { class: 'project' }, img, meta, del));
  }
}

function blankProject(name) {
  const now = Date.now();
  return { id: uid(), version: 3, name, created: now, updated: now, jeu: state.settings?.jeu ?? 0.2, objects: [] };
}

async function newProject() {
  const project = blankProject('Nouvelle pièce');
  project.objects.push(makeObject('box', project));
  await db.saveProject(project);
  openEditor(project, project.objects[0].id);
}

async function newFromTemplate(kind) {
  const project = blankProject(TEMPLATES[kind].label);
  project.template = { kind, v: tplDefaults(kind) };
  project.objects = buildTemplate(kind, project.template.v);
  await db.saveProject(project);
  openEditor(project, null);
}

async function importAsProject(file) {
  busy(`Lecture de « ${file.name} »…`);
  await nextFrame();
  try {
    const { positions, note } = await readModelFile(file);
    const name = file.name.replace(/\.[^.]+$/, '');
    const project = blankProject(name);
    project.objects.push(await meshObject(name, positions));
    await db.saveProject(project);
    openEditor(project, null);
    toast(`« ${file.name} » ouvert${note}.`);
  } catch (e) {
    console.error(e);
    toast(`Impossible d'ouvrir ce fichier : ${e.message}`, true, 6000);
  } finally {
    busy();
  }
}

async function openFromList(id) {
  busy('Ouverture…');
  try {
    let project = await db.getProject(id);
    if (!project) throw new Error('Projet introuvable.');
    if (!project.objects) project = await migrateV1(project);
    // Charger les fichiers importés utilisés par le projet
    for (const o of project.objects) {
      if (o.type === 'mesh' && !state.meshes.has(o.meshId)) {
        const tris = await db.getMesh(o.meshId);
        if (!tris) throw new Error(`Le fichier de la forme « ${o.name} » est introuvable.`);
        registerMesh(o.meshId, tris);
      }
    }
    normalizeObjects(project);
    if (project.version === 2) migrateV2(project);
    openEditor(project, null);
  } catch (e) {
    toast(e.message, true);
  } finally {
    busy();
  }
}

// Les projets enregistrés par d'anciennes versions n'ont pas toujours
// toutes les cases (position, rotation, nouvelles cotes comme « Bord du
// dessus »…). On complète avec les valeurs par défaut, sans rien changer
// à la forme : une case absente valait déjà 0 dans le calcul.
function normalizeObjects(project) {
  for (const o of project.objects) {
    if (!Array.isArray(o.pos) || o.pos.length !== 3) o.pos = [0, 0, 0];
    if (!Array.isArray(o.rot) || o.rot.length !== 3) o.rot = [0, 0, 0];
    if (o.mode !== 'sub' && o.mode !== 'int') o.mode = 'add';
    o.p = o.p || {};
    const def = SHAPES[o.type];
    if (def) for (const [k, , v] of def.params) if (!Number.isFinite(o.p[k])) o.p[k] = v;
  }
}

// v0.2.0 / v0.2.1 : Z désignait le DESSOUS de la forme ; depuis la v0.2.2,
// c'est son CENTRE. On convertit sans rien déplacer.
function migrateV2(project) {
  for (const o of project.objects) {
    try { o.pos[2] = round2(o.pos[2] + halfHeight(o, state.meshes)); } catch { /* forme invalide */ }
  }
  project.version = 3;
}

// Les projets de la v0.1 (un fichier + rotation + échelle) deviennent
// un projet avec une seule forme « Fichier ».
async function migrateV1(old) {
  const base = await db.getMesh(old.id);
  if (!base) throw new Error('Ancien projet abîmé.');
  const rotated = applyRot(base, old.rot || [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  await db.putMesh(old.id, rotated);
  const size = bounds(rotated).size.map((v, i) => round2(v * (old.scale ? old.scale[i] : 1)));
  const project = {
    id: old.id, version: 3, name: old.name, created: old.created, updated: old.updated, thumb: old.thumb, jeu: 0.2,
    objects: [{ id: uid(), type: 'mesh', name: old.name, mode: 'add', meshId: old.id, p: { L: size[0], l: size[1], H: size[2] }, pos: [0, 0, round2(size[2] / 2)], rot: [0, 0, 0], useJeu: true }],
  };
  await db.saveProject(project);
  return project;
}

// =====================================================================
//  ATELIER : création des formes
// =====================================================================
function makeObject(kind, project) {
  const type = kind === 'hole' ? 'cyl' : kind === 'tap' ? 'thread' : kind === 'revolve' ? 'sketch' : kind;
  const through = kind === 'hole' || kind === 'screw' || kind === 'tap'; // trous : traversent la pièce
  const def = SHAPES[type];
  const p = Object.fromEntries(def.params.map(([k, , v]) => [k, v]));
  const label = kind === 'hole' ? 'Trou' : kind === 'tap' ? 'Taraudage' : kind === 'revolve' ? 'Révolution' : def.label;
  const count = project.objects.filter((o) => o.name.startsWith(label)).length + 1;
  const obj = { id: uid(), type, name: `${label} ${count}`, mode: 'add', part: 0, p, pos: [0, 0, 0], rot: [0, 0, 0], useJeu: true };
  if (def.fields) obj.f = defaultFields(type);
  if (kind === 'revolve') obj.f = { op: 'revolve', pts: SKETCH_PRESETS.revolve[0][1].map((q) => q.slice()) };
  if (through) {
    obj.mode = 'sub';
    // Un trou traverse toute la pièce par défaut (centré sur sa hauteur)
    const b = state.resultBox;
    const h = b ? b.max[2] - b.min[2] : 0;
    const H = h > 0.5 ? round2(h) : 10;
    obj.p = kind === 'hole' ? { D: 5, H, Di: 0 } : { ...p, H };
    obj.pos[2] = b && h > 0.5 ? round2((b.min[2] + b.max[2]) / 2) : obj.p.H / 2;
  } else {
    obj.pos[2] = round2(halfHeight(obj, state.meshes)); // posée sur le plateau
  }
  return obj;
}

function openEditor(project, selectId) {
  state.measuring = false;
  state.flatting = false;
  state.sticking = null;
  if (state.section) setSection(false);
  state.placing = null;
  state.flatPick = null;
  $('#flat-btn').classList.remove('active');
  $('#flat-card').hidden = true;
  $('#measure-btn').classList.remove('active');
  $('#measure-card').hidden = true;
  normalizeObjects(project);
  state.project = project;
  state.selected = selectId;
  state.undo = [];
  state.redo = [];
  state.cache.clear();
  state.resultBox = null;
  $('#library').hidden = true;
  $('#editor').hidden = false;
  $('#cut-at').value = '';
  state.cutPreview = false;
  $('#project-name').value = project.name;
  $('#export-name').value = project.name;
  $('#jeu-input').value = fmt(project.jeu);
  // Le bouton « retour » d'Android ramène à la liste au lieu de fermer l'appli
  if (history.state?.screen !== 'editor') history.pushState({ screen: 'editor' }, '');
  $('#tab-model').hidden = !project.template;
  resetScrolls($('.panels')); // nouveau projet : chaque onglet repart du haut
  for (const t of $$('.tab')) t.classList.remove('active');
  selectTab(project.template ? 'model' : selectId ? 'dims' : 'tools');
  refreshAll();
  state.frameNext = true;
}

// Une modification = on garde l'état d'avant (pour « Annuler »)
function change(fn, { rebuildForm = true } = {}) {
  const p = state.project;
  const before = JSON.stringify({ objects: p.objects, jeu: p.jeu, template: p.template, vars: p.vars, variants: p.variants });
  // On note où est le dessous de chaque forme qui ajoute…
  const bottoms = new Map();
  for (const o of p.objects) if (o.mode === 'add' && !o.up) { try { bottoms.set(o.id, [o.pos[2], flatPoly(o).min[2]]); } catch { /* ignorée */ } }
  // …et pour une forme collée sur une face (o.up), où est le côté posé sur la face
  const contacts = new Map();
  for (const o of p.objects) if (o.up) { try { contacts.set(o.id, [JSON.stringify([o.pos, o.rot, o.up]), contactOf(o)]); } catch { /* ignorée */ } }
  fn(p);
  normalizeObjects(p); // complète les réglages manquants des formes ajoutées (évite les « NaN »)
  const errs = applyFormulas(p, checkDim); // les cotes en formule suivent les cotes nommées
  if (errs.length) toast(`Formule : ${errs[0]}`, true);
  // …et si sa taille ou sa rotation a changé (mais pas sa hauteur Z), elle
  // grandit vers le haut : son dessous reste au même endroit (posée sur le plateau).
  for (const o of p.objects) {
    const b = bottoms.get(o.id);
    if (!b || o.mode !== 'add' || o.pos[2] !== b[0]) continue;
    try {
      const nb = flatPoly(o).min[2];
      if (Math.abs(nb - b[1]) > 1e-6) { o.pos[2] = round2(o.pos[2] + b[1] - nb); }
    } catch { /* ignorée */ }
  }
  // Forme collée dont la taille a changé : le côté collé reste sur la face
  for (const o of p.objects) {
    const c = contacts.get(o.id);
    if (!c || !o.up || JSON.stringify([o.pos, o.rot, o.up]) !== c[0]) continue;
    try {
      const d = c[1] - contactOf(o);
      if (Math.abs(d) > 1e-6) o.pos = o.pos.map((v, k) => round2(v + o.up[k] * d));
    } catch { /* ignorée */ }
  }
  const after = JSON.stringify({ objects: p.objects, jeu: p.jeu, template: p.template, vars: p.vars, variants: p.variants });
  if (before === after) { if (rebuildForm) renderDims(); return; }
  state.undo.push(before);
  if (state.undo.length > 100) state.undo.shift();
  state.redo = [];
  refreshAll(rebuildForm);
}

function undoRedo(from, to) {
  const p = state.project;
  if (!from.length) return;
  to.push(JSON.stringify({ objects: p.objects, jeu: p.jeu, template: p.template, vars: p.vars, variants: p.variants }));
  const snap = JSON.parse(from.pop());
  p.objects = snap.objects;
  p.jeu = snap.jeu;
  p.template = snap.template;
  p.vars = snap.vars;
  p.variants = snap.variants;
  $('#jeu-input').value = fmt(p.jeu);
  if (!p.objects.some((o) => o.id === state.selected)) state.selected = null;
  refreshAll();
}

function refreshAll(rebuildForm = true) {
  $('#tab-model').hidden = !state.project.template;
  if (rebuildForm) { renderModel(); renderVars(); }
  renderObjList();
  if (rebuildForm) renderDims();
  updateGhost();
  scheduleCompute();
  $('#undo-btn').disabled = !state.undo.length;
  $('#redo-btn').disabled = !state.redo.length;
}

function selected() {
  return state.project?.objects.find((o) => o.id === state.selected) || null;
}

function select(id, goToDims = false) {
  state.selected = id;
  renderObjList();
  renderDims();
  updateGhost();
  if (goToDims && id) selectTab('dims');
}

// La forme « à plat », sans la projection sur la surface (sert à garder
// son dessous ou son côté collé en place quand on change ses cotes)
const flatPoly = (o) => (o.wrap || o.roll ? buildShape({ ...o, wrap: undefined, roll: undefined }, state.project.jeu, state.meshes) : shapeOf(o).poly);

// Forme fabriquée (avec cache : on ne refait que ce qui a changé)
// mir : symétries à appliquer à cette copie, [[axe, position du plan], …]
function shapeOf(obj, cacheId = obj.id, mir = null) {
  // (pendant qu'on la fait glisser au doigt, on la montre à plat : la projection est refaite au lâcher)
  if ((obj.wrap || obj.roll) && WRAP_TYPES.has(obj.type) && obj.mode !== 'int' && state.drag?.id !== obj.id) return wrapShapeOf(obj, cacheId, mir);
  const clip = obj.clip && obj.mode === 'add';
  let key = JSON.stringify([obj.type, obj.mode, obj.p, obj.f, obj.shell, obj.edges, obj.pos, obj.rot, obj.useJeu, obj.meshId, obj.mode === 'sub' ? state.project.jeu : 0, mir]);
  // Une forme « rognée » dépend aussi des autres formes : leur état fait partie de la clé
  const others = clip ? state.project.objects.filter((o) => o.mode === 'add' && !o.clip && o.id !== obj.id) : [];
  if (clip) key += JSON.stringify(others.map((o) => [o.id, o.p, o.f, o.shell, o.edges, o.pos, o.rot, o.rep, o.sym, o.meshId]));
  const c = state.cache.get(cacheId);
  if (c && c.key === key) return c;
  let poly = buildShape(obj, state.project.jeu, state.meshes);
  if (mir) for (const [axis, at] of mir) poly = mirrorPoly(poly, axis, at);
  if (clip && others.length) poly = clipToSurface(poly, others);
  const entry = { key, poly, tris: polyToTris(poly) };
  state.cache.set(cacheId, entry);
  return entry;
}

// REMPLISSAGE : rogne une forme à la surface de la pièce.
// On prend les points de la pièce autour de la forme, on tend un « film »
// autour (enveloppe convexe), et on ne garde de la forme que ce qui est
// sous ce film. Résultat : le remplissage affleure la surface au lieu de dépasser.
function clipToSurface(poly, others) {
  const size = Math.max(poly.max[0] - poly.min[0], poly.max[1] - poly.min[1], poly.max[2] - poly.min[2]);
  const m = Math.max(5, size * 0.5);
  const lo = poly.min.map((v) => v - m), hi = poly.max.map((v) => v + m);
  const pts = [];
  for (const o of others) {
    // On prend les 3 sommets de chaque triangle qui TRAVERSE la zone (pas
    // seulement ceux qui sont dedans : sur une grande face, les sommets
    // peuvent être loin alors que la face passe juste à côté du creux)
    const t = allTris(o);
    for (let i = 0; i < t.length; i += 9) {
      let ok = true;
      for (let k = 0; k < 3 && ok; k++) {
        const a0 = Math.min(t[i + k], t[i + 3 + k], t[i + 6 + k]), a1 = Math.max(t[i + k], t[i + 3 + k], t[i + 6 + k]);
        if (a1 < lo[k] || a0 > hi[k]) ok = false;
      }
      if (ok) for (let j = 0; j < 9; j += 3) pts.push([t[i + j], t[i + j + 1], t[i + j + 2]]);
    }
  }
  const hull = convexHull(pts);
  if (!hull) return poly;
  const hullPolys = fromPoly({ pos: new Float64Array(hull.flat(2)), sizes: new Uint32Array(hull.length).fill(3) });
  const out = toPoly(intersect(fromPoly(poly), hullPolys));
  if (!out.sizes.length) return poly;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < out.pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], out.pos[i + k]); max[k] = Math.max(max[k], out.pos[i + k]); }
  out.min = min; out.max = max;
  return out;
}


// =====================================================================
//  ÉPOUSER LA SURFACE (v0.12) : texte (ou forme plate) qui suit la pièce
// ---------------------------------------------------------------------
//  La forme est « projetée » sur la pièce dans la direction de sa face
//  (o.up, ou vers le haut) : chaque lettre suit exactement la surface
//  qu'elle recouvre, même courbe (cylindre, sphère, STL…).
//   - en relief (ajoute) : lettres = (colonne de la forme ∩ pièce
//     décalée de la hauteur du relief) − pièce. Le dessus des lettres
//     est donc à « relief » mm au-dessus de la surface, partout.
//   - gravée (creuse) : creux = colonne − pièce décalée de la profondeur
//     vers l'intérieur : retirée de la pièce, elle enlève une couche
//     d'épaisseur « profondeur » sous la surface.
//  La « colonne » = la même forme, très haute (au-dessus et en dessous).
// =====================================================================
const WRAP_TYPES = new Set(['text', 'sketch', 'box', 'cyl', 'prism', 'plate']);
const WRAP_SINK = 0.05; // les lettres en relief entrent un peu dans la pièce (fusion franche)

const shiftPoly = (poly, d) => {
  const pos = Float64Array.from(poly.pos);
  for (let i = 0; i < pos.length; i += 3) { pos[i] += d[0]; pos[i + 1] += d[1]; pos[i + 2] += d[2]; }
  return { pos, sizes: poly.sizes, min: poly.min.map((v, k) => v + d[k]), max: poly.max.map((v, k) => v + d[k]) };
};
// Même chose, mais en s'écartant de l'axe d'un cylindre (texte enroulé) :
// chaque point s'éloigne de l'axe de d, donc l'épaisseur reste la même tout autour
const radialPoly = (poly, roll, d) => {
  const a = unit(roll.a), c = roll.c;
  const pos = Float64Array.from(poly.pos);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) {
    const w = [pos[i] - c[0], pos[i + 1] - c[1], pos[i + 2] - c[2]];
    const t = w[0] * a[0] + w[1] * a[1] + w[2] * a[2];
    const r = [w[0] - a[0] * t, w[1] - a[1] * t, w[2] - a[2] * t];
    const l = Math.hypot(r[0], r[1], r[2]);
    if (l > 1e-6) for (let k = 0; k < 3; k++) pos[i + k] += r[k] / l * d;
    for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
  }
  return { pos, sizes: poly.sizes, min, max };
};
const boxesTouch = (a, b) => [0, 1, 2].every((k) => a.min[k] <= b.max[k] && b.min[k] <= a.max[k]);

// Surfaces sur lesquelles la forme se projette : les formes qui ajoutent
// (sauf elle-même, les autres formes qui épousent, et son propre groupe)
function wrapTargets(obj) {
  return state.project.objects.filter((o) => o.mode === 'add' && o.id !== obj.id && !(o.wrap && WRAP_TYPES.has(o.type)) && !o.clip && !(obj.group && o.group === obj.group));
}

function wrapShapeOf(obj, cacheId, mir) {
  const targets = wrapTargets(obj);
  let key = JSON.stringify(['wrap', obj.type, obj.mode, obj.p, obj.f, obj.pos, obj.rot, obj.up, obj.roll, mir]);
  key += JSON.stringify(targets.map((o) => [o.id, o.type, o.p, o.f, o.shell, o.edges, o.pos, o.rot, o.rep, o.sym, o.meshId]));
  const c = state.cache.get(cacheId);
  if (c && c.key === key) return c;
  let poly = buildWrapped(obj, targets);
  if (mir) for (const [axis, at] of mir) poly = mirrorPoly(poly, axis, at);
  const entry = { key, poly, tris: polyToTris(poly) };
  state.cache.set(cacheId, entry);
  return entry;
}

function buildWrapped(obj, targets) {
  const n = unit(obj.up || [0, 0, 1]);
  const flat = buildShape({ ...obj, wrap: undefined, roll: undefined, useJeu: false }, 0, state.meshes);
  const h = obj.p.H;
  const nominal = nominalSize(obj);
  // Hauteur de la colonne : assez pour rattraper la courbure sous la forme
  // (une surface qui tourne de 90° sous la forme descend de sa demi-largeur)
  const reach = Math.max(nominal[0], nominal[1]) / 2 + h + 2;
  const tallP = { ...obj.p, H: 2 * reach };
  if ('c' in tallP) tallP.c = 0;
  if ('cb' in tallP) tallP.cb = 0;
  if (obj.roll) {
    // Enroulé autour d'un cylindre connu : pas besoin de projeter, on courbe
    // directement la forme. En relief elle entre un peu dans la pièce (assez pour
    // passer sous les facettes du cylindre), en creux elle dépasse un peu au-dessus.
    const R = obj.roll.R, sink = 0.25 + R * 0.005, H = h + sink;
    const thin = buildShape({ ...obj, p: { ...tallP, H }, wrap: undefined, roll: undefined, useJeu: false, mode: 'add', shell: undefined }, 0, state.meshes);
    return rollWarp(obj, thin, obj.mode === 'add' ? R - sink : R - h, H);
  }
  const tall = buildShape({ ...obj, p: tallP, wrap: undefined, roll: undefined, useJeu: false, mode: 'add', shell: undefined }, 0, state.meshes);
  // Les surfaces proches de la colonne (copies comprises)
  const polys = [];
  for (const t of targets) {
    for (const cp of expand(t)) {
      let pl;
      try { pl = shapeOf(cp.obj, cp.cid, cp.mir).poly; } catch { continue; }
      if (boxesTouch(pl, { min: tall.min.map((v) => v - h - 1), max: tall.max.map((v) => v + h + 1) })) polys.push(pl);
    }
  }
  if (!polys.length) return flat; // rien en dessous : la forme reste plate
  const col = fromPoly(tall);
  // Décalage de la surface : le long de la normale, ou en s'écartant de l'axe (enroulé)
  const off = obj.roll ? (pl, d) => radialPoly(pl, obj.roll, d) : (pl, d) => shiftPoly(pl, n.map((v) => v * d));
  let out;
  if (obj.mode === 'add') {
    out = null;
    for (const pl of polys) {
      const part = intersect(col, fromPoly(off(pl, h)));
      if (part.length) out = out ? union(out, part) : part;
    }
    if (!out) return flat;
    for (const pl of polys) out = subtract(out, fromPoly(off(pl, -WRAP_SINK)));
  } else {
    // Creux : la colonne moins la pièce enfoncée de la profondeur…
    let e = col;
    for (const pl of polys) e = subtract(e, fromPoly(off(pl, -h)));
    // …puis on ne garde que ce qui est dans la pièce (+ un peu au-dessus pour une découpe nette)
    out = null;
    for (const pl of polys) {
      const part = intersect(e, fromPoly(off(pl, STICK_LIFT)));
      if (part.length) out = out ? union(out, part) : part;
    }
    if (!out) return flat;
  }
  const res = toPoly(out);
  if (!res.sizes.length) return flat;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < res.pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], res.pos[i + k]); max[k] = Math.max(max[k], res.pos[i + k]); }
  res.min = min; res.max = max;
  return res;
}


// =====================================================================
//  ENROULER AUTOUR D'UN CYLINDRE (v0.15)
// ---------------------------------------------------------------------
//  Au lieu d'être projetées (les lettres du bord s'étirent), les lettres
//  sont « pliées » autour du cylindre comme une étiquette collée : chaque
//  point garde sa distance le long de la surface. o.roll = { a: axe,
//  c: un point de l'axe, R: rayon } est mesuré sur la surface touchée.
//  On part de la forme collée à plat (tangente au cylindre) : la distance
//  au point de contact devient un angle (distance / rayon), la hauteur
//  au-dessus de la face devient une distance à la surface.
// =====================================================================
// La colonne de la forme est d'abord « resserrée » le long du cylindre :
// un point à la distance x du milieu est ramené à R·sin(x/R). Projetée
// ensuite sur le cylindre (comme « Épouser »), elle y retrouve la longueur
// x mesurée SUR la surface : les lettres ne sont pas étirées.
// base : distance à l'axe du dessous de la forme ; H : son épaisseur.
// Chaque point s'enroule : son écart sur le côté devient un angle autour de l'axe,
// sa hauteur au-dessus de la surface une distance à l'axe. Le dessus et le dessous
// se correspondent par un agrandissement depuis un point de l'axe : ainsi chaque
// paroi reste plate (sans pli), ce qui garde le calcul de fusion bien fermé.
// Normale d'une face (méthode de Newell), null si elle est écrasée
function faceNormal(f) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < f.length; i++) {
    const A = f[i], B = f[(i + 1) % f.length];
    x += (A[1] - B[1]) * (A[2] + B[2]); y += (A[2] - B[2]) * (A[0] + B[0]); z += (A[0] - B[0]) * (A[1] + B[1]);
  }
  const l = Math.hypot(x, y, z);
  return l < 1e-12 ? null : [x / l, y / l, z / l];
}

function rollWarp(obj, poly, base, H) {
  const { a: a0, c: C, R } = obj.roll;
  const a = unit(a0);
  const P = obj.pos, w = P.map((v, k) => v - C[k]);
  const up = obj.up || w, ua = dot(up, a);
  const u0 = unit(up.map((v, k) => v - a[k] * ua));
  const t = cross(a, u0);
  const zP = dot(w, a);
  const rel = (q, dir) => (q[0] - P[0]) * dir[0] + (q[1] - P[1]) * dir[1] + (q[2] - P[2]) * dir[2];
  const step = Math.max(0.5, R * 0.09); // un côté ne couvre pas plus de ~5° du tour
  const lim = Math.PI * 0.98;
  const warp = (q) => {
    const ang = Math.max(-lim, Math.min(lim, rel(q, t) / R)), k = (base + H / 2 + rel(q, u0)) / R, z = rel(q, a);
    return [0, 1, 2].map((i) => C[i] + a[i] * zP + k * (a[i] * z + R * (u0[i] * Math.cos(ang) + t[i] * Math.sin(ang))));
  };
  // 1. Les côtés trop longs sont recoupés (mêmes points pour les deux faces qui les partagent)
  const faces = [];
  let o = 0;
  for (const n of poly.sizes) {
    const v = [];
    for (let k = 0; k < n; k++) v.push([poly.pos[(o + k) * 3], poly.pos[(o + k) * 3 + 1], poly.pos[(o + k) * 3 + 2]]);
    o += n;
    const out = [];
    for (let k = 0; k < n; k++) {
      const A = v[k], B = v[(k + 1) % n];
      out.push(A);
      const m = Math.ceil(Math.abs(rel(A, t) - rel(B, t)) / step);
      if (m < 2) continue;
      const fw = A.join() < B.join(), S = fw ? A : B, E = fw ? B : A;
      const mid = [];
      for (let i = 1; i < m; i++) mid.push([0, 1, 2].map((c) => S[c] + (E[c] - S[c]) * i / m));
      if (!fw) mid.reverse();
      out.push(...mid);
    }
    faces.push(out);
  }
  // 2. Parois (face qui contient la direction « vers l'extérieur ») : en bandes planes.
  //    Dessus / dessous : en triangles recoupés, qui suivent la courbe.
  const res = [];
  for (const f of faces) {
    const nn = faceNormal(f);
    if (nn && Math.abs(dot(nn, u0)) < 0.5) {
      const side = unit(cross(nn, u0));
      const lo = Math.min(...f.map((q) => rel(q, u0))), hi = Math.max(...f.map((q) => rel(q, u0)));
      const cols = new Map();
      let ok = true;
      for (const q of f) {
        const e = rel(q, u0), key = Math.round(rel(q, side) * 1e6);
        const c = cols.get(key) || {};
        if (Math.abs(e - lo) < 1e-6) c.lo = q; else if (Math.abs(e - hi) < 1e-6) c.hi = q; else ok = false;
        cols.set(key, c);
      }
      const keys = [...cols.keys()].sort((x, y) => x - y);
      if (ok && keys.every((k) => cols.get(k).lo && cols.get(k).hi)) {
        for (let i = 0; i + 1 < keys.length; i++) {
          const c0 = cols.get(keys[i]), c1 = cols.get(keys[i + 1]);
          let q = [c0.lo, c1.lo, c1.hi, c0.hi];
          const qn = faceNormal(q);
          if (qn && dot(qn, nn) < 0) q = q.reverse();
          res.push(q);
        }
        continue;
      }
    }
    // Triangles en éventail depuis le centre, puis recoupés tant qu'un côté est trop long
    const ctr = [0, 1, 2].map((c) => f.reduce((sum, q) => sum + q[c], 0) / f.length);
    const stack = [];
    for (let k = 0; k < f.length; k++) stack.push([ctr, f[k], f[(k + 1) % f.length]]);
    while (stack.length) {
      const T = stack.pop();
      let worst = -1, ext = step;
      for (let k = 0; k < 3; k++) { const e = Math.abs(rel(T[k], t) - rel(T[(k + 1) % 3], t)); if (e > ext) { ext = e; worst = k; } }
      if (worst < 0 || res.length > 2e6) { res.push(T); continue; }
      const A = T[worst], B = T[(worst + 1) % 3], Cc = T[(worst + 2) % 3];
      const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
      stack.push([A, M, Cc], [M, B, Cc]);
    }
  }
  // 3. On enroule
  let total = 0;
  for (const f of res) total += f.length;
  const pos = new Float64Array(total * 3), sizes = new Uint32Array(res.length);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  o = 0;
  res.forEach((f, i) => {
    sizes[i] = f.length;
    for (const q of f) for (const v of warp(q)) { const k = o % 3; pos[o++] = v; min[k] = Math.min(min[k], v); max[k] = Math.max(max[k], v); }
  });
  return { pos, sizes, min, max };
}

// Mesure le cylindre sous la forme (o collée sur sa surface) : { a, c, R } ou null
function cylinderUnder(o) {
  const p = state.project, objs = stickMembers(p, o);
  const n = unit(o.up || [0, 0, 1]);
  let plan;
  try { plan = stickPlan(objs, [0, 0, 0], n); } catch { return null; }
  const skip = new Set(objs.map((m) => m.id));
  const from = plan.A.map((v, k) => v + n[k] * 2), back = n.map((v) => -v);
  let best = Infinity, hit = null;
  for (const t of p.objects) {
    if (t.mode !== 'add' || skip.has(t.id)) continue;
    let tris; try { tris = allTris(t); } catch { continue; }
    const r = rayPick(from, back, tris);
    if (r.i >= 0 && r.t < best) { best = r.t; hit = { tris, i: r.i, point: from.map((v, k) => v + back[k] * r.t) }; }
  }
  if (!hit) return null;
  let r;
  try { r = analyze(hit.tris, hit.i, hit.point); } catch { return null; }
  if (r.kind !== 'cyl' || r.hole) return null;
  const R = Math.min(...r.segments.map((g) => Math.min(g.r0, g.r1)));
  const Rmax = Math.max(...r.segments.map((g) => Math.max(g.r0, g.r1)));
  if (Rmax - R > 0.05 * R) return null; // cône : pas un vrai cylindre
  return { a: r.axis.map((v) => Math.round(v * 1e6) / 1e6), c: r.base.map((v) => Math.round(v * 1e4) / 1e4), R: Math.round(((R + Rmax) / 2) * 1e4) / 1e4 };
}

// Choix « suivre la surface » : 'flat' (à plat), 'wrap' (épouser), 'roll' (enrouler)
function setFollow(o, how) {
  if (how === 'roll') {
    const cyl = cylinderUnder(o);
    if (!cyl) { toast('Pas de cylindre sous la forme : colle-la d\'abord (🧲) sur le côté d\'un cylindre (tube, tasse, STL rond…).', true, 6000); return renderDims(); }
    change((p) => { const t = find(p, o.id); delete t.wrap; t.roll = cyl; });
    toast(`Texte enroulé autour d'un cylindre de Ø ${fmt(round2(cyl.R * 2))} mm.`);
  } else change((p) => { const t = find(p, o.id); delete t.roll; if (how === 'wrap') t.wrap = true; else delete t.wrap; });
}

// Répétition : une forme peut être recopiée en grille ou en cercle,
// puis en miroir (symétrie). Renvoie toutes les copies (la forme
// d'origine est la copie n° 0) : { obj, cid, mir }.
const MAX_COPIES = 200;
function expand(o) {
  const r = o.rep;
  let out = [];
  if (!r || r.type === 'none') out.push({ obj: o, cid: o.id });
  else if (r.type === 'grid') {
    const nx = Math.max(1, Math.round(r.nx)), ny = Math.max(1, Math.round(r.ny)), nz = Math.max(1, Math.round(r.nz || 1));
    for (let k = 0; k < nz; k++)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          if (out.length >= MAX_COPIES) break;
          out.push({ obj: { ...o, pos: [o.pos[0] + i * r.dx, o.pos[1] + j * r.dy, o.pos[2] + k * (r.dz || 0)] }, cid: `${o.id}#${i}-${j}${k ? `-${k}` : ''}` });
        }
  } else if (r.type === 'circle') {
    const n = Math.max(1, Math.min(MAX_COPIES, Math.round(r.n)));
    // Angle total : 360° = tour complet (copies régulières) ; moins = un arc,
    // la première et la dernière copie sont aux deux bouts.
    const A = Number.isFinite(r.A) ? r.A : 360;
    const step = Math.abs(A) >= 360 ? 360 / n : n > 1 ? A / (n - 1) : 0;
    // Le centre du cercle est à « rayon » à gauche de la forme d'origine
    const cx = o.pos[0] - r.R, cy = o.pos[1];
    for (let i = 0; i < n; i++) {
      const a = i * step, ar = (a * Math.PI) / 180;
      out.push({
        obj: { ...o, pos: [cx + r.R * Math.cos(ar), cy + r.R * Math.sin(ar), o.pos[2]], rot: r.turn === false ? o.rot : [o.rot[0], o.rot[1], o.rot[2] + a] },
        cid: `${o.id}#c${i}`,
      });
    }
  }
  // Symétrie : chaque plan coché double les copies (forme retournée)
  const sym = o.sym || {};
  [['x', 0], ['y', 1], ['z', 2]].forEach(([k, axis]) => {
    if (!Number.isFinite(sym[k])) return;
    out = out.concat(out.map((c) => ({ obj: c.obj, cid: `${c.cid}|m${k}`, mir: [...(c.mir || []), [axis, sym[k]]] })));
  });
  return out.slice(0, MAX_COPIES * 8);
}

// Triangles de toutes les copies d'une forme (pour l'aperçu et le toucher)
function allTris(o) {
  const list = expand(o).map((c) => shapeOf(c.obj, c.cid, c.mir).tris);
  if (list.length === 1) return list[0];
  const out = new Float32Array(list.reduce((s, t) => s + t.length, 0));
  let k = 0;
  for (const t of list) { out.set(t, k); k += t.length; }
  return out;
}

function updateGhost() {
  state.selBox = null;
  if (state.measuring || state.flatting) { placeQuickDel(); return; }
  const o = selected();
  if (!o) { viewer.setGhost(null); placeQuickDel(); return; }
  try {
    // Boîte qui contient toutes les copies : sert à placer la corbeille
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const c of expand(o)) {
      const { poly } = shapeOf(c.obj, c.cid, c.mir);
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], poly.min[k]); max[k] = Math.max(max[k], poly.max[k]); }
    }
    state.selBox = { min, max };
    viewer.setGhost(allTris(o), o.mode === 'sub' ? GHOST_SUB : o.mode === 'int' ? GHOST_INT : GHOST_ADD);
  } catch { viewer.setGhost(null); }
}

// Barre de la forme choisie (v0.16, remplace la corbeille flottante) :
// en bas de la vue 3D, nom de la forme (→ onglet Cotes), ajouter / creuser,
// dupliquer, supprimer. Appelée à chaque image : on ne touche la page que si
// quelque chose a changé.
let selBarKey = '';
function placeQuickDel() {
  const bar = $('#sel-bar');
  if (!bar || !viewer) return;
  const o = selected();
  const show = !!o && !o.tpl && !state.measuring && !state.placing && !state.flatting && !state.sticking && !state.section;
  if (!show) { if (!bar.hidden) { bar.hidden = true; selBarKey = ''; } return; }
  let d = '';
  try { d = describe(o); } catch { /* forme invalide */ }
  const key = `${o.id}|${o.name}|${o.mode}|${d}`;
  if (key !== selBarKey) {
    selBarKey = key;
    $('#sel-label').replaceChildren(document.createTextNode(o.name), el('small', { textContent: d }));
    $('#sel-add').className = `add${o.mode === 'add' ? ' on' : ''}`;
    $('#sel-sub').className = `sub${o.mode === 'sub' ? ' on' : ''}`;
  }
  bar.hidden = false;
}

function setSelMode(mode) {
  const o = selected();
  if (!o || o.tpl || o.mode === mode) return;
  change((p) => (find(p, o.id).mode = mode));
}

function quickDelete() {
  const o = selected();
  if (!o || o.tpl) return;
  removeSelected();
  toast(`« ${o.name} » supprimée. ↶ pour annuler.`);
}

// Trou de vis : rappel des cotes utilisées
function screwHint(o) {
  const f = { ...defaultFields('screw'), ...(o.f || {}) };
  const T = SCREWS[f.size] || SCREWS.M3;
  const d = (v) => `Ø ${fmt(v)}`;
  const txt = {
    passage: `Passage ${d(T.pass)} mm.`,
    taraude: `Avant-trou ${d(T.pilot)} mm : la vis se visse directement dans le plastique (vis autotaraudeuse ou vis métrique serrée).`,
    insert: `Trou ${d(T.ins)} mm, profondeur conseillée ${fmt(T.insH + 1)} mm : pose l'insert avec la panne du fer à souder.`,
    fraise: `Passage ${d(T.pass)} mm, fraisure ${d(T.csk)} mm à 90° (profondeur ${fmt((T.csk - T.pass) / 2)} mm).`,
    lame: `Passage ${d(T.pass)} mm, lamage ${d(T.cb)} mm sur ${fmt(o.p.Hh > 0 ? o.p.Hh : T.cbH)} mm.`,
    ecrou: `Passage ${d(T.pass)} mm, écrou de ${fmt(T.nut)} mm sur plats, logement de ${fmt(o.p.Hh > 0 ? o.p.Hh : T.nutH)} mm.`,
  }[f.kind] || '';
  const head = ['fraise', 'lame', 'ecrou'].includes(f.kind);
  const flipped = Math.abs(Math.abs(o.rot[0]) - 180) < 0.01;
  const sec = el('div', { class: 'section' }, el('p', { class: 'hint small', textContent: `${f.size} : ${txt} Le jeu de la pièce s'ajoute à chaque diamètre.${head ? ` La tête est ${flipped ? 'en bas' : 'en haut'} du trou.` : ''}` }));
  if (head) sec.append(el('button', { class: 'ghost-btn', textContent: flipped ? '↕ Mettre la tête en haut' : '↕ Mettre la tête en bas', onclick: () => change((p) => { const t = find(p, o.id); t.rot[0] = flipped ? 0 : 180; }) }));
  return sec;
}

// Filetage : nom « M10 × 1,5 » si c'est une taille courante
function threadName(p) {
  const std = Object.entries(THREAD_SIZES).find(([m, pas]) => +m.slice(1) === p.D && pas === p.P);
  return std ? `${std[0]} × ${fmt(p.P)}` : `Ø${fmt(p.D)} pas ${fmt(p.P)}`;
}

// Filetage : rappel des cotes et tailles courantes en un toucher
function threadHint(o) {
  const f = { ...defaultFields('thread'), ...(o.f || {}) };
  const p = o.p, pr = threadProfile(p.P, f.prof);
  const lead = p.P * (+f.starts || 1);
  const turns = (p.T > 0 ? Math.min(p.T * lead, p.H) : p.H) / lead;
  const sub = o.mode === 'sub';
  const sec = el('div', { class: 'section' }, el('h4', { textContent: 'Tailles courantes (pas ISO)' }));
  const row = el('div', { class: 'thread-sizes' });
  for (const [m, pas] of Object.entries(THREAD_SIZES)) {
    const on = +m.slice(1) === p.D && pas === p.P;
    row.append(el('button', { class: `mini${on ? ' on' : ''}`, textContent: m, onclick: () => change((pj) => { const t = find(pj, o.id); t.p.D = +m.slice(1); t.p.P = pas; if (t.ex) { delete t.ex['p.D']; delete t.ex['p.P']; if (!Object.keys(t.ex).length) delete t.ex; } }) }));
  }
  sec.append(row);
  const txt = `Ø du fond du filet : ${fmt(p.D - 2 * pr.depth)} mm (profondeur ${fmt(pr.depth)} mm). ${fmt(Math.round(turns * 10) / 10)} tours${p.T > 0 ? ' en haut de la forme (tourne-la de 180° pour les avoir en bas)' : ''}.`;
  const tip = sub
    ? ' Taraudage : le jeu de la pièce s\'ajoute au diamètre. Pour une vis imprimée, mets un jeu de 0,3 à 0,4 mm.'
    : ' Pour qu\'une vis imprimée entre dans un taraudage imprimé : même Ø, même pas, même profil, et un jeu de 0,3 à 0,4 mm.';
  sec.append(el('p', { class: 'hint small', textContent: txt + tip + (p.D < 6 && f.prof === 'iso' ? ' En dessous de M6, le filet imprimé est fragile : un trou « taraudé » (Trou de vis) ou un insert tient souvent mieux.' : '') }));
  return sec;
}

// =====================================================================
//  FUSIONNER (v0.7.2) : plusieurs formes qui ajoutent → un seul bloc
// =====================================================================
// Le bloc obtenu est une forme « Fichier » : la matière est exactement la même
// (rien n'est enlevé), mais les formes d'origine sont remplacées par ce bloc.
// ↶ rend les formes d'origine.
function mergeSection(o) {
  const sec = el('div', { class: 'section' }, el('h4', { textContent: 'Fusionner avec d\'autres formes' }));
  if (o.mode !== 'add') return el('div');
  const others = state.project.objects.filter((x) => x.id !== o.id && x.mode === 'add' && !x.tpl);
  if (!others.length) {
    sec.append(el('p', { class: 'hint small', textContent: 'Ajoute une autre forme qui ajoute de la matière : tu pourras alors la fusionner avec celle-ci en un seul bloc.' }));
    return sec;
  }
  state.mergePick = new Set([...(state.mergePick || [])].filter((id) => others.some((x) => x.id === id)));
  for (const x of others) {
    const cb = el('input', { type: 'checkbox', checked: state.mergePick.has(x.id) });
    cb.addEventListener('change', () => { if (cb.checked) state.mergePick.add(x.id); else state.mergePick.delete(x.id); });
    sec.append(el('label', { class: 'check' }, cb, el('span', { textContent: x.name })));
  }
  sec.append(el('button', { class: 'ghost-btn', textContent: '⧉ Fusionner les formes cochées avec celle-ci', onclick: () => mergeShapes(o.id) }));
  sec.append(el('p', { class: 'hint small', textContent: 'Les formes cochées et celle-ci deviennent un seul bloc (même matière, rien n\'est enlevé). Ce bloc ne se règle plus par cotes : ↶ annule pour retrouver les formes d\'origine.' }));
  return sec;
}

async function mergeShapes(mainId) {
  const p = state.project;
  const ids = [mainId, ...(state.mergePick || [])];
  const objs = p.objects.filter((x) => ids.includes(x.id));
  if (objs.length < 2) return toast('Coche au moins une autre forme à fusionner.', true);
  const idx = objs.map((x) => p.objects.indexOf(x));
  const lo = Math.min(...idx), hi = Math.max(...idx);
  const between = p.objects.slice(lo, hi + 1).find((x) => !ids.includes(x.id) && x.mode !== 'add');
  if (between) return toast(`« ${between.name} » (${MODE_LABEL[between.mode]}) est placée entre ces formes dans la liste : monte-la ou descends-la d'abord, sinon le résultat changerait.`, true);
  busy('Fusion en cours…');
  await nextFrame();
  try {
    const shapes = objs.flatMap((x) => expand(x).map(({ obj, cid, mir }) => {
      const { poly } = shapeOf(obj, cid, mir);
      return { mode: 'add', part: 0, pos: poly.pos.slice(), sizes: poly.sizes.slice(), min: poly.min, max: poly.max };
    }));
    const tris = evalShapes(shapes);
    if (!tris.length) throw new Error('La fusion est vide.');
    const main = find(p, mainId);
    const meshId = uid();
    await db.putMesh(meshId, tris);
    const info = registerMesh(meshId, tris);
    const n = p.objects.filter((x) => x.name.startsWith('Bloc')).length + 1;
    const block = {
      id: uid(), type: 'mesh', name: `Bloc ${n}`, mode: 'add', part: main.part || 0, meshId,
      p: { L: info.size[0], l: info.size[1], H: info.size[2] }, pos: info.center.slice(), rot: [0, 0, 0], useJeu: true,
    };
    state.mergePick = new Set();
    change((pj) => {
      const at = Math.max(...pj.objects.map((x, k) => (ids.includes(x.id) ? k : -1)));
      pj.objects = pj.objects.flatMap((x, k) => (k === at ? [block] : ids.includes(x.id) ? [] : [x]));
    });
    select(block.id, true);
    toast(`${objs.length} formes fusionnées en « ${block.name} ». ↶ pour annuler.`);
  } catch (e) {
    toast(`Fusion impossible : ${e.message}`, true);
  } finally {
    busy();
  }
}

// =====================================================================
//  ESQUISSE 2D (v0.8) : dessiner un contour, l'extruder ou le faire tourner
// =====================================================================
const circlePts = (r, n = 32) => Array.from({ length: n }, (_, i) => [round2(r * Math.cos((i / n) * 2 * Math.PI)), round2(r * Math.sin((i / n) * 2 * Math.PI))]);
const SKETCH_PRESETS = {
  extrude: [
    ['Rectangle', [[-20, -10], [20, -10], [20, 10], [-20, 10]]],
    ['Cercle', circlePts(15)],
    ['Triangle', [[-15, -10], [15, -10], [0, 16]]],
    ['Hexagone', circlePts(15, 6)],
    ['Étoile', Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 7 : 16, a = Math.PI / 2 + (i / 10) * 2 * Math.PI; return [round2(r * Math.cos(a)), round2(r * Math.sin(a))]; })],
    ['Forme en L', [[0, 0], [30, 0], [30, 10], [10, 10], [10, 30], [0, 30]]],
    ['Forme en T', [[-20, 0], [20, 0], [20, 10], [5, 10], [5, 30], [-5, 30], [-5, 10], [-20, 10]]],
  ],
  revolve: [
    ['Vase', [[0, 0], [15, 0], [18, 10], [12, 25], [14, 40], [0, 40]]],
    ['Cône', [[0, 0], [15, 0], [0, 25]]],
    ['Bobine', [[0, 0], [20, 0], [20, 3], [8, 3], [8, 22], [20, 22], [20, 25], [0, 25]]],
    ['Coupe', [[0, 0], [10, 0], [10, 3], [25, 25], [22, 25], [7, 5], [0, 5]]],
    ['Anneau', [[10, 0], [16, 0], [16, 6], [10, 6]]],
    ['Perle', [[0, -12], ...circlePts(12, 24).filter(([x]) => x > 0.01).sort((a, b) => Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0])), [0, 12]]],
  ],
};

function sketchSection(o) {
  const f = { ...defaultFields('sketch'), ...(o.f || {}) };
  const revolve = f.op === 'revolve';
  const sec = el('div', { class: 'section' }, el('h4', { textContent: revolve ? 'Profil à faire tourner' : 'Dessin du contour' }));
  sec.append(el('p', { class: 'hint small', textContent: revolve
    ? 'Dessine la moitié du profil, à droite de l\'axe (trait orange, X = 0). X = distance à l\'axe, Y = hauteur. Il tourne autour de l\'axe vertical (vase, bobine, bouton…).'
    : 'Touche le dessin pour ajouter un point (sur un trait : il s\'insère), glisse un point pour le déplacer. Le contour se ferme tout seul. Il est ensuite extrudé (épaisseur ci-dessous).' }));
  const W = 340, Hh = 260;
  const canvas = el('canvas', { class: 'sketch-canvas', width: Math.round(W * (window.devicePixelRatio || 1)), height: Math.round(Hh * (window.devicePixelRatio || 1)), 'aria-label': 'Dessin de l\'esquisse' });
  canvas.style.aspectRatio = `${W} / ${Hh}`;
  const ctx = canvas.getContext('2d');
  let pts = f.pts.map((q) => q.slice());
  let sel = Math.min(state.sketchSel ?? 0, pts.length - 1);
  const snap = state.sketchSnap ?? 1;
  // Zone visible : tous les points + l'origine, avec de la marge
  const view = (() => {
    const xs = [...pts.map((q) => q[0]), 0], ys = [...pts.map((q) => q[1]), 0];
    let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (revolve) { x0 = Math.min(x0, -(x1 - x0) * 0.1); }
    const m = Math.max(x1 - x0, y1 - y0, 10) * 0.18;
    x0 -= m; x1 += m; y0 -= m; y1 += m;
    const scale = Math.min(W / (x1 - x0), Hh / (y1 - y0));
    return { scale, ox: (W - (x1 - x0) * scale) / 2 - x0 * scale, oy: (Hh + (y1 - y0) * scale) / 2 + y0 * scale };
  })();
  const toS = ([x, y]) => [view.ox + x * view.scale, view.oy - y * view.scale];
  const toW = (sx, sy) => [(sx - view.ox) / view.scale, (view.oy - sy) / view.scale];
  const snapV = (v) => (snap > 0 ? Math.round(v / snap) * snap : Math.round(v * 100) / 100);
  const css = () => getComputedStyle(document.documentElement);
  function draw() {
    const dpr = canvas.width / W;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, Hh);
    ctx.fillStyle = '#16181b'; ctx.fillRect(0, 0, W, Hh);
    // grille
    const nice = [0.5, 1, 2, 5, 10, 20, 50, 100, 200];
    const step = nice.find((n) => n * view.scale >= 24) || 500;
    const [wx0, wy1] = toW(0, 0), [wx1, wy0] = toW(W, Hh);
    ctx.lineWidth = 1; ctx.strokeStyle = '#2a2e34'; ctx.fillStyle = '#6c7480'; ctx.font = '10px sans-serif';
    for (let x = Math.ceil(wx0 / step) * step; x <= wx1; x += step) { const [sx] = toS([x, 0]); ctx.beginPath(); ctx.moveTo(sx, 0); ctx.lineTo(sx, Hh); ctx.stroke(); ctx.fillText(String(round2(x)), sx + 2, Hh - 3); }
    for (let y = Math.ceil(wy0 / step) * step; y <= wy1; y += step) { const [, sy] = toS([0, y]); ctx.beginPath(); ctx.moveTo(0, sy); ctx.lineTo(W, sy); ctx.stroke(); ctx.fillText(String(round2(y)), 3, sy - 2); }
    // axes
    const [ax, ay] = toS([0, 0]);
    ctx.strokeStyle = revolve ? '#f28c33' : '#4a515b'; ctx.lineWidth = revolve ? 2 : 1; ctx.setLineDash(revolve ? [6, 4] : []);
    ctx.beginPath(); ctx.moveTo(ax, 0); ctx.lineTo(ax, Hh); ctx.stroke();
    ctx.setLineDash([]); ctx.strokeStyle = '#4a515b'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, ay); ctx.lineTo(W, ay); ctx.stroke();
    // contour
    if (pts.length >= 2) {
      ctx.beginPath();
      pts.forEach((q, i) => { const [sx, sy] = toS(q); if (i) ctx.lineTo(sx, sy); else ctx.moveTo(sx, sy); });
      ctx.closePath();
      let valid = true; try { checkSketch(pts); } catch { valid = false; }
      ctx.fillStyle = valid ? 'rgba(242,140,51,0.28)' : 'rgba(229,83,75,0.25)';
      ctx.fill();
      ctx.strokeStyle = valid ? '#f28c33' : '#e5534b'; ctx.lineWidth = 2; ctx.stroke();
    }
    pts.forEach((q, i) => {
      const [sx, sy] = toS(q);
      ctx.beginPath(); ctx.arc(sx, sy, i === sel ? 9 : 6, 0, Math.PI * 2);
      ctx.fillStyle = i === sel ? '#fff' : '#ffd9b3'; ctx.fill();
      ctx.strokeStyle = '#16181b'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#16181b'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (i === sel) ctx.fillText(String(i + 1), sx, sy + 0.5);
      ctx.textAlign = 'start'; ctx.textBaseline = 'alphabetic';
    });
  }
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * Hh]; };
  function commit(next, keepSel) {
    try { buildShape({ ...o, f: { ...f, pts: next } }, 0, state.meshes); }
    catch (e) { toast(e.message, true); pts = f.pts.map((q) => q.slice()); draw(); return renderDims(); }
    state.sketchSel = keepSel;
    change((p) => { const t = find(p, o.id); t.f = { ...defaultFields('sketch'), ...(t.f || {}), pts: next.map((q) => [round2(q[0]), round2(q[1])]) }; });
  }
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const [sx, sy] = local(e);
    // 1) un point proche ?
    let best = -1, bd = 24;
    pts.forEach((q, i) => { const [px, py] = toS(q); const d = Math.hypot(px - sx, py - sy); if (d < bd) { bd = d; best = i; } });
    if (best < 0) {
      // 2) un trait proche : on insère un point dessus ; sinon on ajoute à la fin
      let bi = -1, bdist = 16, bp = null;
      for (let i = 0; i < pts.length; i++) {
        const A = toS(pts[i]), B = toS(pts[(i + 1) % pts.length]);
        const dx = B[0] - A[0], dy = B[1] - A[1], l2 = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((sx - A[0]) * dx + (sy - A[1]) * dy) / l2));
        const d = Math.hypot(A[0] + t * dx - sx, A[1] + t * dy - sy);
        if (d < bdist) { bdist = d; bi = i; bp = [A[0] + t * dx, A[1] + t * dy]; }
      }
      const w = toW(...(bp || [sx, sy]));
      const np = [snapV(w[0]), snapV(w[1])];
      if (revolve && np[0] < 0) np[0] = 0;
      if (bi >= 0) { pts.splice(bi + 1, 0, np); best = bi + 1; } else { pts.push(np); best = pts.length - 1; }
      drag = { i: best, moved: true };
    } else drag = { i: best, moved: false };
    sel = best;
    draw();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [sx, sy] = local(e);
    const w = toW(sx, sy);
    let x = snapV(w[0]), y = snapV(w[1]);
    if (revolve && x < 0) x = 0;
    if (x !== pts[drag.i][0] || y !== pts[drag.i][1]) { pts[drag.i] = [x, y]; drag.moved = true; draw(); }
  });
  const end = () => { if (!drag) return; const d = drag; drag = null; if (d.moved) commit(pts, d.i); else { state.sketchSel = d.i; renderDims(); } };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', () => { drag = null; pts = f.pts.map((q) => q.slice()); draw(); });
  sec.append(canvas);
  draw();

  // Point choisi : X / Y précis, précédent / suivant, supprimer
  const q = pts[sel];
  const nav = el('div', { class: 'btn-row' },
    el('button', { textContent: '◀ Point précédent', onclick: () => { state.sketchSel = (sel + pts.length - 1) % pts.length; renderDims(); } }),
    el('button', { textContent: 'Point suivant ▶', onclick: () => { state.sketchSel = (sel + 1) % pts.length; renderDims(); } }));
  sec.append(el('p', { class: 'hint small', textContent: `Point ${sel + 1} sur ${pts.length}` }), nav);
  const setCoord = (axis) => (v) => { if (revolve && axis === 0 && v < 0) return toast('Révolution : X doit rester ≥ 0.', true); const next = pts.map((r) => r.slice()); next[sel][axis] = v; commit(next, sel); };
  sec.append(numRow('X' + (revolve ? ' (distance à l\'axe)' : ''), q[0], 'mm', 1, setCoord(0)), numRow('Y' + (revolve ? ' (hauteur)' : ''), q[1], 'mm', 1, setCoord(1)));
  sec.append(el('div', { class: 'btn-row' },
    el('button', { class: 'danger', textContent: '🗑 Supprimer ce point', onclick: () => { if (pts.length <= 3) return toast('Il faut au moins 3 points.', true); const next = pts.filter((_, i) => i !== sel); commit(next, Math.max(0, sel - 1)); } }),
    el('button', { textContent: 'Centrer le dessin', onclick: () => {
      const xs = pts.map((r) => r[0]), ys = pts.map((r) => r[1]);
      const cx = revolve ? 0 : (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      commit(pts.map(([x, y]) => [round2(x - cx), round2(y - (revolve ? Math.min(...ys) : cy))]), sel);
    } })));
  sec.append(fieldRow('Aimant (les points se calent sur la grille)', 'select', String(snap), [['0', 'Libre (0,01 mm)'], ['0.5', '0,5 mm'], ['1', '1 mm'], ['2', '2 mm'], ['5', '5 mm']], (v) => { state.sketchSnap = +v; renderDims(); }));
  // Formes toutes prêtes
  sec.append(el('h4', { textContent: revolve ? 'Profils prêts' : 'Formes prêtes' }));
  const row = el('div', { class: 'thread-sizes' });
  for (const [name, preset] of SKETCH_PRESETS[revolve ? 'revolve' : 'extrude']) {
    row.append(el('button', { class: 'mini', textContent: name, onclick: () => commit(preset.map((r) => r.slice()), 0) }));
  }
  sec.append(row);
  sec.append(el('p', { class: 'hint small', textContent: 'Le jeu de la pièce n\'est pas ajouté aux esquisses : si tu creuses avec une esquisse, agrandis le dessin toi-même de 0,2 mm.' }));
  return sec;
}

// =====================================================================
//  ARÊTES CHOISIES (v0.8) : chanfrein ou congé sur les arêtes qu'on touche (pavé)
// =====================================================================
function edgesSection(o) {
  const ed = o.edges || { k: [], s: 2, kind: 'chamfer' };
  const sec = el('div', { class: 'section' }, el('h4', { textContent: 'Arêtes choisies (chanfrein / congé)' }));
  const blocked = (o.p.r || 0) > 0 || (o.p.c || 0) > 0 || (o.p.cb || 0) > 0;
  const apply = (next) => {
    const cand = { ...o, edges: next };
    if (next.k.length) { try { buildShape(cand, 0, state.meshes); } catch (e) { toast(e.message, true); return renderDims(); } }
    change((p) => { const t = find(p, o.id); if (next.k.length) t.edges = next; else delete t.edges; });
  };
  if (blocked) {
    sec.append(el('p', { class: 'hint small', textContent: 'Pour choisir des arêtes une par une, mets d\'abord « Arrondi des angles » et les bords du dessus / dessous à 0 (ou garde-les et n\'utilise pas cette section).' }));
    if (!ed.k.length) return sec;
  }
  sec.append(fieldRow('Type', 'select', ed.kind || 'chamfer', [['chamfer', 'Chanfrein (biseau)'], ['fillet', 'Congé (arrondi)']], (v) => apply({ ...ed, kind: v })));
  sec.append(numRow('Taille', ed.s || 2, 'mm', 0.5, (v) => (v > 0 && v < 1000 ? apply({ ...ed, s: round2(v) }) : toast('Taille invalide.', true))));
  const toggle = (key) => () => apply({ ...ed, s: ed.s || 2, kind: ed.kind || 'chamfer', k: ed.k.includes(key) ? ed.k.filter((x) => x !== key) : [...ed.k, key] });
  const group = (title, from) => {
    const row = el('div', { class: 'edge-row' }, el('b', { textContent: title }));
    for (const [key, label] of EDGE_LIST.slice(from, from + 4)) {
      row.append(el('button', { class: `edge-btn${ed.k.includes(key) ? ' on' : ''}`, textContent: label.split(' · ')[1], 'aria-pressed': ed.k.includes(key), onclick: toggle(key) }));
    }
    return row;
  };
  sec.append(group('Dessus', 0), group('Dessous', 4), group('Verticales', 8));
  sec.append(el('div', { class: 'btn-row' },
    el('button', { textContent: 'Tout cocher', onclick: () => apply({ ...ed, s: ed.s || 2, kind: ed.kind || 'chamfer', k: EDGE_LIST.map(([k]) => k) }) }),
    el('button', { textContent: 'Aucune', onclick: () => apply({ ...ed, k: [] }) })));
  sec.append(el('p', { class: 'hint small', textContent: 'Touche les arêtes à traiter. « Avant » = côté Y−, « arrière » = côté Y+, « gauche » = X−, « droite » = X+. Le chanfrein est un biseau à 45°, le congé un arrondi. Si la taille est trop grande, elle est refusée.' }));
  return sec;
}

// =====================================================================
//  COQUE CREUSE (v0.8) : vider une forme de base avec une épaisseur de paroi
// =====================================================================
function shellSection(o) {
  const sh = o.shell || { t: 0, open: 'none' };
  const sec = el('div', { class: 'section' }, el('h4', { textContent: 'Coque creuse' }));
  const apply = (t, open) => {
    const cand = { ...o, shell: { t, open } };
    if (t > 0) { try { buildShape(cand, 0, state.meshes); } catch (e) { toast(e.message, true); return renderDims(); } }
    change((p) => { const x = find(p, o.id); if (t > 0) x.shell = { t, open }; else delete x.shell; });
  };
  sec.append(numRow('Épaisseur de paroi (0 = pleine)', sh.t || 0, 'mm', 0.4, (v) => (v < 0 || v > 500 ? toast('Épaisseur invalide.', true) : apply(round2(v), sh.open || 'none'))));
  if (o.type !== 'sphere') {
    sec.append(fieldRow('Ouverture', 'select', sh.open || 'none', [['none', 'Fermée (cavité fermée)'], ['top', 'Ouverte dessus (boîte, pot)'], ['bottom', 'Ouverte dessous (cloche)']], (v) => (sh.t > 0 ? apply(sh.t, v) : toast('Choisis d\'abord une épaisseur de paroi.', true))));
  }
  sec.append(el('p', { class: 'hint small', textContent: `Vide la forme : la paroi garde l'épaisseur choisie (ex. 1,6 mm = 4 passes de buse 0,4). Une cavité fermée emprisonne de l'air : la plupart des trancheurs l'impriment sans souci, mais mieux vaut ouvrir un côté pour pouvoir vider la résine ou la poudre. Disponible pour pavé, cylindre plein, cône, sphère et prisme ; sur un cône la paroi est mesurée à l'horizontale.` }));
  return sec;
}

// =====================================================================
//  DÉCOUPE EN DEUX (v0.8) : voir cut.js
// =====================================================================
function cutOptions() {
  const axis = +$('#cut-axis').value;
  const num = (id) => parseNum($(id).value);
  const at = num('#cut-at'), D = num('#cut-d'), depth = num('#cut-depth');
  if (!Number.isFinite(at)) throw new Error('Position de la coupe invalide.');
  if (!(D >= 1 && D <= 50)) throw new Error('Ø des plots : entre 1 et 50 mm.');
  if (!(depth >= 1 && depth <= 100)) throw new Error('Longueur des plots : entre 1 et 100 mm.');
  return { axis, at, pins: +$('#cut-pins').value, D, depth, jeu: state.project.jeu, flat: $('#cut-flat').checked };
}

// Position de coupe proposée : le milieu de la pièce sur l'axe choisi
function cutDefaultAt() {
  const b = state.resultBox;
  if (!b) return;
  const a = +$('#cut-axis').value;
  $('#cut-at').value = fmt((b.min[a] + b.max[a]) / 2);
}

async function doCut(kind) {
  if (!state.result.length) return toast('La pièce est vide : rien à couper.', true);
  let opts;
  try { opts = cutOptions(); } catch (e) { return toast(e.message, true); }
  busy('Découpe en cours…');
  await nextFrame();
  try {
    const r = cutPiece(state.parts.map((p) => ({ part: p.part, tris: p.tris })), opts);
    $('#cut-info').textContent = `${r.pins} plot${r.pins > 1 ? 's' : ''} posé${r.pins > 1 ? 's' : ''}. ${r.warnings.join(' ')}`;
    if (kind === 'preview') {
      const meshes = r.halves.flatMap((h) => h.parts.map((p) => ({ tris: p.tris, color: partColor(p.part) })));
      const all = new Float32Array(meshes.reduce((s, m) => s + m.tris.length, 0));
      let o = 0;
      for (const m of meshes) { all.set(m.tris, o); o += m.tris.length; }
      viewer.setMeshes(meshes, bounds(all));
      viewer.frame();
      state.cutPreview = true;
      $('#overlay-warn').hidden = false;
      $('#overlay-warn').textContent = 'Aperçu de la découpe';
      toast('Aperçu de la découpe. Change d\'onglet pour revenir à la pièce.');
      return;
    }
    const name = safeFileName($('#export-name').value || state.project.name);
    let blob;
    busy('Préparation du fichier…');
    const flat = r.halves.flatMap((h) => h.parts);
    const hh = await healTris(flat.map((p) => p.tris));
    flat.forEach((p, i) => { p.tris = hh.arrays[i]; });
    r.warnings = hh.open ? [...r.warnings, OPEN_WARN.trim()] : r.warnings;
    if (kind === 'stl') {
      const tris = r.halves.flatMap((h) => h.parts.map((p) => p.tris));
      const all = new Float32Array(tris.reduce((s, t) => s + t.length, 0));
      let o = 0;
      for (const t of tris) { all.set(t, o); o += t.length; }
      blob = writeSTL(all, name);
    } else {
      blob = write3MF(r.halves.flatMap((h) => h.parts.map((p) => ({ name: `${h.name} · ${partName(p.part)}${p.body ? ` (${p.body})` : ''}`, tris: p.tris, color: partHex(p.part) }))), name);
    }
    download(blob, `${name}-decoupe.${kind}`);
    toast(`${name}-decoupe.${kind} enregistré dans Téléchargements.${r.warnings.length ? ` ${r.warnings[0]}` : ''}`);
  } catch (e) {
    toast(`Découpe impossible : ${e.message}`, true);
  } finally {
    busy();
  }
}

// =====================================================================
//  ALIGNEMENT (v0.7) : caler une forme par rapport à une autre
// =====================================================================
// Boîte (min / max) d'une forme avec sa rotation, sans le jeu ni la répétition
function boxOf(o) {
  const p = buildShape({ ...o, mode: 'add' }, 0, state.meshes);
  return { min: p.min, max: p.max };
}

// Les 5 façons d'aligner sur un axe. « mine » = ma boîte, « ref » = la référence.
//  start  : mon début = son début       center : centre sur centre      end : ma fin = sa fin
//  before : je me mets avant (ma fin touche son début)    after : après (mon début touche sa fin)
const ALIGN_AXES = [['X', 0, 'gauche', 'droite'], ['Y', 1, 'arrière', 'avant'], ['Z', 2, 'bas', 'haut']];
function alignDelta(mine, ref, a, how) {
  switch (how) {
    case 'start': return ref.min[a] - mine.min[a];
    case 'end': return ref.max[a] - mine.max[a];
    case 'center': return (ref.min[a] + ref.max[a]) / 2 - (mine.min[a] + mine.max[a]) / 2;
    case 'before': return ref.min[a] - mine.max[a];
    default: return ref.max[a] - mine.min[a]; // after
  }
}

function alignSection(o) {
  const sec = el('div', { class: 'section' }, el('h4', { textContent: 'Aligner sur une autre forme' }));
  const others = state.project.objects.filter((x) => x.id !== o.id && !x.tpl);
  const refs = [['piece', 'Toute la pièce'], ...others.map((x) => [x.id, x.name])];
  if (!others.length && !state.resultBox) return el('div');
  if (!state.alignRef || !refs.some(([id]) => id === state.alignRef)) state.alignRef = refs[others.length ? 1 : 0][0];
  sec.append(fieldRow('Aligner par rapport à', 'select', state.alignRef, refs, (v) => { state.alignRef = v; renderDims(); }));
  const apply = (a, how) => {
    let ref;
    if (state.alignRef === 'piece') { const b = state.resultBox; if (!b) return toast('La pièce est vide.', true); ref = { min: b.min, max: b.max }; }
    else { const r = find(state.project, state.alignRef); if (!r) return; try { ref = boxOf(r); } catch (e) { return toast(e.message, true); } }
    let mine;
    try { mine = boxOf(o); } catch (e) { return toast(e.message, true); }
    const d = alignDelta(mine, ref, a, how);
    change((p) => { const t = find(p, o.id); t.pos[a] = round2(t.pos[a] + d); if (t.ex) { delete t.ex[`pos.${a}`]; if (!Object.keys(t.ex).length) delete t.ex; } });
  };
  for (const [ax, a, lo, hi] of ALIGN_AXES) {
    sec.append(el('div', { class: 'align-row' }, el('b', { textContent: ax }),
      el('button', { textContent: `Début (${lo})`, onclick: () => apply(a, 'start') }),
      el('button', { textContent: 'Centre', onclick: () => apply(a, 'center') }),
      el('button', { textContent: `Fin (${hi})`, onclick: () => apply(a, 'end') })));
    sec.append(el('div', { class: 'align-row' }, el('b', { textContent: '' }),
      el('button', { textContent: `Juste ${a === 2 ? 'sous' : `côté ${lo}`}`, onclick: () => apply(a, 'before') }),
      el('button', { textContent: `Juste ${a === 2 ? 'dessus' : `côté ${hi}`}`, onclick: () => apply(a, 'after') })));
  }
  sec.append(el('p', { class: 'hint small', textContent: 'Début / Centre / Fin : cale la forme sur la même ligne que l\'autre. « Juste … » : la pose contre l\'autre forme, sans jour ni chevauchement (ex. Z « juste dessus » = posée sur l\'autre). Seul l\'axe choisi bouge ; ↶ pour annuler.' }));
  return sec;
}

// =====================================================================
//  GROUPES (v0.7) : plusieurs formes qui se déplacent / tournent / se copient ensemble
// =====================================================================
// Un groupe = les formes qui portent le même nom de groupe (o.group).
const groupMembers = (p, name) => p.objects.filter((x) => name && x.group === name && !x.tpl);

function groupBox(members) {
  const b = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  for (const m of members) {
    const x = boxOf(m);
    for (let k = 0; k < 3; k++) { b.min[k] = Math.min(b.min[k], x.min[k]); b.max[k] = Math.max(b.max[k], x.max[k]); }
  }
  return b;
}

function dropFormulas(t, keys) {
  if (!t.ex) return;
  for (const k of keys) delete t.ex[k];
  if (!Object.keys(t.ex).length) delete t.ex;
}

function groupSection(o) {
  const sec = el('div', { class: 'section' }, el('h4', { textContent: 'Groupe' }));
  const names = [...new Set(state.project.objects.filter((x) => x.group).map((x) => x.group))];
  const input = el('input', { value: o.group || '', placeholder: 'Nom du groupe (vide = aucun)', 'aria-label': 'Nom du groupe' });
  input.setAttribute('list', 'group-names');
  const dl = el('datalist', { id: 'group-names' }, ...names.map((n) => el('option', { value: n })));
  input.addEventListener('change', () => change((p) => { const t = find(p, o.id); const v = input.value.trim(); if (v) t.group = v; else delete t.group; }));
  sec.append(input, dl);
  const members = groupMembers(state.project, o.group);
  if (!o.group) {
    sec.append(el('p', { class: 'hint small', textContent: 'Donne le même nom de groupe à plusieurs formes (ex. « Pied ») : tu pourras alors les déplacer, les tourner, les copier ou les supprimer ensemble.' }));
    return sec;
  }
  sec.append(el('p', { class: 'hint small', textContent: `Groupe « ${o.group} » : ${members.length} forme${members.length > 1 ? 's' : ''} (${members.map((m) => m.name).join(', ')}).` }));
  sec.append(el('button', { class: 'ghost-btn', textContent: '★ Enregistrer ce groupe dans « Mes outils »', onclick: () => saveMyTool(o.group) }));
  // Déplacer
  const d = [0, 0, 0];
  const row = el('div', { class: 'align-row group-move' });
  ['X', 'Y', 'Z'].forEach((ax, i) => {
    const inp = el('input', { type: 'text', inputMode: 'decimal', value: '0', 'aria-label': `Décalage ${ax}` });
    inp.addEventListener('change', () => { const v = parseFloat(inp.value.replace(',', '.')); d[i] = Number.isFinite(v) ? v : 0; inp.value = fmt(d[i]); });
    row.append(el('label', { class: 'mini-field' }, el('span', { textContent: ax }), inp));
  });
  sec.append(row);
  sec.append(el('button', { class: 'ghost-btn', textContent: 'Déplacer le groupe de ce décalage (mm)', onclick: () => {
    if (!d.some((v) => v)) return toast('Tape un décalage en X, Y ou Z (Entrée), puis touche ce bouton.', true);
    change((p) => { for (const m of groupMembers(p, o.group)) { for (let i = 0; i < 3; i++) m.pos[i] = round2(m.pos[i] + d[i]); dropFormulas(m, ['pos.0', 'pos.1', 'pos.2']); } });
  } }));
  // Tourner
  const turn = (deg) => () => {
    const ms = groupMembers(state.project, o.group);
    if (ms.some((m) => (m.rep && m.rep.type !== 'none') || (m.sym && Object.keys(m.sym).length))) return toast('Un groupe avec une répétition ou une symétrie ne peut pas être tourné (les copies ne suivraient pas).', true);
    let b; try { b = groupBox(ms); } catch (e) { return toast(e.message, true); }
    const cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2, a = (deg * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
    change((p) => {
      for (const m of groupMembers(p, o.group)) {
        const x = m.pos[0] - cx, y = m.pos[1] - cy;
        m.pos[0] = round2(cx + x * c - y * sn); m.pos[1] = round2(cy + x * sn + y * c);
        m.rot[2] = normAngle(m.rot[2] + deg); // Rz(deg) · Rz · Ry · Rx = Rz(rz + deg) · Ry · Rx
        dropFormulas(m, ['pos.0', 'pos.1', 'rot.2']);
      }
    });
  };
  sec.append(el('div', { class: 'btn-row' },
    el('button', { textContent: '⟲ Tourner de 90°', onclick: turn(90) }),
    el('button', { textContent: '⟳ Tourner de −90°', onclick: turn(-90) })));
  // Copier / supprimer
  sec.append(el('div', { class: 'btn-row' },
    el('button', { textContent: 'Dupliquer le groupe', onclick: () => {
      const ms = groupMembers(state.project, o.group);
      let b; try { b = groupBox(ms); } catch (e) { return toast(e.message, true); }
      const shift = round2(b.max[0] - b.min[0] + 5), name = `${o.group} (copie)`;
      const copies = ms.map((m) => { const c = JSON.parse(JSON.stringify(m)); c.id = uid(); c.group = name; c.pos[0] = round2(c.pos[0] + shift); dropFormulas(c, ['pos.0']); return c; });
      change((p) => p.objects.push(...copies));
      select(copies[0].id);
    } }),
    el('button', { class: 'danger', textContent: 'Supprimer le groupe', onclick: () => {
      if (!confirm(`Supprimer les ${members.length} formes du groupe « ${o.group} » ?`)) return;
      change((p) => { p.objects = p.objects.filter((x) => x.group !== o.group || x.tpl); });
      state.selected = null; renderObjList(); renderDims(); updateGhost(); selectTab('tools');
    } })));
  return sec;
}

// =====================================================================
//  CALCUL DE LA PIÈCE (en arrière-plan)
// =====================================================================
let worker = null;
let reqId = 0;
let computeTimer = null;
let calcShown = null;

function startWorker() {
  try {
    worker = new Worker('./csg-worker.js', { type: 'module' });
    worker.onmessage = (e) => onResult(e.data);
    worker.onerror = (e) => {
      console.warn('Calcul en arrière-plan indisponible', e);
      worker = null;
      // Les exports en attente ne doivent pas rester bloqués sur « Patiente… »
      for (const w of unionWaiters.values()) w.reject(new Error('le calcul s\'est arrêté, réessaie'));
      unionWaiters.clear();
      scheduleCompute();
    };
  } catch { worker = null; }
}

function scheduleCompute() {
  clearTimeout(computeTimer);
  computeTimer = setTimeout(compute, 40);
}

async function compute() {
  const p = state.project;
  if (!p) return;
  const id = ++reqId;
  let shapes;
  try {
    // On envoie des copies (le worker « reçoit » les données, elles quittent l'appli)
    shapes = p.objects.flatMap((o) => expand(o).map(({ obj, cid, mir }) => {
      const { poly } = shapeOf(obj, cid, mir);
      return { mode: o.mode, grp: o.id, part: o.part || 0, body: o.body, pos: poly.pos.slice(), sizes: poly.sizes.slice(), min: poly.min, max: poly.max };
    }));
  } catch (e) {
    return toast(e.message, true);
  }
  state.lastShapes = shapes.map((s) => ({ ...s, pos: s.pos.slice(), sizes: s.sizes.slice() })); // copie pour l'export STL
  clearTimeout(calcShown);
  calcShown = setTimeout(() => ($('#overlay-calc').hidden = false), 150);
  if (worker) {
    worker.postMessage({ id, shapes }, shapes.flatMap((s) => [s.pos.buffer, s.sizes.buffer]));
  } else {
    // Secours : calcul direct (l'écran peut se figer un instant)
    const { evaluateParts } = await import('./csg-eval.js');
    try { onResult({ id, parts: evaluateParts(shapes) }); } catch (e) { onResult({ id, error: e.message }); }
  }
}

// Calcul « tout fusionné en un bloc » (export STL), à la demande
const unionWaiters = new Map();
function computeUnion() {
  const shapes = state.lastShapes.map((s) => ({ ...s, pos: s.pos.slice(), sizes: s.sizes.slice() }));
  if (state.parts.length <= 1) return healTris([state.result]).then((r) => { state.lastOpen = r.open; return r.arrays[0]; });
  const id = `u${++reqId}`;
  if (!worker) return import('./csg-eval.js').then((m) => m.evaluate(shapes, true));
  return new Promise((resolve, reject) => {
    unionWaiters.set(id, { resolve, reject });
    worker.postMessage({ id, shapes, kind: 'union' }, shapes.flatMap((s) => [s.pos.buffer, s.sizes.buffer]));
  });
}

// Réparation d'étanchéité (arêtes ouvertes vues par les slicers), seulement à l'export :
// sur un gros maillage c'est long, donc dans le worker, avec avancement.
// tabs : liste de Float32Array → { arrays, open } (open = 0 : étanche)
async function healTris(tabs) {
  const copies = tabs.map((t) => Float32Array.from(t));
  if (!worker) {
    const { healReport } = await import('./repair.js');
    const rs = copies.map((t) => healReport(t));
    return { arrays: rs.map((r) => r.tris), open: rs.reduce((s, r) => s + r.open, 0) };
  }
  const id = `h${++reqId}`;
  return new Promise((resolve, reject) => {
    unionWaiters.set(id, { resolve, reject });
    worker.postMessage({ id, kind: 'heal', arrays: copies }, copies.map((c) => c.buffer));
  });
}
const OPEN_WARN = ' Quelques arêtes restent à réparer : si ton trancheur les signale, utilise sa réparation.';

function onResult({ id, parts, tris: unionTris, healed, open, progress, error }) {
  if (progress) { if (!$('#busy').hidden) busy(progress); return; } // l'avancement ne s'affiche que pendant un export
  if (unionWaiters.has(id)) {
    const w = unionWaiters.get(id);
    unionWaiters.delete(id);
    if (error) return w.reject(new Error(error));
    return w.resolve(healed ? { arrays: healed, open } : unionTris);
  }
  if (id !== reqId) return; // un calcul plus récent est en route : on ignore celui-ci
  clearTimeout(calcShown);
  $('#overlay-calc').hidden = true;
  if (error) return toast(`Calcul impossible : ${error}`, true);
  state.parts = parts.filter((p) => p.tris.length);
  // Tous les triangles ensemble (pour mesurer, le volume…)
  const total = state.parts.reduce((s, p) => s + p.tris.length, 0);
  const tris = new Float32Array(total);
  let o = 0;
  for (const p of state.parts) { tris.set(p.tris, o); o += p.tris.length; }
  state.result = tris;
  const b = bounds(tris);
  state.resultBox = tris.length ? b : null;
  viewer.setMeshes(state.parts.map((p) => ({ tris: p.tris, color: partColor(p.part) })), b);
  if (state.xray) updateHiddenShapes();
  if (state.section) applySection();

  const plate = state.settings.plate;
  let warn = '';
  if (!tris.length) warn = 'Pièce vide';
  else if (b.min[2] < -0.01) warn = 'Sous le plateau';
  else if (b.min[0] < -plate[0] / 2 - 0.01 || b.max[0] > plate[0] / 2 + 0.01 || b.min[1] < -plate[1] / 2 - 0.01 || b.max[1] > plate[1] / 2 + 0.01 || b.max[2] > plate[2] + 0.01)
    warn = 'Dépasse du plateau';
  viewer.setTint(warn ? COLOR_BAD : null);
  $('#overlay-warn').hidden = !warn;
  $('#overlay-warn').textContent = warn;
  $('#overlay-dims').textContent = tris.length ? `${fmt(b.size[0])} × ${fmt(b.size[1])} × ${fmt(b.size[2])} mm` : '—';
  if (state.frameNext) { viewer.frame(); state.frameNext = false; }
  renderInfos();
  state.project.size = tris.length ? b.size : null;
  saveSoon();
}

function renderInfos() {
  const box = $('#infos');
  box.replaceChildren();
  const vol = volume(state.result) / 1000;
  const rows = [
    ['Taille de la pièce', state.resultBox ? state.resultBox.size.map(fmt).join(' × ') + ' mm' : '—'],
    ['Volume (pièce pleine)', `${fmt(vol)} cm³`],
    ['Triangles', fmt(state.result.length / 9)],
  ];
  if (state.parts.length > 1) rows.push(['Couleurs', state.parts.map((p) => partName(p.part)).join(', ')]);
  for (const [k, v] of rows) box.append(el('span', { textContent: k }), el('b', { textContent: v }));
}

// Enregistrement automatique, 0,6 s après le dernier changement
function saveSoon() {
  clearTimeout(saveSoon.timer);
  saveSoon.timer = setTimeout(async () => {
    const p = state.project;
    if (!p) return;
    p.thumb = viewer.thumbnail();
    try { await db.saveProject(p); } catch (e) { toast(`Enregistrement impossible : ${e.message}`, true); }
  }, 600);
}

// =====================================================================
//  LISTE DES FORMES (onglet Mallette)
// =====================================================================
function describe(o) {
  const p = o.p;
  switch (o.type) {
    case 'box': return `${fmt(p.L)} × ${fmt(p.l)} × ${fmt(p.H)}${p.r > 0 ? ` · arrondi ${fmt(p.r)}` : ''}`;
    case 'cyl': return `Ø${fmt(p.D)} × ${fmt(p.H)}${p.Di > 0 ? ` · tube Ø${fmt(p.Di)}` : ''}`;
    case 'cone': return `Ø${fmt(p.D1)} → Ø${fmt(p.D2)} × ${fmt(p.H)}`;
    case 'sphere': return `Ø${fmt(p.D)}`;
    case 'mesh': return `${fmt(p.L)} × ${fmt(p.l)} × ${fmt(p.H)}`;
    case 'text': return `« ${(o.f?.txt || '').replace(/\n/g, ' ')} » · ${fmt(p.S)} mm`;
    case 'plate': return `${fmt(p.L)} × ${fmt(p.l)} × ${fmt(p.H)}${p.fw > 0 ? ' · cadre' : ''}${p.wave > 0 ? ' · vagues' : ''}`;
    case 'prism': { const f = { ...defaultFields('prism'), ...(o.f || {}) }; return `${f.n} côtés · ${fmt(p.S)} ${f.meas === 'corners' ? 'sur angles' : 'sur plats'} × ${fmt(p.H)}${p.Di > 0 ? ` · trou Ø${fmt(p.Di)}` : ''}`; }
    case 'screw': { const f = { ...defaultFields('screw'), ...(o.f || {}) }; return `${f.size} ${SCREW_KINDS[f.kind] || ''} · prof. ${fmt(p.H)}`; }
    case 'sketch': { const f = { ...defaultFields('sketch'), ...(o.f || {}) }; return f.op === 'revolve' ? `révolution ${fmt(p.A)}° · ${f.pts.length} points` : `extrusion ${fmt(p.H)} mm · ${f.pts.length} points`; }
    case 'thread': { const f = { ...defaultFields('thread'), ...(o.f || {}) }; return `${threadName(p)} × ${fmt(p.H)}${f.prof === 'trap' ? ' · trapèze' : ''}${+f.starts > 1 ? ` · ${f.starts} filets` : ''}${f.hand === 'left' ? ' · à gauche' : ''}${p.Di > 0 && o.mode !== 'sub' ? ` · creux Ø${fmt(p.Di)}` : ''}`; }
    default: return '';
  }
}

const SCREW_KINDS = { passage: 'passage', fraise: 'fraisé', lame: 'lamé', ecrou: 'écrou', insert: 'insert', taraude: 'taraudé' };
const MODE_LABEL = { add: 'ajoute', sub: 'creuse', int: 'commun' };

function renderObjList() {
  const ol = $('#obj-list');
  ol.replaceChildren();
  const objs = state.project.objects;
  if (!objs.length) ol.append(el('p', { class: 'hint', textContent: 'Aucune forme. Choisis-en une dans la mallette ci-dessus.' }));
  let seenAdd = false;
  objs.forEach((o, i) => {
    const sel = o.id === state.selected;
    // Une forme « creuse » placée avant toute forme « ajoute » n'a rien à creuser
    const useless = o.mode === 'sub' && !seenAdd;
    if (o.mode === 'add') seenAdd = true;
    const arete = o.edges && o.edges.k && o.edges.k.length ? ` · ${o.edges.kind === 'fillet' ? 'congés' : 'chanfreins'} ×${o.edges.k.length}` : '';
    const coque = o.shell && o.shell.t > 0 ? ` · coque ${fmt(o.shell.t)}` : '';
    const copies = (o.rep && o.rep.type !== 'none') || (o.sym && Object.keys(o.sym).length) ? ` · ×${expand(o).length}` : '';
    const li = el('li', { class: `obj ${o.mode}${sel ? ' sel' : ''}`, onclick: () => select(o.id) },
      objIcon(o, el('span', { class: 'ic', textContent: o.mode === 'sub' && o.type === 'cyl' ? '⊙' : SHAPES[o.type].icon, style: o.mode === 'add' ? `color:${partHex(o.part || 0)}` : '' })),
      el('div', { class: 'txt' }, el('b', { textContent: o.name }), el('span', { textContent: describe(o) + arete + coque + copies + (o.group ? ` · ▣ ${o.group}` : '') })),
      el('span', { class: `badge${useless ? ' warn' : ''}`, textContent: useless ? '⚠ ne creuse rien' : MODE_LABEL[o.mode] }));
    if (useless && sel) li.title = 'Elle est avant toute forme « ajoute » : descends-la dans la liste.';
    if (sel) {
      const move = (d) => (e) => {
        e.stopPropagation();
        change((p) => { const j = i + d; [p.objects[i], p.objects[j]] = [p.objects[j], p.objects[i]]; });
      };
      if (o.tpl) li.append(el('span', { class: 'badge', textContent: 'modèle' }));
      else if (i > 0) li.append(el('button', { class: 'mv', textContent: '↑', 'aria-label': 'Monter', onclick: move(-1) }));
      if (!o.tpl && i < objs.length - 1) li.append(el('button', { class: 'mv', textContent: '↓', 'aria-label': 'Descendre', onclick: move(1) }));
      li.append(el('button', { class: 'mv', textContent: '✎', 'aria-label': 'Modifier les cotes', onclick: (e) => { e.stopPropagation(); selectTab('dims'); } }));
    }
    ol.append(li);
  });
}

// =====================================================================
//  TABLEAU DES COTES (onglet Cotes)
// =====================================================================
// Une ligne : libellé, [−] valeur [+], unité
// formula : la formule actuelle (ou rien) ; onFormula : appelée si on tape « =… »
function numRow(label, value, unit, step, onSet, formula = null, onFormula = null) {
  const input = el('input', { inputmode: onFormula ? 'text' : 'decimal', value: formula || fmt(value), class: formula ? 'formula' : '' });
  const commit = (v) => { if (Number.isFinite(v)) onSet(v); else input.value = formula || fmt(value); };
  input.addEventListener('change', () => {
    const txt = input.value.trim();
    if (onFormula && txt.startsWith('=')) {
      try {
        evalFormula(txt, varTable(state.project)); // vérifie avant d'enregistrer
        onFormula(txt);
      } catch (e) { toast(`Formule : ${e.message}`, true); input.value = formula || fmt(value); }
      return;
    }
    commit(parseNum(txt));
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  input.addEventListener('focus', () => input.select());
  const btn = (txt, d) => el('button', { textContent: txt, onclick: () => commit(round2(value + d * step)) });
  return el('div', { class: 'row-line' }, el('span', { textContent: label }),
    el('div', { class: 'num' }, btn('−', -1), input, btn('+', 1)), el('span', { class: 'unit', textContent: unit }));
}

const MIN_ZERO = new Set(['G', 'r', 'Di', 'D2', 'c', 'cb', 'fw', 'wave', 'Hh', 'T']); // cotes qui peuvent valoir 0

// Une cote de dimension est-elle possible ? Renvoie un message d'erreur, ou null.
// (Sert pour les cotes tapées, celles calculées par formule et les modèles.)
function checkDim(o, k, v) {
  const label = (SHAPES[o.type]?.params.find((d) => d[0] === k) || [k, k])[1];
  if (!Number.isFinite(v)) return `${label} : valeur invalide`;
  if (v < 0 || (v === 0 && !MIN_ZERO.has(k))) return `${label} doit être plus grande que 0`;
  if (v > 5000) return `${label} : cote trop grande`;
  return null;
}

function renderDims() {
  renderDimsBody();
  const o = selected();
  if (o && !o.tpl) { addHelp($('#dims-form'), o.type); foldDims($('#dims-form'), o); }
}

// v0.16 : icône dessinée dans la liste des formes (même dessin que dans la Mallette)
function objIcon(o, span) {
  let k = { box: 'box', cyl: 'cyl', cone: 'cone', sphere: 'sphere', text: 'text', prism: 'prism', screw: 'screw', thread: 'thread', sketch: 'sketch', mesh: 'mesh' }[o.type];
  if (o.type === 'cyl' && o.mode === 'sub') k = 'hole';
  if (o.type === 'thread' && o.mode === 'sub') k = 'tap';
  if (o.type === 'sketch' && o.f?.op === 'revolve') k = 'revolve';
  if (k && ICONS[k]) span.innerHTML = ICONS[k];
  return span;
}

// v0.16 : blocs de l'onglet Cotes repliables (un petit point orange = réglage en service)
function foldDims(form, o) {
  // Esquisse : le dessin vient en premier, juste sous le nom (pas besoin de faire défiler)
  if (o.type === 'sketch') {
    const draw = [...form.querySelectorAll(':scope > .section')].find((s) => /^(Dessin du contour|Profil à faire tourner)/.test(s.querySelector(':scope > h4')?.firstChild?.textContent || ''));
    const anchor = form.querySelector(':scope > .help-line') || form.querySelector(':scope > .seg');
    if (draw && anchor) anchor.after(draw);
  }
  for (const sec of form.querySelectorAll(':scope > .section')) {
    const t = sec.querySelector(':scope > label.check > span, :scope > label.field > span, :scope > .row-line > span')?.firstChild?.textContent || '';
    if (t.startsWith('Remplissage')) titleSection(sec, 'Remplissage');
    else if (t.startsWith('Épouser')) titleSection(sec, 'Épouser la surface');
    else if (t.startsWith('Suivre la surface')) titleSection(sec, 'Suivre la surface');
  }
  const used = (v) => !!v && (typeof v !== 'object' || Object.keys(v).length > 0);
  foldSections(form, (title) => {
    if (title === 'Remplissage') return !!o.clip;
    if (title === 'Épouser la surface') return !!o.wrap;
    if (title === 'Suivre la surface') return !!(o.wrap || o.roll);
    if (title === 'Rotation') return o.rot.some((a) => Math.abs(a) > 1e-9);
    if (title === 'Répétition') return used(o.rep) && o.rep.type !== 'none';
    if (title === 'Symétrie (miroir)') return used(o.sym);
    if (title === 'Groupe') return !!o.group;
    if (title === 'Coller sur une face') return !!o.up;
    if (title.startsWith('Arêtes')) return !!o.edges?.k?.length;
    if (title === 'Coque creuse') return o.shell?.t > 0;
    return false;
  });
}

function renderDimsBody() {
  const form = $('#dims-form');
  const o = selected();
  $('#dims-empty').hidden = !!o;
  form.replaceChildren();
  if (!o) return;
  const def = SHAPES[o.type];

  if (o.tpl) {
    form.append(el('div', { class: 'section' },
      el('h4', { textContent: o.name }),
      el('p', { class: 'hint', textContent: `${describe(o)}. Cette forme est fabriquée par le modèle : change ses réglages dans l'onglet « Modèle ».` }),
      el('div', { class: 'btn-row' },
        el('button', { textContent: 'Aller au modèle', onclick: () => selectTab('model') }),
        el('button', { textContent: 'Détacher le modèle', onclick: detachTemplate }))));
    return;
  }

  // Nom + mode
  const name = el('input', { value: o.name, 'aria-label': 'Nom de la forme' });
  name.addEventListener('change', () => change((p) => { const v = name.value.trim(); if (v) find(p, o.id).name = v; }));
  const seg = el('div', { class: 'seg' },
    el('button', { class: `add${o.mode === 'add' ? ' on' : ''}`, textContent: '+ Ajouter', onclick: () => change((p) => (find(p, o.id).mode = 'add')) }),
    el('button', { class: `sub${o.mode === 'sub' ? ' on' : ''}`, textContent: '− Creuser', onclick: () => change((p) => (find(p, o.id).mode = 'sub')) }),
    ...(o.mode === 'int' ? [el('button', { class: 'int on', textContent: '∩ Commun' })] : []));
  if (o.mode !== 'int') seg.style.gridTemplateColumns = '1fr 1fr';
  form.append(el('div', { class: 'form-head' }, name), seg);
  if (o.mode === 'int') form.append(el('p', { class: 'hint small', textContent: 'Ancien mode « Commun » (n\'est plus proposé) : de la pièce calculée jusqu\'ici, il ne reste que ce qui est aussi dans cette forme. Pour le quitter, touche « + Ajouter » ou « − Creuser ».' }));

  // Couleur (seulement pour les formes qui ajoutent)
  if (o.mode === 'add') {
    const part = o.part || 0;
    form.append(el('div', { class: 'section color-sec' },
      el('h4', { textContent: 'Couleur' }, el('span', { class: 'h4-swatch', style: `background:${partHex(part)}`, title: partName(part) })),
      colorRow('Couleur', part, (i) => change((p) => (find(p, o.id).part = i)))));
  }

  // Remplissage : rogner la forme à la surface des autres formes
  if (o.mode === 'add' && o.type !== 'mesh') {
    const cb = el('input', { type: 'checkbox', checked: !!o.clip });
    cb.addEventListener('change', () => change((p) => { const t = find(p, o.id); if (cb.checked) t.clip = true; else delete t.clip; }));
    form.append(el('div', { class: 'section' },
      el('label', { class: 'check' }, cb, el('span', { textContent: 'Remplissage : rogner à la surface de la pièce' })),
      el('p', { class: 'hint small', textContent: 'Pour boucher une encoche, une fente, un creux de n\'importe quelle forme : pose cette forme par-dessus, un peu plus grande. Elle est coupée là où elle dépasserait de la surface autour, et comble seulement le creux.' })));
  }

  // Suivre la surface : à plat, épouser (projeté) ou enrouler autour d'un cylindre
  // (ajouté au formulaire après les dimensions)
  let followSec = null;
  if (WRAP_TYPES.has(o.type) && o.mode !== 'int' && !(o.type === 'sketch' && o.f?.op === 'revolve')) {
    const how = o.roll ? 'roll' : o.wrap ? 'wrap' : 'flat';
    const sec = el('div', { class: 'section' });
    sec.append(fieldRow('Suivre la surface de la pièce', 'select', how, [['flat', 'Non (forme à plat)'], ['wrap', 'Épouser (projetée sur la surface)'], ['roll', 'Enrouler autour d\'un cylindre']], (v) => setFollow(o, v)));
    sec.append(el('p', { class: 'hint small', textContent: how === 'roll'
      ? `Enroulée comme une étiquette autour d'un cylindre de Ø ${fmt(round2(o.roll.R * 2))} mm : les lettres ne sont pas déformées. ${o.mode === 'add' ? 'Relief' : 'Profondeur'} : ${fmt(o.p.H)} mm.`
      : how === 'wrap'
        ? `Le ${o.mode === 'add' ? 'dessous suit' : 'creux suit'} exactement la surface (même courbe), ${o.mode === 'add' ? 'relief' : 'profondeur'} ${fmt(o.p.H)} mm partout. Sur un cylindre étroit, préfère « Enrouler ».`
        : 'Colle d\'abord la forme sur une face (bouton 🧲), puis choisis « Épouser » (toute surface) ou « Enrouler » (cylindre : lettres non déformées).' }));
    followSec = sec;
  }

  // Réglages qui ne sont pas des nombres (texte, police…)
  if (def.fields) {
    const sec = el('div', { class: 'section' }, el('h4', { textContent: 'Réglages' }));
    for (const [k, label, kind, , options] of def.fields) {
      if (kind === 'sketch') continue; // le dessin a son propre éditeur
      const cur = { ...defaultFields(o.type), ...(o.f || {}) }; // les anciennes formes n'ont pas tous les réglages
      const frow = fieldRow(label, kind, cur[k], options, (v) => change((p) => {
        const t = find(p, o.id);
        t.f = { ...defaultFields(t.type), ...(t.f || {}), [k]: v };
        if (t.type === 'sketch' && k === 'op' && v === 'revolve') { // le profil doit être à droite de l'axe
          const mx = Math.min(...t.f.pts.map((q) => q[0]));
          if (mx < 0) t.f.pts = t.f.pts.map(([x, y]) => [round2(x - mx), y]);
        }
      }));
      frow.dataset.hk = k;
      sec.append(frow);
    }
    form.append(sec);
  }

  if (o.type === 'screw') form.append(screwHint(o));
  if (o.type === 'thread') form.append(threadHint(o));
  if (o.type === 'sketch') form.append(sketchSection(o));

  // Dimensions
  const dims = el('div', { class: 'section' }, el('h4', { textContent: 'Dimensions' }));
  for (const [k, label] of def.params) {
    if (o.type === 'cyl' && o.p.Di > 0 && (k === 'c' || k === 'cb')) continue; // pas de bords travaillés sur un tube
    if (o.type === 'screw' && k === 'Hh' && !['lame', 'ecrou'].includes(o.f?.kind)) continue; // seulement lamage et écrou
    if (o.type === 'thread' && k === 'Di' && o.mode === 'sub') continue; // un taraudage n'a pas de Ø intérieur
    if (o.type === 'sketch' && ((k === 'H') === (o.f?.op === 'revolve'))) continue; // épaisseur = extrusion, angle = révolution
    const thr = o.type === 'thread';
    dims.append(objRow(o, `p.${k}`, label, thr && k === 'T' ? 'tours' : 'mm', thr && k === 'P' ? 0.25 : 1, (v) => setParam(o.id, k, v, `p.${k}`)));
  }
  if (o.type === 'mesh') {
    dims.append(el('button', {
      class: `toggle mini${state.lock ? ' on' : ''}`,
      textContent: state.lock ? '🔒 Garder les proportions' : '🔓 Proportions libres',
      onclick: () => { state.lock = !state.lock; renderDims(); },
    }));
  }
  if (o.mode === 'sub') {
    const cb = el('input', { type: 'checkbox', checked: o.useJeu !== false });
    cb.addEventListener('change', () => change((p) => (find(p, o.id).useJeu = cb.checked)));
    dims.append(el('label', { class: 'check' }, cb, el('span', { textContent: `Ajouter le jeu (+${fmt(state.project.jeu)} mm au diamètre / à la largeur)` })));
  }
  form.append(dims);
  if (o.type === 'box') form.append(edgesSection(o));
  if (shellOK(o)) form.append(shellSection(o));
  if (followSec) form.append(followSec);

  // Position
  const pos = el('div', { class: 'section' }, el('h4', { textContent: 'Position' }));
  const posLabels = ['X (centre)', 'Y (centre)', 'Z (centre)'];
  posLabels.forEach((lab, i) => pos.append(objRow(o, `pos.${i}`, lab, 'mm', 1, (v, clear) => change((p) => { const t = find(p, o.id); t.pos[i] = v; clear(t); }))));
  let hh = 0;
  try { hh = halfHeight(o, state.meshes); } catch { /* forme invalide */ }
  pos.append(el('p', { class: 'hint small', textContent: `Dessous de la forme à Z = ${fmt(o.pos[2] - hh)} mm · dessus à Z = ${fmt(o.pos[2] + hh)} mm` }));
  pos.append(el('div', { class: 'btn-row' },
    el('button', { textContent: 'Poser sur le plateau', onclick: () => change((p) => { find(p, o.id).pos[2] = round2(hh); }) }),
    el('button', { textContent: 'Centrer en X / Y', onclick: () => change((p) => { const t = find(p, o.id); t.pos[0] = 0; t.pos[1] = 0; }) })));
  form.append(pos);
  form.append(alignSection(o));
  form.append(groupSection(o));
  form.append(mergeSection(o));

  // Rotation
  const rot = el('div', { class: 'section' }, el('h4', { textContent: 'Rotation' }));
  ['Autour de X', 'Autour de Y', 'Autour de Z'].forEach((lab, i) =>
    rot.append(objRow(o, `rot.${i}`, lab, '°', 90, (v, clear) => change((p) => { const t = find(p, o.id); t.rot[i] = normAngle(v); delete t.up; clear(t); }))));
  form.append(rot);

  // Répétition
  const rp = o.rep || { type: 'none' };
  const rep = el('div', { class: 'section' }, el('h4', { textContent: 'Répétition' }));
  rep.append(fieldRow('Recopier la forme', 'select', rp.type, [['none', 'Non (une seule)'], ['grid', 'En grille (lignes / colonnes)'], ['circle', 'En cercle']], (v) => change((p) => {
    const t = find(p, o.id);
    if (v === 'none') delete t.rep;
    else if (v === 'grid') t.rep = { type: 'grid', nx: 3, ny: 1, nz: 1, dx: round2(nominalSize(t)[0] + 5), dy: round2(nominalSize(t)[1] + 5), dz: round2(nominalSize(t)[2] + 5) };
    else t.rep = { type: 'circle', n: 6, R: 15, A: 360, turn: true };
  })));
  const setRep = (k, min) => (v) => { if (!(v >= min)) return toast('Valeur invalide.', true); change((p) => { find(p, o.id).rep[k] = v; }); };
  if (rp.type === 'grid') {
    rep.append(numRow('Nombre en X (colonnes)', rp.nx, '', 1, setRep('nx', 1)), numRow('Écart en X (entraxe)', rp.dx, 'mm', 1, setRep('dx', -5000)),
      numRow('Nombre en Y (lignes)', rp.ny, '', 1, setRep('ny', 1)), numRow('Écart en Y (entraxe)', rp.dy, 'mm', 1, setRep('dy', -5000)),
      numRow('Nombre en Z (étages)', rp.nz || 1, '', 1, setRep('nz', 1)), numRow('Écart en Z (entraxe)', rp.dz ?? round2(nominalSize(o)[2] + 5), 'mm', 1, setRep('dz', -5000)),
      el('p', { class: 'hint small', textContent: 'Entraxe = distance entre les centres de deux copies voisines. Les copies partent de la forme d\'origine vers +X, +Y et +Z (écart négatif = dans l\'autre sens). Une seule ligne = réseau linéaire.' }));
  } else if (rp.type === 'circle') {
    const cb = el('input', { type: 'checkbox', checked: rp.turn !== false });
    cb.addEventListener('change', () => change((p) => { find(p, o.id).rep.turn = cb.checked; }));
    rep.append(numRow('Nombre de copies', rp.n, '', 1, setRep('n', 1)), numRow('Rayon du cercle', rp.R, 'mm', 1, setRep('R', 0)),
      numRow('Angle total', Number.isFinite(rp.A) ? rp.A : 360, '°', 15, (v) => { if (!(Math.abs(v) <= 360) || v === 0) return toast('Angle entre −360 et 360°, pas 0.', true); change((p) => { find(p, o.id).rep.A = v; }); }),
      el('p', { class: 'hint small', textContent: '360° = copies réparties sur tout le tour. Moins de 360° = un arc : la première copie est la forme d\'origine, la dernière est à l\'angle total.' }),
      el('label', { class: 'check' }, cb, el('span', { textContent: 'Tourner chaque copie (comme des rayons)' })),
      el('p', { class: 'hint small', textContent: 'Le centre du cercle est à « rayon » mm à gauche (−X) de la forme d\'origine.' }));
  }
  form.append(rep);

  // Symétrie (miroir) : une copie retournée de l'autre côté d'un plan
  const sym = o.sym || {};
  const symSec = el('div', { class: 'section' }, el('h4', { textContent: 'Symétrie (miroir)' }));
  [['x', 'X', 'gauche ↔ droite'], ['y', 'Y', 'avant ↔ arrière'], ['z', 'Z', 'haut ↔ bas']].forEach(([k, L, help]) => {
    const on = Number.isFinite(sym[k]);
    const cb = el('input', { type: 'checkbox', checked: on });
    cb.addEventListener('change', () => change((p) => {
      const t = find(p, o.id);
      t.sym = { ...(t.sym || {}) };
      if (cb.checked) t.sym[k] = 0; else delete t.sym[k];
      if (!Object.keys(t.sym).length) delete t.sym;
    }));
    symSec.append(el('label', { class: 'check' }, cb, el('span', { textContent: `Miroir par le plan ${L} (${help})` })));
    if (on) symSec.append(numRow(`Plan à ${L} =`, sym[k], 'mm', 1, (v) => change((p) => { find(p, o.id).sym[k] = v; })));
  });
  symSec.append(el('p', { class: 'hint small', textContent: 'La copie retournée suit la forme d\'origine : déplace ou modifie l\'original, le miroir suit. Le plan 0 passe par le centre du plateau. Plusieurs plans cochés = 4 ou 8 copies.' }));
  form.append(symSec);

  if (o.tool) form.append(toolSection(o));
  form.append(stickSection(o));

  // Actions
  form.append(el('button', { class: 'ghost-btn', textContent: '📍 Placer en touchant la pièce', onclick: () => startPlacing(o.id) }));
  form.append(el('div', { class: 'btn-row' },
    el('button', { textContent: '⧉ Dupliquer', onclick: duplicate }),
    el('button', { class: 'danger', textContent: '🗑 Supprimer', onclick: removeSelected })));
}

const find = (p, id) => p.objects.find((o) => o.id === id);

// ---------------------------------------------------------------------
//  Aide : petit « ? » à côté des formes et des réglages
// ---------------------------------------------------------------------
const TITLE_HELP = { ...SECTION_HELP, 'Répétition': 'section:repetition', 'Symétrie (miroir)': 'section:symetrie', 'Variantes': 'section:variantes', 'Cotes nommées': 'section:cotes' };
let helpOpen = null; // le « ? » dont le texte est affiché

function hideHelp() {
  $('#help-pop').hidden = true;
  helpOpen?.classList.remove('on');
  helpOpen = null;
}

function showHelp(btn, entry) {
  const pop = $('#help-pop');
  if (helpOpen === btn) return hideHelp();
  helpOpen?.classList.remove('on');
  helpOpen = btn;
  btn.classList.add('on');
  const [title, text, example] = entry;
  pop.replaceChildren(
    el('button', { class: 'help-close', textContent: '✕', 'aria-label': "Fermer l'aide", onclick: hideHelp }),
    el('strong', { textContent: title }), el('p', { textContent: text }), el('p', { class: 'ex', textContent: example }));
  pop.hidden = false;
}

function helpBtn(entry) {
  const b = el('button', { class: 'help-btn', textContent: '?', type: 'button', 'aria-label': `Aide : ${entry[0]}`, title: 'Aide' });
  b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); showHelp(b, entry); });
  return b;
}

// Ajoute un « ? » aux lignes marquées (data-hk), aux titres de blocs et à quelques cases
function addHelp(root, type) {
  helpOpen = null; $('#help-pop').hidden = true;
  for (const row of root.querySelectorAll('[data-hk]')) {
    const e = helpFor(row.dataset.hk, type);
    if (e) row.querySelector('span').append(helpBtn(e));
  }
  for (const h of root.querySelectorAll('h4')) {
    const key = TITLE_HELP[h.firstChild?.textContent];
    if (key && HELP[key]) h.append(helpBtn(HELP[key]));
  }
  for (const sp of root.querySelectorAll('label.check > span, label.field > span, .color-row > span')) {
    const t = sp.firstChild?.textContent || '';
    const key = LABEL_HELP[t] || (t.startsWith('Couleur') ? 'section:couleur' : t.startsWith('Ajouter le jeu') ? 'section:jeu' : null);
    if (key && HELP[key]) sp.append(helpBtn(HELP[key]));
  }
  const seg = root.querySelector('.seg');
  if (seg) seg.after(el('div', { class: 'help-line' }, el('span', { textContent: 'Ajouter ou creuser ?' }), helpBtn(HELP['section:mode'])));
}

// « ? » dans la mallette : on enveloppe chaque bouton de forme
function initToolboxHelp() {
  // v0.16 : plus de pastille « ? » sur chaque bouton : un appui long affiche l'aide
  for (const b of document.querySelectorAll('.toolbox [data-add]')) {
    const e = HELP[`forme:${b.dataset.add}`];
    if (e) onLongPress(b, () => showHelp(b, e));
  }
  const fl = document.querySelector('.toolbox label[for="file-add"]');
  if (fl) onLongPress(fl, () => showHelp(fl, HELP['forme:mesh']));
  document.addEventListener('click', (ev) => { if (!ev.target.closest('.help-btn, #help-pop')) hideHelp(); });
}

// Ligne de cote d'une forme, qui accepte un nombre OU une formule « =… »
// path : 'p.L', 'pos.0', 'rot.2'…
function objRow(o, path, label, unit, step, onSet) {
  const [grp, key] = path.split('.');
  const value = grp === 'p' ? o.p[key] : o[grp][+key];
  const clearFormula = (t) => { if (t.ex) { delete t.ex[path]; if (!Object.keys(t.ex).length) delete t.ex; } };
  const row = numRow(label, value, unit, step,
    (v) => { onSet(v, clearFormula); },
    o.ex?.[path] || null,
    (f) => {
      // Une formule qui donne une dimension impossible (ex. négative) est refusée tout de suite
      const bad = grp === 'p' ? checkDim(o, key, evalFormula(f, varTable(state.project))) : null;
      if (bad) { toast(`Formule : ${bad}.`, true); return renderDims(); }
      change((p) => { const t = find(p, o.id); t.ex = { ...(t.ex || {}), [path]: f }; });
    });
  if (grp === 'p') row.dataset.hk = key;
  return row;
}

// Ligne de réglage non numérique : texte, police, case à cocher, liste
function fieldRow(label, kind, value, options, onSet) {
  let input;
  if (kind === 'text') {
    input = el('textarea', { rows: 2, value, 'aria-label': label });
    input.addEventListener('change', () => { if (input.value.trim()) onSet(input.value.trim()); else input.value = value; });
  } else if (kind === 'bool') {
    input = el('input', { type: 'checkbox', checked: !!value });
    input.addEventListener('change', () => onSet(input.checked));
    return el('label', { class: 'check' }, input, el('span', { textContent: label }));
  } else {
    const opts = kind === 'font' ? FONTS.map(([k, l]) => [k, l]) : options;
    input = el('select', { 'aria-label': label });
    for (const [k, l] of opts) {
      const op = el('option', { value: k, textContent: l });
      if (kind === 'font') op.style.fontFamily = FONTS.find((f) => f[0] === k)[2];
      input.append(op);
    }
    if (kind === 'font') input.append(el('option', { value: '__import', textContent: '＋ Importer une police…' }));
    input.value = value;
    input.addEventListener('change', () => {
      if (input.value === '__import') { input.value = value; importFontThen(onSet); return; }
      onSet(input.value);
    });
  }
  return el('label', { class: 'field' }, el('span', { textContent: label }), input);
}

// Choix d'une couleur : palette de filaments courants + « Autre couleur »
// (le sélecteur du téléphone, pour n'importe quelle teinte)
function colorRow(label, value, onSet) {
  const row = el('div', { class: 'color-row' }, el('span', { textContent: `${label} : ${partName(value)}` }));
  PALETTE.forEach(([name, hex], i) => row.append(el('button', {
    class: `swatch${i === value ? ' on' : ''}`, style: `background:${hex}`, title: name, 'aria-label': name, onclick: () => onSet(i),
  })));
  const custom = typeof value === 'string';
  const picker = el('input', { type: 'color', value: custom ? partHex(value) : '#FF6600', class: 'color-picker', 'aria-label': 'Autre couleur' });
  picker.addEventListener('change', () => onSet(picker.value.toUpperCase()));
  row.append(el('label', { class: `swatch custom${custom ? ' on' : ''}`, style: custom ? `background:${partHex(value)}` : '', title: 'Autre couleur' }, picker, el('span', { textContent: '🎨' })));
  return row;
}

// --- Onglet Modèle ---
function renderModel() {
  const box = $('#model-form');
  box.replaceChildren();
  const t = state.project?.template;
  if (!t) return;
  const T = TEMPLATES[t.kind];
  box.append(el('p', { class: 'hint', textContent: `${T.icon} ${T.label} : ${T.desc}` }));
  const set = (k) => (v) => {
    // On fabrique d'abord les formes à part : si une forme devient
    // impossible (taille nulle ou négative, texte vide…), on refuse.
    const objs = buildTemplate(t.kind, { ...t.v, [k]: v });
    const bad = templateProblem(objs);
    if (bad) { toast(`Réglage impossible avec les autres valeurs du modèle (${bad}).`, true, 5000); return renderModel(); }
    change((p) => {
      p.template.v[k] = v;
      const user = p.objects.filter((o) => !o.tpl);
      p.objects = [...buildTemplate(p.template.kind, p.template.v), ...user];
    });
  };
  const sec = el('div', { class: 'section' });
  for (const prm of T.params) {
    if (prm.when && !prm.when(t.v)) continue; // réglage propre à une option
    const v = t.v[prm.k] ?? prm.def; // (projets enregistrés avant l'ajout du réglage)
    if (prm.kind === 'color') sec.append(colorRow(prm.label, v, set(prm.k)));
    else if (prm.kind) sec.append(fieldRow(prm.label, prm.kind, v, prm.options, set(prm.k)));
    else {
      sec.append(numRow(prm.label, v, prm.unit ?? 'mm', prm.step || 1, (x) => {
        if (!(x >= 0) || x > 2000) { toast('Valeur invalide.', true); return renderModel(); }
        set(prm.k)(x);
      }));
      if (prm.help) sec.append(el('p', { class: 'hint small row-help', textContent: prm.help }));
    }
  }
  box.append(sec);
  box.append(el('button', { class: 'ghost-btn', textContent: 'Détacher le modèle (modifier chaque forme à la main)', onclick: detachTemplate }));
}

// Renvoie un message si une forme du modèle est impossible, sinon null
function templateProblem(objs) {
  for (const o of objs) {
    for (const [k] of SHAPES[o.type].params) {
      const bad = checkDim(o, k, o.p[k] ?? 0);
      if (bad) return `${o.name} : ${bad}`;
    }
    if (o.pos.some((v) => !Number.isFinite(v))) return `${o.name} : position invalide`;
    try { buildShape(o, 0, state.meshes); } catch (e) { return `${o.name} : ${e.message}`; }
  }
  return null;
}

// keepId : forme à garder choisie après le détachement (ex. celle qu'on voulait glisser)
function detachTemplate(keepId = null, question = 'Détacher le modèle ? Les formes deviennent modifiables une par une, mais l\'onglet Modèle disparaît.') {
  if (typeof keepId !== 'string') keepId = null; // appelé par un bouton : reçoit l'événement
  if (!confirm(question)) return false;
  let newId = null;
  change((p) => {
    delete p.template;
    p.objects = p.objects.map((o) => { const c = { ...o, id: uid() }; if (o.id === keepId) newId = c.id; delete c.tpl; delete c.key; return c; });
  });
  state.selected = newId;
  if (!newId) selectTab('tools');
  else if ($('.tab.active')?.dataset.tab === 'model') selectTab('dims');
  refreshAll();
  return true;
}
const normAngle = (a) => { let r = ((a % 360) + 360) % 360; if (r > 180) r -= 360; return round2(r); };

function setParam(id, k, v, path) {
  const o = find(state.project, id);
  if (v < 0 || (v === 0 && !MIN_ZERO.has(k))) { toast('Cote invalide : elle doit être plus grande que 0.', true); return renderDims(); }
  if (v > 5000) { toast('Cote trop grande.', true); return renderDims(); }
  if (k === 'A' && (v < 1 || v > 360)) { toast('Angle entre 1 et 360°.', true); return renderDims(); }
  if (k === 'Di' && v > 0 && v >= o.p.D) { toast('Le Ø intérieur doit être plus petit que le diamètre.', true); return renderDims(); }
  if (o.type === 'sketch') { try { buildShape({ ...o, p: { ...o.p, [k]: v } }, 0, state.meshes); } catch (e) { toast(e.message, true); return renderDims(); } }
  if (o.type === 'thread') { // filetage impossible (pas trop grand…) : on refuse tout de suite, avec la raison
    try { buildShape({ ...o, p: { ...o.p, [k]: v } }, 0, state.meshes); } catch (e) { toast(e.message, true); return renderDims(); }
  }
  change((p) => {
    const t = find(p, id);
    if (path && t.ex) { delete t.ex[path]; if (!Object.keys(t.ex).length) delete t.ex; }
    if (t.type === 'mesh' && state.lock && t.p[k] > 0) {
      const f = v / t.p[k]; // même facteur sur les 3 cotes
      for (const key of ['L', 'l', 'H']) t.p[key] = round2(t.p[key] * f);
      t.p[k] = v;
    } else t.p[k] = v;
  });
}

function addShape(kind) {
  const p = state.project;
  // Une esquisse (ou une révolution) fabrique sa propre forme : si la pièce ne
  // contient encore que le pavé de départ, jamais modifié, il est remplacé
  // (sinon il cache l'esquisse, posée au même endroit).
  const starter = (kind === 'sketch' || kind === 'revolve') && onlyStarter(p);
  const obj = makeObject(kind, starter ? { ...p, objects: [] } : p);
  change((pr) => { if (starter) pr.objects = []; pr.objects.push(obj); });
  select(obj.id, true);
  $('.panels').scrollTop = 0; // nouvelle forme : ses réglages depuis le haut
  // Esquisse : on fait défiler jusqu'au dessin, prêt à toucher
  if (obj.type === 'sketch') $('#dims-form .sketch-canvas')?.closest('.section')?.scrollIntoView({ block: 'start' });
  if (starter) toast('Le pavé de départ est remplacé par ton esquisse. ↶ pour le remettre.');
}

// La pièce ne contient que le pavé de départ, jamais modifié ? Alors un outil,
// un modèle ou un fichier qui ajoute de la matière le remplace (v0.16.5).
function onlyStarter(p = state.project) {
  return p.objects.length === 1 && isStarterBox(p.objects[0]);
}
const STARTER_GONE = 'Le pavé de départ est remplacé. ↶ pour le remettre.';

// Le pavé mis d'office dans une nouvelle pièce, tel quel (aucune cote changée) ?
function isStarterBox(o) {
  if (!o || o.type !== 'box') return false;
  const canon = (x) => (Array.isArray(x) ? `[${x.map(canon).join(',')}]`
    : x && typeof x === 'object' ? `{${Object.keys(x).filter((k) => k !== 'id' && k !== 'name').sort().map((k) => `${k}:${canon(x[k])}`).join(',')}}`
      : JSON.stringify(x));
  return canon(o) === canon(makeObject('box', blankProject('')));
}

function duplicate() {
  const o = selected();
  if (!o) return;
  const copy = JSON.parse(JSON.stringify(o));
  copy.id = uid();
  copy.name = `${o.name} (copie)`;
  // Décalée à droite pour qu'on la voie
  copy.pos[0] = round2(o.pos[0] + nominalSize(o)[0] + 5);
  // Si X était une formule, la copie la perdrait aussitôt (même résultat
  // que l'original = copie cachée dedans) : on garde X en nombre simple.
  if (copy.ex) { delete copy.ex['pos.0']; if (!Object.keys(copy.ex).length) delete copy.ex; }
  change((p) => p.objects.splice(p.objects.indexOf(find(p, o.id)) + 1, 0, copy));
  select(copy.id);
}

function removeSelected() {
  const o = selected();
  if (!o) return;
  change((p) => { p.objects = p.objects.filter((x) => x.id !== o.id); });
  state.selected = null;
  renderObjList();
  renderDims();
  updateGhost();
  selectTab('tools');
}

async function importIntoProject(file) {
  busy(`Lecture de « ${file.name} »…`);
  await nextFrame();
  try {
    const { positions, note } = await readModelFile(file);
    const obj = await meshObject(file.name.replace(/\.[^.]+$/, ''), positions);
    const starter = onlyStarter();
    change((p) => { if (starter) p.objects = []; p.objects.push(obj); });
    select(obj.id, true);
    state.frameNext = true;
    toast(`« ${file.name} » ajouté${note}.${starter ? ` ${STARTER_GONE}` : ''}`);
  } catch (e) {
    toast(`Impossible d'ouvrir ce fichier : ${e.message}`, true, 6000);
  } finally {
    busy();
  }
}

// Touche dans la vue 3D : quelle forme est sous le doigt ?
function pickAt(x, y) {
  if (!state.project) return;
  const { origin, dir } = viewer.pickRay(x, y);
  let best = Infinity, id = null;
  for (const o of state.project.objects) {
    try {
      const t = rayHit(origin, dir, allTris(o));
      if (t < best) { best = t; id = o.id; }
    } catch { /* forme invalide : ignorée */ }
  }
  select(id, !!id);
}

// =====================================================================
//  POLICES IMPORTÉES
// ---------------------------------------------------------------------
//  Le fichier de police est gardé dans le téléphone (IndexedDB) et
//  « déclaré » au navigateur (FontFace) : le texte 3D peut alors l'utiliser.
//  Il marche hors ligne. Chaque téléphone a ses propres polices : pour
//  que ton père ait la même, il doit importer le même fichier.
// =====================================================================
async function registerFont(key, label, buffer) {
  const family = `EtabliFont-${key}`;
  const face = new FontFace(family, buffer);
  await face.load(); // vérifie que le fichier est bien une police
  document.fonts.add(face);
  addCustomFont(key, `${label} (importée)`, `"${family}"`);
}

async function loadCustomFonts() {
  for (const f of state.settings.fonts || []) {
    try {
      const buf = await db.getRaw(`font-${f.key}`);
      if (buf) await registerFont(f.key, f.label, buf);
    } catch (e) { console.warn('Police illisible', f.label, e); }
  }
}

let pendingFontSet = null;
function importFontThen(onSet) {
  pendingFontSet = onSet;
  $('#font-input').click();
}

async function importFont(file) {
  busy(`Lecture de la police « ${file.name} »…`);
  try {
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength > 15e6) throw new Error('fichier trop gros (15 Mo maximum)');
    const label = file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 40) || 'Police';
    const key = `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}-${Date.now().toString(36)}`;
    await registerFont(key, label, buffer.slice(0));
    await db.putRaw(`font-${key}`, buffer);
    state.settings.fonts = [...(state.settings.fonts || []), { key, label }];
    db.saveSettings(state.settings);
    renderFontList();
    toast(`Police « ${label} » ajoutée.`);
    if (pendingFontSet) pendingFontSet(key);
  } catch (e) {
    toast(`Police refusée : ${e.message.includes('FontFace') || e.name === 'SyntaxError' || e.name === 'NetworkError' ? 'ce fichier n\'est pas une police lisible (.ttf, .otf, .woff)' : e.message}`, true, 6000);
  } finally {
    pendingFontSet = null;
    busy();
  }
}

function renderFontList() {
  const box = $('#font-list');
  if (!box) return;
  box.replaceChildren();
  for (const f of state.settings.fonts || []) {
    box.append(el('div', { class: 'font-row' },
      el('span', { textContent: f.label, style: `font-family:"EtabliFont-${f.key}"` }),
      el('button', {
        class: 'mv', textContent: '🗑', 'aria-label': `Supprimer ${f.label}`,
        onclick: async () => {
          if (!confirm(`Supprimer la police « ${f.label} » ? Les textes qui l'utilisent passeront en police Classique.`)) return;
          await db.deleteMeshes([`font-${f.key}`]);
          removeCustomFont(f.key);
          state.settings.fonts = state.settings.fonts.filter((x) => x.key !== f.key);
          db.saveSettings(state.settings);
          renderFontList();
        },
      })));
  }
}

// =====================================================================
//  COTES NOMMÉES (variables)
// =====================================================================
function renderVars() {
  const box = $('#vars-box');
  if (!box || !state.project) return;
  box.replaceChildren();
  const vars = state.project.vars || [];
  vars.forEach((v, i) => {
    const name = el('input', { value: v.name, class: 'var-name', 'aria-label': 'Nom de la cote' });
    name.addEventListener('change', () => {
      const n = name.value.trim();
      if (!isValidName(n) || vars.some((w, j) => j !== i && w.name === n)) { toast('Nom invalide ou déjà pris (lettres, chiffres, _ ; pas d\'espace).', true); name.value = v.name; return; }
      // Les formules qui utilisent l'ancien nom suivent le nouveau nom
      change((p) => {
        const old = p.vars[i].name;
        p.vars[i].name = n;
        for (const va of p.variants || []) if (old in va.values) { va.values[n] = va.values[old]; delete va.values[old]; }
        for (const o of p.objects) if (o.ex) for (const k of Object.keys(o.ex)) o.ex[k] = renameInFormula(o.ex[k], old, n);
      });
    });
    const row = numRow('', v.value, 'mm', 1, (x) => change((p) => { p.vars[i].value = x; }));
    row.firstChild.replaceWith(name);
    row.append(el('button', { class: 'mv', textContent: '🗑', 'aria-label': 'Supprimer', onclick: () => removeVar(i) }));
    row.classList.add('var-row');
    box.append(row);
  });
  box.append(el('button', {
    class: 'ghost-btn', textContent: '+ Ajouter une cote nommée',
    onclick: () => change((p) => {
      p.vars = p.vars || [];
      let n = 1;
      while (p.vars.some((w) => w.name === `cote${n}`)) n++;
      p.vars.push({ name: `cote${n}`, value: 10 });
    }),
  }));
  renderVariants(box);
}

// VARIANTES (v0.8) : des jeux de valeurs pour les cotes nommées (ex. « petit », « grand »)
// project.variants = [{ name, values: { nomDeLaCote: valeur } }]
function sameValues(vars, values) {
  return vars.length > 0 && vars.every((v) => v.name in values && values[v.name] === v.value);
}

function renderVariants(box) {
  const p = state.project, vars = p.vars || [];
  const sec = el('div', { class: 'variants' }, el('h4', { textContent: 'Variantes' }));
  if (!vars.length) {
    sec.append(el('p', { class: 'hint small', textContent: 'Une variante = un jeu de valeurs pour les cotes nommées (ex. « petit » et « grand »). Ajoute d\'abord des cotes nommées ci-dessus, puis enregistre-les ici.' }));
    return box.append(sec);
  }
  (p.variants || []).forEach((va, i) => {
    const on = sameValues(vars, va.values);
    const row = el('div', { class: 'variant-row' },
      el('button', { class: `variant-btn${on ? ' on' : ''}`, textContent: `${on ? '✓ ' : ''}${va.name}`, onclick: () => change((pj) => {
        for (const v of pj.vars) if (v.name in va.values) v.value = va.values[v.name];
      }) }),
      el('button', { class: 'mv', textContent: '↻', 'aria-label': 'Mettre à jour avec les valeurs actuelles', title: 'Mettre cette variante à jour avec les valeurs actuelles', onclick: () => { p.variants[i].values = Object.fromEntries(vars.map((v) => [v.name, v.value])); saveSoon(); renderVars(); toast(`Variante « ${va.name} » mise à jour.`); } }),
      el('button', { class: 'mv', textContent: '🗑', 'aria-label': 'Supprimer la variante', onclick: () => { p.variants.splice(i, 1); saveSoon(); renderVars(); } }));
    sec.append(row);
  });
  const input = el('input', { placeholder: 'Nom de la nouvelle variante', 'aria-label': 'Nom de la variante' });
  sec.append(el('div', { class: 'variant-row' }, input, el('button', { class: 'mv', textContent: '＋', 'aria-label': 'Enregistrer la variante', onclick: () => {
    const n = input.value.trim();
    if (!n) return toast('Donne un nom à la variante (ex. « grand »).', true);
    if ((p.variants || []).some((x) => x.name === n)) return toast('Ce nom existe déjà : touche ↻ pour mettre la variante à jour.', true);
    p.variants = p.variants || [];
    p.variants.push({ name: n, values: Object.fromEntries(vars.map((v) => [v.name, v.value])) });
    saveSoon(); renderVars();
  } })));
  sec.append(el('p', { class: 'hint small', textContent: 'Touche une variante pour appliquer ses valeurs à la pièce (↶ annule). ↻ la remplace par les valeurs actuelles.' }));
  box.append(sec);
}

// Supprimer une cote nommée. Si des formules l'utilisent, on prévient :
// les cotes concernées gardent leur valeur actuelle (en nombre simple).
function removeVar(i) {
  const name = state.project.vars[i].name;
  const users = state.project.objects.filter((o) => o.ex && Object.values(o.ex).some((f) => usesName(f, name)));
  if (users.length && !confirm(`La cote « ${name} » est utilisée par : ${users.map((o) => o.name).join(', ')}. Ces cotes garderont leur valeur actuelle. Supprimer ?`)) return;
  change((p) => {
    p.vars.splice(i, 1);
    for (const o of p.objects) {
      if (!o.ex) continue;
      for (const k of Object.keys(o.ex)) if (usesName(o.ex[k], name)) delete o.ex[k];
      if (!Object.keys(o.ex).length) delete o.ex;
    }
  });
}

// =====================================================================
//  DÉPLACER AU DOIGT et PLACER ICI
// =====================================================================
const SNAP = 0.5; // pas de déplacement au doigt (mm)
const snap = (v) => Math.round(v / SNAP) * SNAP;

function dragStart(x, y) {
  const o = selected();
  if (!o || state.measuring || state.placing || state.flatting || state.sticking) return false;
  const { origin, dir } = viewer.pickRay(x, y);
  let t = Infinity;
  try { t = rayHit(origin, dir, allTris(o)); } catch { /* forme invalide */ } // toutes les copies (répétition)
  if (!Number.isFinite(t)) return false; // le doigt n'est pas sur la forme : la vue tourne
  if (o.tpl) {
    // Forme d'un modèle : elle suit les réglages du modèle. On propose de la
    // détacher dès que le doigt glisse vraiment (un simple appui ne demande rien).
    state.drag = { ask: o.id, name: o.name };
    return true;
  }
  const hit = [0, 1, 2].map((k) => origin[k] + dir[k] * t);
  // Aimantation : les boîtes des autres formes (et de la pièce), prises une fois au début
  let box0 = null, refs = [];
  if (!o.up && state.settings.snap !== false) {
    try { box0 = boxOf(o); } catch { /* forme invalide */ }
    for (const x of state.project.objects) {
      if (x.id === o.id || (o.group && x.group === o.group)) continue;
      try { refs.push({ name: x.name, ...boxOf(x) }); } catch { /* ignorée */ }
    }
  }
  state.drag = {
    box0, refs, pos0: o.pos.slice(),
    id: o.id, z: hit[2], stuck: !!o.up, off: [o.pos[0] - hit[0], o.pos[1] - hit[1]], moved: false,
    before: JSON.stringify({ objects: state.project.objects, jeu: state.project.jeu, template: state.project.template, vars: state.project.vars, variants: state.project.variants }),
  };
  return true;
}

function dragMove(x, y) {
  const d = state.drag;
  if (!d) return;
  if (d.ask) {
    if (d.asked) return;
    d.asked = true;
    setTimeout(() => {
      if (detachTemplate(d.ask, `« ${d.name} » suit les réglages du modèle. Détacher le modèle pour déplacer les formes au doigt ?\n(L'onglet Modèle disparaît ; ↶ pour revenir en arrière.)`))
        toast('Formes détachées : tu peux maintenant la glisser au doigt.');
    }, 0);
    return;
  }
  if (d.stuck) return slideOnSurface(d, x, y);
  const { origin, dir } = viewer.pickRay(x, y);
  if (Math.abs(dir[2]) < 1e-4) return;
  // Le doigt glisse sur un plan horizontal, à la hauteur où on a attrapé la forme
  const t = (d.z - origin[2]) / dir[2];
  if (t < 0) return;
  let nx = snap(origin[0] + dir[0] * t + d.off[0]), ny = snap(origin[1] + dir[1] * t + d.off[1]);
  const o = find(state.project, d.id);
  if (!o) return;
  const mag = magnet(d, [nx, ny]);
  [nx, ny] = mag.pos;
  viewer.setGuides(mag.guides);
  if (o.pos[0] === nx && o.pos[1] === ny) return;
  o.pos[0] = nx; o.pos[1] = ny;
  if (o.ex) { delete o.ex['pos.0']; delete o.ex['pos.1']; if (!Object.keys(o.ex).length) delete o.ex; }
  d.moved = true;
  $('#overlay-dims').textContent = `${o.name} → X ${fmt(nx)} · Y ${fmt(ny)}${mag.text}`;
  updateGhost();
  scheduleCompute();
}

// cancel = true : le geste n'était pas un déplacement (ex. un 2e doigt
// s'est posé : c'est un pincement pour zoomer) → la forme revient à sa place.

// =====================================================================
//  AIMANTATION (v0.14) : en glissant une forme au doigt, elle s'accroche
//  aux bords et aux centres des autres formes (en X et en Y), avec une
//  ligne jaune de repère, et l'écart à la forme la plus proche s'affiche.
// =====================================================================
function magnet(d, [nx, ny]) {
  const out = { pos: [nx, ny], guides: [], text: '' };
  if (!d.box0) return out;
  const delta = [nx - d.pos0[0], ny - d.pos0[1]];
  const mine = (k) => [d.box0.min[k] + delta[k], (d.box0.min[k] + d.box0.max[k]) / 2 + delta[k], d.box0.max[k] + delta[k]];
  const thr = Math.max(0.4, viewer.dist * 0.012); // distance d'accroche, plus grande quand on voit de loin
  const z = Math.max(0.05, d.box0.min[2]);
  for (const k of [0, 1]) {
    let best = null;
    for (const b of d.refs) {
      const rv = [b.min[k], (b.min[k] + b.max[k]) / 2, b.max[k]];
      for (const r of rv) for (const m of mine(k)) {
        const diff = r - m;
        if (Math.abs(diff) < thr && (!best || Math.abs(diff) < Math.abs(best.diff))) best = { diff, r, b };
      }
    }
    if (!best) continue;
    out.pos[k] = round2(out.pos[k] + best.diff);
    delta[k] += best.diff;
    // Ligne de repère : le long de l'autre axe, de ma forme à la forme d'accroche
    const j = 1 - k, m = mine(j);
    const lo = Math.min(m[0], best.b.min[j]) - 3, hi = Math.max(m[2], best.b.max[j]) + 3;
    const a = [0, 0, z], c = [0, 0, z];
    a[k] = c[k] = best.r; a[j] = lo; c[j] = hi;
    out.guides.push(...a, ...c);
  }
  // Écart avec la forme la plus proche (bord à bord)
  let near = null;
  for (const b of d.refs) {
    const gx = Math.max(0, b.min[0] - mine(0)[2], mine(0)[0] - b.max[0]);
    const gy = Math.max(0, b.min[1] - mine(1)[2], mine(1)[0] - b.max[1]);
    const g = Math.hypot(gx, gy);
    if (!near || g < near.g) near = { g, gx, gy, name: b.name };
  }
  if (near) out.text = near.g < 0.005 ? ` · touche « ${near.name} »` : ` · écart avec « ${near.name} » : ${near.gx ? `↔ ${fmt(round2(near.gx))}` : ''}${near.gx && near.gy ? ' ' : ''}${near.gy ? `↕ ${fmt(round2(near.gy))}` : ''} mm`;
  return out;
}

function dragEnd(cancel = false) {
  const d = state.drag;
  state.drag = null;
  viewer.setGuides(null);
  if (!d || !d.moved) return;
  if (cancel) {
    state.project.objects = JSON.parse(d.before).objects;
    refreshAll();
    return;
  }
  state.undo.push(d.before);
  state.redo = [];
  refreshAll();
}

function startPlacing(id) {
  if (state.measuring) setMeasuring(false);
  state.placing = id;
  placeQuickDel();
  toast('Touche l\'endroit de la pièce où placer la forme.', false, 5000);
}

// Place la forme à l'endroit touché :
//  - sur une face du dessus : la forme s'y pose (ou, pour un trou, s'y centre en X/Y)
//  - sur une face de côté : la forme s'y centre ; un cylindre ou un cône qui creuse
//    s'oriente pour percer perpendiculairement à la face
function placeAt(x, y) {
  const id = state.placing;
  state.placing = null;
  placeQuickDel();
  const tris = state.result;
  const { origin, dir } = viewer.pickRay(x, y);
  const { t, i } = rayPick(origin, dir, tris);
  if (i < 0) return toast('Rien touché : réessaie sur la pièce.', true);
  const P = [0, 1, 2].map((k) => origin[k] + dir[k] * t);
  const o9 = i * 9;
  const u = [0, 1, 2].map((k) => tris[o9 + 3 + k] - tris[o9 + k]), v = [0, 1, 2].map((k) => tris[o9 + 6 + k] - tris[o9 + k]);
  let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const ln = Math.hypot(...n) || 1;
  n = n.map((c) => c / ln);
  change((p) => {
    const o = find(p, id);
    if (!o) return;
    if (o.ex) { for (const k of ['pos.0', 'pos.1', 'pos.2']) delete o.ex[k]; if (!Object.keys(o.ex).length) delete o.ex; }
    o.pos[0] = round2(P[0]); o.pos[1] = round2(P[1]);
    if (n[2] > 0.7) {
      if (o.mode === 'add') o.pos[2] = round2(P[2] + halfHeight(o, state.meshes));
    } else {
      o.pos[2] = round2(P[2]);
      if (o.mode === 'sub' && (o.type === 'cyl' || o.type === 'cone')) o.rot = rotationForAxis(n);
    }
  });
  toast(`Forme placée en X ${fmt(round2(P[0]))} · Y ${fmt(round2(P[1]))} · Z ${fmt(round2(P[2]))}.`);
}


// =====================================================================
//  VUE EN TRANSPARENCE (v0.10)
// ---------------------------------------------------------------------
//  On voit à travers la pièce : les trous, les formes cachées dedans, et
//  en rouge pâle toutes les formes qui creusent (même là où elles ne
//  touchent rien).
// =====================================================================
function setXray(on) {
  state.xray = on;
  $('#xray-btn').classList.toggle('active', on);
  viewer.setXray(on);
  updateHiddenShapes();
  toast(on ? 'Vue en transparence : touche 👁 à nouveau pour revenir à la vue normale.' : 'Vue normale.', false, 2500);
}

function updateHiddenShapes() {
  if (!state.xray || !state.project) { viewer.setHiddenShapes([]); return; }
  const list = [];
  for (const o of state.project.objects) {
    if (o.mode === 'add') continue;
    try { list.push({ tris: allTris(o), color: o.mode === 'int' ? GHOST_INT : GHOST_SUB }); } catch { /* forme invalide */ }
  }
  viewer.setHiddenShapes(list);
}

// =====================================================================
//  TOURNER DES FORMES ENSEMBLE (poser à plat, coller sur une face)
// ---------------------------------------------------------------------
//  q = rotation (matrice 3×3), c = point fixe. Chaque forme tourne comme
//  si elle était collée aux autres : on renvoie ses nouveaux angles et sa
//  nouvelle position (= centre de sa boîte une fois tournée).
// =====================================================================
function canTurn(objs) {
  if (objs.some((o) => o.tpl)) return 'Ces formes viennent d\'un modèle : détache le modèle (onglet Modèle, en bas) pour pouvoir les tourner librement.';
  if (objs.some((o) => (o.rep && o.rep.type !== 'none') || (o.sym && Object.keys(o.sym).length))) return 'Une forme avec une répétition ou une symétrie ne peut pas être tournée ainsi (les copies ne suivraient pas). Retire la répétition, ou utilise « Fusionner ».';
  return null;
}

function turnObjects(objs, q, c = null) {
  const built = objs.map((o) => ({ o, poly: buildShape(o, 0, state.meshes) }));
  if (!c) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const { poly } of built) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], poly.min[k]); max[k] = Math.max(max[k], poly.max[k]); }
    c = [0, 1, 2].map((k) => (min[k] + max[k]) / 2);
  }
  return built.map(({ o, poly }) => {
    const b = turnedBox(poly.pos, q, c);
    return { id: o.id, mode: o.mode, rot: turnRot(q, o.rot), pos: [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2), min: b.min, max: b.max };
  });
}

// Range le résultat de turnObjects dans le projet (dans un change())
function storeTurned(p, res, shift = [0, 0, 0]) {
  for (const r of res) {
    const t = find(p, r.id);
    if (!t) continue;
    t.rot = r.rot;
    t.pos = r.pos.map((v, k) => round2(v + shift[k]) || 0);
    dropFormulas(t, ['pos.0', 'pos.1', 'pos.2', 'rot.0', 'rot.1', 'rot.2']);
  }
}

// =====================================================================
//  POSER À PLAT (v0.10) : la face touchée va sur le plateau
// =====================================================================
function setFlatting(on) {
  if (on && state.measuring) setMeasuring(false);
  state.placing = null;
  state.flatting = on;
  state.flatPick = null;
  $('#flat-btn').classList.toggle('active', on);
  $('#flat-card').hidden = true;
  if (on) {
    viewer.setGhost(null);
    toast('Poser à plat : touche la face de la pièce qui doit aller sur le plateau.', false, 5000);
  } else updateGhost();
  placeQuickDel();
}

// Forme « qui ajoute » touchée par le rayon (la plus proche)
function addShapeHit(origin, dir) {
  let best = Infinity, hit = null;
  for (const o of state.project.objects) {
    if (o.mode !== 'add') continue;
    try { const t = rayHit(origin, dir, allTris(o)); if (t < best) { best = t; hit = o; } } catch { /* forme invalide */ }
  }
  return hit;
}

// Face touchée sur la pièce : { point, n (normale vers l'extérieur), region (triangles de la face) }
function faceAt(x, y) {
  const tris = state.result;
  if (!tris.length) return null;
  const { origin, dir } = viewer.pickRay(x, y);
  const { t, i } = rayPick(origin, dir, tris);
  if (i < 0) return null;
  const point = [0, 1, 2].map((k) => origin[k] + dir[k] * t);
  let n = triNormal(tris, i), region = [i], flat = false;
  try {
    const r = analyze(tris, i, point);
    if (r.kind === 'plane' && r.region.length) {
      // On ne garde que les triangles vraiment dans le plan de la face
      const reg = r.region.filter((j) => { const m = triNormal(tris, j); return m[0] * n[0] + m[1] * n[1] + m[2] * n[2] > 0.999; });
      if (reg.length) { region = reg; n = regionNormal(tris, reg); flat = true; }
    }
  } catch { /* on garde le triangle seul */ }
  // Bord le plus long de la face (sert à la remettre droite après l'avoir tournée)
  let edge = null;
  if (flat) {
    const key = (a) => a.map((v) => Math.round(v * 1000)).join(',');
    const count = new Map();
    for (const j of region) for (let e = 0; e < 3; e++) {
      const o = j * 9, a = [tris[o + e * 3], tris[o + e * 3 + 1], tris[o + e * 3 + 2]], b = [tris[o + ((e + 1) % 3) * 3], tris[o + ((e + 1) % 3) * 3 + 1], tris[o + ((e + 1) % 3) * 3 + 2]];
      const k = [key(a), key(b)].sort().join('|');
      const c = count.get(k);
      count.set(k, c ? { ...c, n: c.n + 1 } : { a, b, n: 1 });
    }
    let best = 0;
    for (const { a, b, n: c } of count.values()) {
      if (c !== 1) continue; // arête partagée par deux triangles de la face : pas un bord
      const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      if (l > best) { best = l; edge = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; }
    }
  }
  return { point, n, region, flat, origin, dir, edge };
}

function flatAt(x, y) {
  const f = faceAt(x, y);
  if (!f) { $('#flat-card').hidden = true; viewer.setGhost(null); return toast('Rien touché : touche une face de la pièce.', true); }
  const owner = addShapeHit(f.origin, f.dir);
  state.flatPick = { n: f.n, edge: f.edge, owner: owner?.id || null };
  viewer.setGhost(regionTris(state.result, f.region), [1, 0.84, 0.2]);
  const others = state.project.objects.filter((o) => o.mode === 'add').length > 1;
  const one = $('#flat-one');
  one.hidden = !owner || !others;
  if (owner) one.textContent = owner.group ? `Seulement le groupe « ${owner.group} »` : `Seulement « ${owner.name} »`;
  $('#flat-text').innerHTML = `<b>Face choisie</b> (en jaune)${f.flat ? '' : ' <span class="m-sub">— surface courbe : on prend le petit morceau touché</span>'}<div class="m-sub">Elle va être tournée vers le bas et posée sur le plateau.</div>`;
  $('#flat-card').hidden = false;
}

function layFlat(scope) {
  const fp = state.flatPick;
  if (!fp) return;
  const p = state.project;
  const owner = fp.owner && find(p, fp.owner);
  const objs = scope === 'one' && owner ? (owner.group ? groupMembers(p, owner.group) : [owner]) : p.objects.slice();
  const why = canTurn(objs);
  if (why) return toast(why, true, 6000);
  let q = rotBetween(fp.n, [0, 0, -1]);
  // On remet la pièce « droite » : le plus long bord de la face suit X ou Y
  // (le plus petit quart de tour possible), pour qu'elle soit bien rangée sur le plateau.
  if (fp.edge) {
    const d = apply3(q, fp.edge);
    let a = (Math.atan2(d[1], d[0]) * 180) / Math.PI;
    a = ((a % 90) + 90) % 90;
    if (a > 45) a -= 90;
    if (Math.abs(a) > 1e-6) q = mul3(axisAngle([0, 0, 1], -a), q);
  }
  let res;
  try { res = turnObjects(objs, q); } catch (e) { return toast(e.message, true); }
  // Puis on pose le tout sur le plateau (le plus bas des formes qui ajoutent à Z = 0)
  const adds = res.filter((r) => r.mode === 'add');
  const zmin = Math.min(...(adds.length ? adds : res).map((r) => r.min[2]));
  change((pr) => storeTurned(pr, res, [0, 0, -zmin]));
  setFlatting(false);
  toast(scope === 'one' && owner ? `« ${owner.group || owner.name} » posée à plat sur la face choisie. ↶ pour annuler.` : 'Pièce posée à plat sur la face choisie. ↶ pour annuler.', false, 5000);
}


// =====================================================================
//  COLLER SUR UNE FACE (v0.10.1) : assemblage
// ---------------------------------------------------------------------
//  On touche la face d'une autre forme : la forme choisie (ou tout son
//  groupe) tourne pour que son dessous se pose à plat sur cette face, et
//  s'y colle. Une forme qui creuse (trou, gravure) s'y enfonce : son
//  dessus affleure la face. La direction « vers l'extérieur » de la face
//  est gardée dans o.up : on peut ensuite faire glisser la forme sur la
//  surface au doigt, la faire tourner sur la face, ou la décoller.
// =====================================================================
const STICK_SINK = 0.05; // une forme qui ajoute entre un peu dans la face (elle fusionne franchement)
const STICK_LIFT = 0.02; // une forme qui creuse dépasse un peu au-dessus (découpe nette)

const stickMembers = (p, o) => (o.group ? groupMembers(p, o.group) : [o]);

// Position, le long de o.up, du côté collé : le plus bas pour une forme qui
// ajoute, le plus haut pour une forme qui creuse
function contactOf(o) {
  const a = flatPoly(o).pos, u = o.up, sub = o.mode !== 'add';
  let m = sub ? -Infinity : Infinity;
  for (let i = 0; i < a.length; i += 3) {
    const s = a[i] * u[0] + a[i + 1] * u[1] + a[i + 2] * u[2];
    if (sub ? s > m : s < m) m = s;
  }
  return m;
}

function startSticking(id) {
  if (state.measuring) setMeasuring(false);
  if (state.flatting) setFlatting(false);
  state.placing = null;
  state.sticking = id;
  placeQuickDel();
  toast('Touche la face (d\'une autre forme) où coller la forme.', false, 5000);
}

// Face d'une autre forme sous le doigt : { point, n, target } (on ignore les formes « skip »)
function surfaceAt(x, y, skip) {
  const { origin, dir } = viewer.pickRay(x, y);
  let best = Infinity, hit = null;
  for (const o of state.project.objects) {
    if (o.mode !== 'add' || skip.has(o.id)) continue;
    let tris;
    try { tris = allTris(o); } catch { continue; }
    const r = rayPick(origin, dir, tris);
    if (r.i >= 0 && r.t < best) { best = r.t; hit = { o, tris, i: r.i }; }
  }
  if (!hit) return null;
  return { point: [0, 1, 2].map((k) => origin[k] + dir[k] * best), n: triNormal(hit.tris, hit.i), target: hit.o };
}

// Calcule la mise en place des formes objs collées au point P d'une face de normale n
function stickPlan(objs, P, n) {
  const u = unit(objs[0].up || [0, 0, 1]);
  const built = objs.map((o) => ({ o, poly: buildShape(o, 0, state.meshes) }));
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const { poly } of built) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], poly.min[k]); max[k] = Math.max(max[k], poly.max[k]); }
  const c = [0, 1, 2].map((k) => (min[k] + max[k]) / 2);
  const adds = built.filter((b) => b.o.mode === 'add');
  const sub = !adds.length;
  let d = sub ? -Infinity : Infinity;
  for (const { poly } of adds.length ? adds : built) {
    const a = poly.pos;
    for (let i = 0; i < a.length; i += 3) {
      const s = (a[i] - c[0]) * u[0] + (a[i + 1] - c[1]) * u[1] + (a[i + 2] - c[2]) * u[2];
      if (sub ? s > d : s < d) d = s;
    }
  }
  const A = c.map((v, k) => v + u[k] * d); // le point de la forme qui touche la face
  const T = P.map((v, k) => v + n[k] * (sub ? STICK_LIFT : -STICK_SINK));
  // Rotation : le repère de l'ancienne face devient celui de la nouvelle
  // (la forme garde le même « sens » sur la face : un texte reste lisible)
  const q = mul3(frameForNormal(n), transpose3(frameForNormal(u)));
  const res = turnObjects(objs, q, A);
  return { res, A, shift: T.map((v, k) => v - A[k]) };
}

function storeStuck(p, plan, n) {
  storeTurned(p, plan.res, plan.shift);
  const up = n.map((v) => Math.round(v * 1e4) / 1e4);
  const vertical = up[2] > 0.9999;
  for (const r of plan.res) { const t = find(p, r.id); if (!t) continue; if (vertical) delete t.up; else t.up = up; }
}

function stickAt(x, y) {
  const id = state.sticking;
  state.sticking = null;
  placeQuickDel();
  const o = find(state.project, id);
  if (!o) return;
  const objs = stickMembers(state.project, o);
  const why = canTurn(objs);
  if (why) return toast(why, true, 6000);
  const s = surfaceAt(x, y, new Set(objs.map((m) => m.id)));
  if (!s) return toast('Pas de face touchée : la forme reste où elle est. (Pour la coller, touche la face d\'une autre forme.)', false, 4500);
  let plan;
  try { plan = stickPlan(objs, s.point, s.n); } catch (e) { return toast(e.message, true); }
  change((p) => storeStuck(p, plan, s.n));
  toast(`« ${o.group || o.name} » collée sur « ${s.target.name} ». Glisse-la au doigt pour la déplacer sur la surface.`, false, 5000);
}

// Glisser au doigt une forme collée : elle suit la surface sous le doigt
function slideOnSurface(d, x, y) {
  const p = state.project, o = find(p, d.id);
  if (!o) return;
  const objs = stickMembers(p, o);
  const s = surfaceAt(x, y, new Set(objs.map((m) => m.id)));
  if (!s) return;
  let plan;
  try { plan = stickPlan(objs, s.point, s.n); } catch { return; }
  storeStuck(p, plan, s.n);
  d.moved = true;
  $('#overlay-dims').textContent = `${o.name} → sur « ${s.target.name} »`;
  updateGhost();
  scheduleCompute();
}

// Tourner la forme collée sur sa face (autour de la direction de la face)
function spinOnFace(o, deg) {
  const p = state.project, objs = stickMembers(p, o);
  const why = canTurn(objs);
  if (why) return toast(why, true, 6000);
  const u = o.up || [0, 0, 1];
  let plan;
  try { plan = stickPlan(objs, [0, 0, 0], u); } catch (e) { return toast(e.message, true); }
  let res;
  try { res = turnObjects(objs, axisAngle(u, deg), plan.A); } catch (e) { return toast(e.message, true); }
  change((pr) => storeTurned(pr, res));
}

// Décoller : la forme se remet droite (son dessous vers le bas), au même endroit
function unstick(o) {
  const p = state.project, objs = stickMembers(p, o);
  const u = o.up || [0, 0, 1];
  let res;
  try { res = turnObjects(objs, transpose3(frameForNormal(u))); } catch (e) { return toast(e.message, true); }
  // Si elle passe sous le plateau en se redressant, on la remonte dessus
  const zmin = Math.min(...res.filter((r) => r.mode === 'add').map((r) => r.min[2]));
  change((pr) => { storeTurned(pr, res, [0, 0, zmin < 0 ? -zmin : 0]); for (const r of res) delete find(pr, r.id).up; });
}

function stickSection(o) {
  const sec = el('div', { class: 'section' }, el('h4', { textContent: 'Coller sur une face' }));
  sec.append(el('button', { class: 'ghost-btn', textContent: `🧲 Coller ${o.group ? `le groupe « ${o.group} »` : 'cette forme'} sur une face…`, onclick: () => startSticking(o.id) }));
  if (o.up) {
    sec.append(el('p', { class: 'hint small', textContent: 'Collée sur une face. Fais-la glisser au doigt : elle suit la surface. Tourne-la sur la face :' }));
    sec.append(el('div', { class: 'align-row' }, el('b', { textContent: '' }),
      el('button', { textContent: '⟲ 90°', onclick: () => spinOnFace(o, 90) }),
      el('button', { textContent: '⟲ 15°', onclick: () => spinOnFace(o, 15) }),
      el('button', { textContent: '⟳ 15°', onclick: () => spinOnFace(o, -15) }),
      el('button', { textContent: '⟳ 90°', onclick: () => spinOnFace(o, -90) })));
    sec.append(el('button', { class: 'ghost-btn', textContent: '⊕ Centrer sur la face', onclick: () => centerOnFace(o) }));
    sec.append(el('button', { class: 'ghost-btn', textContent: '↥ Décoller (remettre la forme droite)', onclick: () => unstick(o) }));
  } else {
    sec.append(el('button', { class: 'ghost-btn', textContent: '⊕ Centrer sur la face du dessous', onclick: () => centerOnFace(o) }));
    sec.append(el('p', { class: 'hint small', textContent: 'Touche ensuite la face d\'une autre forme (même un fichier importé) : la forme s\'y pose à plat, dans le bon sens, et s\'y colle. Un trou ou une gravure s\'enfonce dans la face.' }));
  }
  return sec;
}


// =====================================================================
//  OUTILS TOUT FAITS (v0.11) : les modèles, à ajouter à n'importe quelle pièce
// ---------------------------------------------------------------------
//  Charnière, clip, plaque à texte, plots de vis… : les formes du modèle
//  sont ajoutées au projet en cours (même une pièce importée), réunies
//  dans un groupe pour bouger ensemble. Chaque forme garde o.tool =
//  { id, kind, key, v } : on peut ensuite changer les réglages de
//  l'outil, ses formes sont refaites au même endroit, même collées de
//  biais sur une face.
//  Une forme du modèle marquée « apart » (ex. les lettres à coller d'une
//  plaque à incruster) reste à part, posée sur le plateau.
// =====================================================================
const toolShapes = (kind, v) => TEMPLATES[kind].build(v).map((o) => ({ rot: [0, 0, 0], useJeu: true, ...o }));

// L'ancien modèle « Plaque à incruster » est la plaque prénom en style « en creux »
const toolDefaults = (kind) => ({ ...tplDefaults(kind), ...(kind === 'incruste' ? { style: 'incruste' } : {}) });
const toolParams = (kind, v) => TEMPLATES[kind].params.filter((prm) => (!prm.when || prm.when(v)) && !(kind === 'incruste' && prm.k === 'style'));

function insertTool(kind) {
  const T = TEMPLATES[kind], p = state.project;
  const v = toolDefaults(kind);
  let shapes;
  try { shapes = toolShapes(kind, v); } catch (e) { return toast(e.message, true); }
  const label = T.toolLabel || T.label;
  const n = new Set(p.objects.filter((o) => o.tool?.kind === kind).map((o) => o.tool.id)).size + 1;
  const name = `${label} ${n}`, id = uid();
  // Posé sur le plateau, à droite de la pièce actuelle
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const o of shapes) { const b = buildShape(o, 0, state.meshes); for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], b.min[k]); max[k] = Math.max(max[k], b.max[k]); } }
  const starter = onlyStarter() && shapes.some((o) => o.mode !== 'sub');
  const others = !starter && p.objects.some((o) => o.mode === 'add');
  const dx = others && state.resultBox ? state.resultBox.max[0] + 10 - min[0] : -(min[0] + max[0]) / 2;
  const dy = -(min[1] + max[1]) / 2;
  const objs = shapes.map((o) => {
    const c = { ...o, id: uid(), pos: [round2(o.pos[0] + dx), round2(o.pos[1] + dy), o.pos[2]], tool: { id, kind, key: o.key, v } };
    delete c.key;
    delete c.apart;
    if (!o.apart) c.group = name;
    else c.name = `${c.name} (${name})`;
    return c;
  });
  change((pr) => { if (starter) pr.objects = []; pr.objects.push(...objs); });
  const first = objs.find((o) => o.group) || objs[0];
  select(first.id, true);
  state.frameNext = true;
  if (others) {
    startSticking(first.id);
    toast(`« ${name} » ajouté. Touche la face où le poser (ou à côté de la pièce pour le laisser sur le plateau). Ses réglages sont dans l'onglet Cotes.`, false, 7000);
  } else toast(`« ${name} » ajouté. Ses réglages sont dans l'onglet Cotes.${starter ? ` ${STARTER_GONE}` : ''}`, false, 5000);
}

// Refait les formes d'un outil avec de nouveaux réglages, au même endroit
function rebuildTool(toolId, v) {
  const p = state.project;
  const members = p.objects.filter((o) => o.tool?.id === toolId);
  if (!members.length) return;
  const { kind } = members[0].tool, oldV = members[0].tool.v;
  let fresh, old;
  try { fresh = toolShapes(kind, v); old = toolShapes(kind, oldV); } catch (e) { toast(e.message, true); return renderDims(); }
  const bad = templateProblem(fresh);
  if (bad) { toast(`Réglage impossible avec les autres valeurs de l'outil (${bad}).`, true, 5000); return renderDims(); }
  // Où est l'outil ? On compare une de ses formes (l'« ancre ») à sa place d'origine
  const anchor = members.find((m) => !old.find((o) => o.key === m.tool.key)?.apart && old.some((o) => o.key === m.tool.key));
  const oldA = anchor && old.find((o) => o.key === anchor.tool.key);
  let q = [1, 0, 0, 0, 1, 0, 0, 0, 1], t = [0, 0, 0];
  if (anchor) {
    q = mul3(rotMatrix(anchor.rot), transpose3(rotMatrix(oldA.rot)));
    const r = turnObjects([oldA], q, [0, 0, 0])[0];
    t = anchor.pos.map((x, k) => x - r.pos[k]);
  }
  const solid = fresh.filter((o) => !o.apart);
  const placed = new Map(turnObjects(solid, q, [0, 0, 0]).map((r, i) => [solid[i].key, r]));
  // Les formes « à part » gardent leur décalage sur le plateau
  const apartShift = (() => {
    const m = members.find((x) => old.find((o) => o.key === x.tool.key)?.apart);
    const o = m && old.find((y) => y.key === m.tool.key);
    return o ? m.pos.map((x, k) => x - o.pos[k]) : [0, 0, 0];
  })();
  const first = members[0], group = members.find((m) => m.group)?.group, up = anchor?.up;
  const byKey = new Map(members.map((m) => [m.tool.key, m]));
  const objs = fresh.map((o) => {
    const prev = byKey.get(o.key);
    const c = { ...o, id: prev?.id || uid(), tool: { id: toolId, kind, key: o.key, v } };
    delete c.key;
    if (o.apart) {
      delete c.apart;
      c.pos = o.pos.map((x, k) => round2(x + apartShift[k]));
      c.name = `${c.name} (${group || TEMPLATES[kind].label})`;
    } else {
      const r = placed.get(o.key);
      c.rot = r.rot;
      c.pos = r.pos.map((x, k) => round2(x + t[k]) || 0);
      if (group) c.group = group;
      if (up) c.up = up;
    }
    return c;
  });
  change((pr) => {
    const at = pr.objects.findIndex((o) => o.id === first.id);
    const rest = pr.objects.filter((o) => o.tool?.id !== toolId);
    rest.splice(Math.min(at, rest.length), 0, ...objs);
    pr.objects = rest;
  });
}

function toolSection(o) {
  const T = TEMPLATES[o.tool.kind];
  if (!T) return el('div');
  const sec = el('div', { class: 'section' }, el('h4', { textContent: `Outil : ${T.toolLabel || T.label}` }));
  sec.append(el('p', { class: 'hint small', textContent: 'Change un réglage : toutes les formes de l\'outil sont refaites, au même endroit (même collées sur une face). Les retouches faites à la main sur une de ses formes sont alors perdues.' }));
  const v = o.tool.v;
  const set = (k) => (x) => rebuildTool(o.tool.id, { ...v, [k]: x });
  for (const prm of toolParams(o.tool.kind, v)) {
    const val = v[prm.k] ?? prm.def;
    if (prm.kind === 'color') sec.append(colorRow(prm.label, val, set(prm.k)));
    else if (prm.kind) sec.append(fieldRow(prm.label, prm.kind, val, prm.options, set(prm.k)));
    else {
      sec.append(numRow(prm.label, val, prm.unit ?? 'mm', prm.step || 1, (x) => {
        if (!(x >= 0) || x > 2000) { toast('Valeur invalide.', true); return renderDims(); }
        set(prm.k)(x);
      }));
      if (prm.help) sec.append(el('p', { class: 'hint small row-help', textContent: prm.help }));
    }
  }
  sec.append(el('button', { class: 'ghost-btn', textContent: 'Garder ces formes telles quelles (ne plus les régler comme un outil)', onclick: () => {
    const id = o.tool.id;
    change((p) => { for (const m of p.objects) if (m.tool?.id === id) delete m.tool; });
  } }));
  return sec;
}


// =====================================================================
//  VUE EN COUPE (v0.13) : un plan tranche la vue pour voir l'intérieur
// ---------------------------------------------------------------------
//  Rien n'est modifié dans la pièce : seule la vue est coupée (la puce
//  graphique n'affiche pas ce qui est d'un côté du plan). L'intérieur de
//  la matière apparaît en rouge sombre.
// =====================================================================
function setSection(on) {
  state.section = on ? { axis: 2, flip: false, auto: true } : null;
  $('#section-btn').classList.toggle('active', !!on);
  $('#section-card').hidden = !on;
  if (on) {
    $('#section-range').value = 500;
    for (const x of $$('#section-axis [data-axis]')) x.classList.toggle('on', x.dataset.axis === '2');
  }
  applySection();
}

function applySection() {
  const s = state.section;
  if (!s) { viewer.setClip(null); return; }
  const b = state.resultBox || { min: [-50, -50, 0], max: [50, 50, 50] };
  const t = +$('#section-range').value / 1000;
  const at = b.min[s.axis] + (b.max[s.axis] - b.min[s.axis]) * t;
  s.at = at;
  // Au départ, on enlève le côté tourné vers toi : on voit dedans
  if (s.auto) { s.flip = viewer.eye()[s.axis] < at; s.auto = false; }
  viewer.setClip({ axis: s.axis, at, flip: s.flip });
  $('#section-val').textContent = `${'XYZ'[s.axis]} = ${fmt(round2(at))} mm`;
}

// =====================================================================
//  CENTRER SUR LA FACE (v0.13) : une forme collée va au milieu de sa face
// =====================================================================
function centerOnFace(o) {
  const p = state.project, objs = stickMembers(p, o);
  const why = canTurn(objs);
  if (why) return toast(why, true, 6000);
  const n = unit(o.up || [0, 0, 1]);
  let plan;
  try { plan = stickPlan(objs, [0, 0, 0], n); } catch (e) { return toast(e.message, true); }
  // Le point collé, puis la face juste dessous (sur les autres formes)
  const skip = new Set(objs.map((m) => m.id));
  const A = plan.A;
  const from = A.map((v, k) => v + n[k] * 2);
  const back = n.map((v) => -v);
  const hitOn = (origin) => {
    let best = Infinity, hit = null;
    for (const t of p.objects) {
      if (t.mode !== 'add' || skip.has(t.id)) continue;
      let tris; try { tris = allTris(t); } catch { continue; }
      const r = rayPick(origin, back, tris);
      if (r.i >= 0 && r.t < best) { best = r.t; hit = { t, tris, i: r.i, point: origin.map((v, k) => v + back[k] * r.t) }; }
    }
    return hit;
  };
  const h = hitOn(from);
  if (!h) return toast('Pas de face trouvée sous la forme : colle-la d\'abord sur une face (🧲).', true, 5000);
  // La face entière (triangles voisins dans le même plan, ou la même surface courbe)
  let region = [h.i];
  try {
    const r = analyze(h.tris, h.i, h.point);
    if (r.kind === 'plane') { const m = triNormal(h.tris, h.i); region = r.region.filter((j) => { const q = triNormal(h.tris, j); return q[0] * m[0] + q[1] * m[1] + q[2] * m[2] > 0.999; }); }
    else region = r.region;
  } catch { /* face réduite au triangle */ }
  // Milieu de la face (moyenne pondérée par la surface des triangles)
  const c = [0, 0, 0];
  let area = 0;
  for (const j of region) {
    const k = j * 9, t = h.tris;
    const u = [t[k + 3] - t[k], t[k + 4] - t[k + 1], t[k + 5] - t[k + 2]], v = [t[k + 6] - t[k], t[k + 7] - t[k + 1], t[k + 8] - t[k + 2]];
    const a = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
    for (let q = 0; q < 3; q++) c[q] += a * (t[k + q] + t[k + 3 + q] + t[k + 6 + q]) / 3;
    area += a;
  }
  if (!area) return;
  const mid = c.map((v) => v / area);
  // Sur une surface courbe, le milieu est dans la matière : on revient sur la surface
  const size = Math.hypot(...[0, 1, 2].map((k) => (state.resultBox ? state.resultBox.size[k] : 100)));
  const g = hitOn(mid.map((v, k) => v + n[k] * size));
  const P = g && region.includes(g.i) && g.t === h.t ? g.point : mid;
  const nn = g && g.t === h.t ? triNormal(g.tris, g.i) : n;
  let plan2;
  try { plan2 = stickPlan(objs, P, nn); } catch (e) { return toast(e.message, true); }
  change((pr) => storeStuck(pr, plan2, nn));
  toast(`« ${o.group || o.name} » centrée sur la face de « ${h.t.name} ».`);
}


// =====================================================================
//  MES OUTILS (v0.14) : un groupe enregistré, réutilisable partout
// ---------------------------------------------------------------------
//  Les formes du groupe sont rangées « droites » (décollées de leur face),
//  posées sur le plateau et centrées, dans les réglages du téléphone
//  (state.settings.myTools). Un fichier importé du groupe est recopié à
//  part (IndexedDB, id « tool-… ») : supprimer un projet ne l'efface pas.
// =====================================================================
async function saveMyTool(groupName) {
  const p = state.project;
  const members = groupMembers(p, groupName);
  if (!members.length) return;
  const why = canTurn(members);
  if (why) return toast(why, true, 6000);
  const name = prompt('Nom de l\'outil :', groupName);
  if (!name || !name.trim()) return;
  // Remise droite (si collé sur une face), puis posé au centre du plateau
  const u = members[0].up || [0, 0, 1];
  let res;
  try { res = turnObjects(members, transpose3(frameForNormal(u))); } catch (e) { return toast(e.message, true); }
  const adds = res.filter((r) => r.mode === 'add');
  const ref = adds.length ? adds : res;
  const min = [0, 1, 2].map((k) => Math.min(...ref.map((r) => r.min[k]))), max = [0, 1, 2].map((k) => Math.max(...ref.map((r) => r.max[k])));
  const shift = [-(min[0] + max[0]) / 2, -(min[1] + max[1]) / 2, -min[2]];
  busy('Enregistrement de l\'outil…');
  try {
    const objects = [];
    for (const m of members) {
      const r = res.find((x) => x.id === m.id);
      const c = JSON.parse(JSON.stringify(m));
      for (const k of ['id', 'group', 'up', 'tool', 'ex']) delete c[k];
      c.rot = r.rot;
      c.pos = r.pos.map((v, k) => round2(v + shift[k]) || 0);
      if (c.type === 'mesh') {
        const meshId = `tool-${uid()}`;
        await db.putMesh(meshId, state.meshes.get(m.meshId).tris);
        c.meshId = meshId;
      }
      objects.push(c);
    }
    const list = state.settings.myTools || [];
    list.push({ id: uid(), name: name.trim(), objects });
    state.settings.myTools = list;
    db.saveSettings(state.settings);
    renderMyTools();
    toast(`« ${name.trim()} » ajouté à « Mes outils » (onglet Mallette). Il est utilisable dans tous tes projets.`, false, 5000);
  } catch (e) {
    toast(`Enregistrement impossible : ${e.message}`, true);
  } finally { busy(); }
}

function renderMyTools() {
  const box = $('#my-tools');
  const list = state.settings.myTools || [];
  box.replaceChildren();
  $('#my-tools-empty').hidden = list.length > 0;
  for (const t of list) {
    box.append(el('div', { class: 'tool' },
      el('button', { 'data-mytool': t.id, onclick: () => insertMyTool(t.id) }, el('span', { textContent: '★' }), document.createTextNode(t.name)),
      el('button', { class: 'help-btn mytool-del', textContent: '✕', 'aria-label': `Supprimer l'outil ${t.name}`, title: 'Supprimer cet outil', onclick: () => deleteMyTool(t.id) })));
  }
}

async function deleteMyTool(id) {
  const list = state.settings.myTools || [];
  const t = list.find((x) => x.id === id);
  if (!t || !confirm(`Supprimer l'outil « ${t.name} » ? (Les projets qui l'utilisent ne changent pas.)`)) return;
  await db.deleteMeshes(t.objects.filter((o) => o.meshId).map((o) => o.meshId)).catch(() => {});
  state.settings.myTools = list.filter((x) => x.id !== id);
  db.saveSettings(state.settings);
  renderMyTools();
}

async function insertMyTool(id) {
  const t = (state.settings.myTools || []).find((x) => x.id === id);
  if (!t) return;
  const p = state.project;
  const n = p.objects.filter((o) => o.group && o.group.startsWith(t.name)).map((o) => o.group);
  const name = `${t.name} ${new Set(n).size + 1}`;
  const starter = onlyStarter() && t.objects.some((o) => o.mode !== 'sub');
  const others = !starter && p.objects.some((o) => o.mode === 'add');
  const objs = [];
  try {
    for (const o of t.objects) {
      const c = JSON.parse(JSON.stringify(o));
      c.id = uid();
      c.group = name;
      if (c.type === 'mesh') {
        const tris = await db.getMesh(o.meshId);
        if (!tris) throw new Error('fichier de l\'outil introuvable');
        c.meshId = uid();
        await db.putMesh(c.meshId, tris);
        registerMesh(c.meshId, tris);
      }
      objs.push(c);
    }
    // Posé à droite de la pièce actuelle
    if (others && state.resultBox) {
      const minX = Math.min(...objs.map((o) => buildShape(o, 0, state.meshes).min[0]));
      const dx = state.resultBox.max[0] + 10 - minX;
      for (const c of objs) c.pos[0] = round2(c.pos[0] + dx);
    }
  } catch (e) { return toast(`Outil inutilisable : ${e.message}`, true); }
  change((pr) => { if (starter) pr.objects = []; pr.objects.push(...objs); });
  select(objs[0].id, true);
  state.frameNext = true;
  if (others) {
    startSticking(objs[0].id);
    toast(`« ${name} » ajouté. Touche la face où le poser (ou à côté de la pièce pour le laisser sur le plateau).`, false, 6000);
  } else toast(`« ${name} » ajouté.${starter ? ` ${STARTER_GONE}` : ''}`);
}

// =====================================================================
//  OUTIL MESURER
// =====================================================================
function setMeasuring(on) {
  if (on && state.flatting) setFlatting(false);
  state.measuring = on;
  state.lastPoint = null;
  state.lastHole = null;
  $('#measure-btn').classList.toggle('active', on);
  $('#measure-card').hidden = true;
  if (on) {
    viewer.setGhost(null);
    toast('Mesurer : touche un trou, un cylindre ou une face de la pièce.');
  } else updateGhost();
}

const axisName = (a) => {
  const big = a.map(Math.abs);
  const k = big.indexOf(Math.max(...big));
  if (big[k] > 0.999) return k === 2 ? 'vertical (Z)' : `horizontal (${'XY'[k]})`;
  return `incliné (${a.map((v) => fmt(v)).join(' ; ')})`;
};

function measureAt(x, y) {
  const tris = state.result;
  if (!tris.length) return;
  const { origin, dir } = viewer.pickRay(x, y);
  const { t, i } = rayPick(origin, dir, tris);
  if (i < 0) { $('#measure-card').hidden = true; viewer.setGhost(null); return; }
  const point = [0, 1, 2].map((k) => origin[k] + dir[k] * t);
  const r = analyze(tris, i, point);
  viewer.setGhost(regionTris(tris, r.region), [1, 0.84, 0.2]);

  const lines = [];
  state.lastHole = null;
  if (r.kind === 'cyl') {
    const c = r.base;
    lines.push(`<b>${r.hole ? 'Trou' : 'Cylindre'} Ø ${fmt(r.D)} mm</b> · ${r.hole ? 'profondeur' : 'hauteur'} ${fmt(r.depth)} mm`);
    // Détail de chaque partie : paroi droite, fraisure (cône)
    for (const g of r.segments) {
      if (g.type === 'cone') lines.push(`<span class="m-sub">• Fraisure (cône) : Ø ${fmt(2 * g.r0)} → Ø ${fmt(2 * g.r1)} sur ${fmt(g.s1 - g.s0)} mm</span>`);
      else if (r.segments.length > 1) lines.push(`<span class="m-sub">• Paroi droite : Ø ${fmt(2 * g.r0)} sur ${fmt(g.s1 - g.s0)} mm</span>`);
    }
    lines.push(`<span class="m-sub">Centre (bas) : X ${fmt(c[0])} · Y ${fmt(c[1])} · Z ${fmt(c[2])} — axe ${axisName(r.axis)}</span>`);
    if (r.hole) state.lastHole = r;
  } else {
    const n = r.normal;
    if (Math.abs(n[2]) > 0.999) lines.push(`<b>Face plane ${n[2] > 0 ? 'du dessus' : 'du dessous'}</b> · hauteur Z = ${fmt(point[2])} mm`);
    else lines.push(`<b>Face plane</b> · orientée (${n.map((v) => fmt(v)).join(' ; ')})`);
  }
  lines.push(`<span class="m-sub">Point touché : X ${fmt(point[0])} · Y ${fmt(point[1])} · Z ${fmt(point[2])}</span>`);
  if (state.lastPoint) {
    const d = point.map((v, k) => v - state.lastPoint[k]);
    lines.push(`Distance depuis le point précédent : <b>${fmt(Math.hypot(...d))} mm</b> <span class="m-sub">(ΔX ${fmt(d[0])} · ΔY ${fmt(d[1])} · ΔZ ${fmt(d[2])})</span>`);
  }
  state.lastPoint = point;
  $('#measure-text').innerHTML = lines.map((l) => `<div>${l}</div>`).join('');
  $('#plug-btn').hidden = !state.lastHole;
  $('#fill-btn').hidden = false;
  $('#plug-btn').textContent = state.lastHole ? `Boucher ce trou (Ø ${fmt(round2(state.lastHole.D + PLUG_EXTRA))})` : '';
  $('#measure-card').hidden = false;
}

// Crée un cylindre qui remplit exactement le trou mesuré
// Crée un pavé « remplissage » centré sur le point touché
function fillHere() {
  const P = state.lastPoint;
  if (!P) return;
  const p = state.project;
  const count = p.objects.filter((o) => o.name.startsWith('Remplissage')).length + 1;
  const obj = {
    id: uid(), type: 'box', name: `Remplissage ${count}`, mode: 'add', part: 0, clip: true,
    p: { L: 10, l: 10, H: 10, r: 0, c: 0, cb: 0 }, f: { edge: 'chamfer' },
    pos: P.map((v) => round2(v)), rot: [0, 0, 0], useJeu: true,
  };
  setMeasuring(false);
  change((pr) => pr.objects.push(obj));
  select(obj.id, true);
  toast('Remplissage ajouté : agrandis-le dans les Cotes pour couvrir tout le creux.', false, 5000);
}

function plugHole() {
  const h = state.lastHole;
  if (!h) return;
  const a = h.axis;
  const rot = rotationForAxis(a); // l'axe Z de la forme suit l'axe du trou
  const p = state.project;
  const count = p.objects.filter((o) => o.name.startsWith('Bouchon')).length + 1;
  // Un morceau de bouchon par partie du trou (paroi droite, fraisure…),
  // chacun un peu plus large que le trou pour bien fusionner avec la matière.
  const objs = h.segments.map((g, i) => {
    const H = round2(Math.max(0.1, g.s1 - g.s0));
    const rB = g.r0 + PLUG_EXTRA / 2, rT = g.r1 + PLUG_EXTRA / 2;
    // La position d'une forme = centre de sa boîte englobante. Pour un cône
    // incliné, ce centre n'est pas au milieu de l'axe : on calcule l'écart.
    const off = [0, 1, 2].map((k) => {
      const sk = Math.sqrt(Math.max(0, 1 - a[k] * a[k]));
      const lo = Math.min(-a[k] * H / 2 - rB * sk, a[k] * H / 2 - rT * sk);
      const hi = Math.max(-a[k] * H / 2 + rB * sk, a[k] * H / 2 + rT * sk);
      return (lo + hi) / 2;
    });
    const mid = [0, 1, 2].map((k) => round2(h.base[k] + a[k] * ((g.s0 + g.s1) / 2) + off[k]));
    const name = h.segments.length > 1 ? `Bouchon ${count}${'abcdef'[i] || i}` : `Bouchon ${count}`;
    if (g.type === 'cone')
      return { id: uid(), type: 'cone', name, mode: 'add', part: 0, p: { D1: round2(2 * g.r0 + PLUG_EXTRA), D2: round2(2 * g.r1 + PLUG_EXTRA), H }, pos: mid, rot, useJeu: true };
    return { id: uid(), type: 'cyl', name, mode: 'add', part: 0, p: { D: round2(2 * g.r0 + PLUG_EXTRA), H, Di: 0, c: 0, cb: 0 }, pos: mid, rot, useJeu: true };
  });
  setMeasuring(false);
  change((pr) => pr.objects.push(...objs));
  select(objs[0].id);
  toast(objs.length > 1 ? `Trou bouché : ${objs.length} formes ajoutées (paroi + fraisure).` : `Trou bouché : cylindre Ø ${fmt(objs[0].p.D)} × ${fmt(objs[0].p.H)} mm ajouté.`);
}

// --- Export -----------------------------------------------------------
function safeFileName(s) {
  const clean = s.normalize('NFKC').replace(/[^\p{L}\p{N} ._-]/gu, '_').trim();
  return clean || 'piece';
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function exportAs(kind) {
  if (!state.result.length) return toast('La pièce est vide : rien à exporter.', true);
  const name = safeFileName($('#export-name').value || state.project.name);
  busy('Préparation du fichier…');
  await nextFrame();
  try {
    let blob;
    if (kind === 'stl') {
      // STL : tout fusionné en un seul bloc
      state.lastOpen = 0;
      blob = writeSTL(await computeUnion(), name);
    } else {
      // 3MF : une pièce par couleur (le trancheur peut donner un filament à chacune)
      const h = await healTris(state.parts.map((p) => p.tris));
      state.lastOpen = h.open;
      // les lettres à coller emboîtées (aperçu) flotteraient au-dessus du plateau : on les repose à plat pour l'impression
      state.parts.forEach((p, i) => {
        if (p.body !== 'lettres') return;
        const a = h.arrays[i]; let mz = Infinity;
        for (let k = 2; k < a.length; k += 3) mz = Math.min(mz, a[k]);
        if (mz > 0.01 && mz < Infinity) { h.arrays[i] = a.map((x, k) => (k % 3 === 2 ? x - mz : x)); }
      });
      blob = write3MF(state.parts.map((p, i) => ({ name: `${partName(p.part)}${p.body ? ` (${p.body})` : ''}`, tris: h.arrays[i], color: partHex(p.part) })), name);
    }
    download(blob, `${name}.${kind}`);
    toast(`${name}.${kind} enregistré dans Téléchargements.${state.lastOpen ? OPEN_WARN : ''}`);
  } catch (e) {
    toast(`Export impossible : ${e.message}`, true);
  } finally {
    busy();
  }
}

function leaveCutPreview() {
  if (!state.cutPreview) return;
  state.cutPreview = false;
  scheduleCompute(); // recalcule et réaffiche la pièce (et rétablit l'alerte du plateau)
}

function selectTab(name) {
  if (name !== 'export') leaveCutPreview();
  if (name === 'export' && state.resultBox && !$('#cut-at').value) cutDefaultAt();
  // Pièce plus grande que le plateau : la découpe s'ouvre d'elle-même
  if (name === 'export' && !$('#overlay-warn').hidden && $('#overlay-warn').textContent === 'Dépasse du plateau') $('#cut-box').open = true;
  // Chaque onglet garde sa position de défilement
  const from = $('.tab.active')?.dataset.tab;
  const top = $('.panels').scrollTop;
  for (const t of $$('.tab')) t.classList.toggle('active', t.dataset.tab === name);
  for (const p of $$('.panel')) p.hidden = p.id !== `panel-${name}`;
  if (from !== name) rememberScroll($('.panels'), from, name, top);
}

// =====================================================================
//  BRANCHEMENT DES BOUTONS
// =====================================================================
function bindUI() {
  $('#version').textContent = `v${VERSION}`;

  $('#new-btn').addEventListener('click', newProject);
  $('#font-input').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) importFont(f); else pendingFontSet = null;
  });
  $('#font-add-btn').addEventListener('click', () => importFontThen(null));
  renderFontList();
  for (const b of $$('[data-template]')) b.addEventListener('click', () => newFromTemplate(b.dataset.template));
  $('#file-input').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) importAsProject(f);
  });
  $('#file-add').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (f) importIntoProject(f);
  });

  $('#back-btn').addEventListener('click', () => history.back());
  window.addEventListener('popstate', () => { if (!$('#editor').hidden) showLibrary(); });

  $('#project-name').addEventListener('change', (e) => {
    const v = e.target.value.trim();
    if (!v) { e.target.value = state.project.name; return; }
    state.project.name = v;
    $('#export-name').value = v;
    saveSoon();
  });

  $('#undo-btn').addEventListener('click', () => undoRedo(state.undo, state.redo));
  $('#redo-btn').addEventListener('click', () => undoRedo(state.redo, state.undo));

  for (const t of $$('.tab')) t.addEventListener('click', () => selectTab(t.dataset.tab));
  for (const b of $$('[data-add]')) b.addEventListener('click', () => addShape(b.dataset.add));
  renderMyTools();
  for (const [kind, T] of Object.entries(TEMPLATES)) {
    $('#tool-kits').append(el('button', { 'data-kit': kind, onclick: () => insertTool(kind) }, el('span', { textContent: T.icon }), document.createTextNode(T.toolLabel || T.label)));
  }
  initToolboxHelp();
  paintIcons();
  foldSections($('#panel-tools'));
  if (allOpen()) $('#cut-box').open = true;
  initHintClamp($('.panels'));
  // Petite vibration quand on touche un bouton important
  document.addEventListener('pointerdown', (e) => { if (e.target.closest('.toolbox button, .toolbox label, .tab, .sel-bar button, .view-btn, .view-menu button, .primary')) buzz(); });

  // Jeu de la pièce
  const setJeu = (v) => {
    if (!(v >= 0 && v <= 5)) { toast('Jeu entre 0 et 5 mm.', true); $('#jeu-input').value = fmt(state.project.jeu); return; }
    change((p) => (p.jeu = round2(v)), { rebuildForm: true });
    $('#jeu-input').value = fmt(state.project.jeu);
  };
  $('#jeu-input').addEventListener('change', (e) => setJeu(parseNum(e.target.value)));
  for (const b of $$('[data-jeu]')) b.addEventListener('click', () => setJeu(round2(state.project.jeu + 0.05 * +b.dataset.jeu)));

  for (const input of $$('input')) {
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  }

  $('#frame-btn').addEventListener('click', () => viewer.frame());
  $('#measure-btn').addEventListener('click', () => setMeasuring(!state.measuring));
  $('#measure-close').addEventListener('click', () => setMeasuring(false));
  $('#plug-btn').addEventListener('click', plugHole);
  $('#quick-del').addEventListener('click', quickDelete);
  $('#sel-dup').addEventListener('click', () => { if (selected() && !selected().tpl) duplicate(); });
  $('#sel-add').addEventListener('click', () => setSelMode('add'));
  $('#sel-sub').addEventListener('click', () => setSelMode('sub'));
  $('#sel-name').addEventListener('click', () => selectTab('dims'));
  // Menu ⋯ de la vue : transparence, poser à plat, coupe
  const menu = $('#view-menu'), more = $('#more-btn');
  const openMenu = (on) => { menu.hidden = !on; more.classList.toggle('active', on); more.setAttribute('aria-expanded', String(on)); };
  more.addEventListener('click', (e) => { e.stopPropagation(); openMenu(menu.hidden); });
  for (const b of menu.querySelectorAll('button')) b.addEventListener('click', () => openMenu(false));
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !e.target.closest('#view-menu, #more-btn')) openMenu(false); });
  // Petit point orange sur ⋯ quand un de ses outils est en marche
  const dot = () => more.classList.toggle('has-on', [...menu.querySelectorAll('button')].some((b) => b.classList.contains('active')));
  new MutationObserver(dot).observe(menu, { subtree: true, attributes: true, attributeFilter: ['class'] });
  $('#fill-btn').addEventListener('click', fillHere);
  $('#xray-btn').addEventListener('click', () => setXray(!state.xray));
  $('#flat-btn').addEventListener('click', () => setFlatting(!state.flatting));
  $('#flat-all').addEventListener('click', () => layFlat('all'));
  $('#flat-one').addEventListener('click', () => layFlat('one'));
  $('#flat-close').addEventListener('click', () => setFlatting(false));
  $('#views-btn').addEventListener('click', () => { const b = $('#views-bar'); b.hidden = !b.hidden; $('#views-btn').classList.toggle('active', !b.hidden); });
  for (const b of $$('[data-view]')) b.addEventListener('click', () => { viewer.setView(b.dataset.view); $('#views-bar').hidden = true; $('#views-btn').classList.remove('active'); });
  $('#section-btn').addEventListener('click', () => setSection(!state.section));
  $('#section-close').addEventListener('click', () => setSection(false));
  $('#section-flip').addEventListener('click', () => { state.section.flip = !state.section.flip; applySection(); });
  $('#section-range').addEventListener('input', applySection);
  for (const b of $$('#section-axis [data-axis]')) b.addEventListener('click', () => {
    state.section.axis = +b.dataset.axis; $('#section-range').value = 500; state.section.auto = true;
    for (const x of $$('#section-axis [data-axis]')) x.classList.toggle('on', x === b);
    applySection();
  });

  // Poignée pour régler la taille de la vue 3D / du panneau de commandes
  const editor = $('#editor');
  const applyLayout = () => {
    editor.style.setProperty('--view-h', `${state.settings.viewH || 46}dvh`);
    editor.classList.toggle('folded', !!state.settings.folded);
    $('#fold-btn').textContent = state.settings.folded ? '▴ Afficher les commandes' : '▾';
    viewer?.requestRender();
  };
  applyLayout();
  const grip = $('#resizer');
  let startY = null, startH = 0;
  grip.addEventListener('pointerdown', (e) => {
    if (e.target.id === 'fold-btn') return;
    grip.setPointerCapture(e.pointerId);
    startY = e.clientY;
    startH = $('.view-wrap').getBoundingClientRect().height;
  });
  grip.addEventListener('pointermove', (e) => {
    if (startY === null) return;
    const h = Math.max(140, Math.min(window.innerHeight - 160, startH + e.clientY - startY));
    state.settings.viewH = Math.round((h / window.innerHeight) * 1000) / 10;
    state.settings.folded = false;
    applyLayout();
  });
  const endGrip = () => { if (startY !== null) { startY = null; db.saveSettings(state.settings); } };
  grip.addEventListener('pointerup', endGrip);
  grip.addEventListener('pointercancel', endGrip);
  $('#fold-btn').addEventListener('click', () => { state.settings.folded = !state.settings.folded; db.saveSettings(state.settings); applyLayout(); });
  $$('.tab').forEach((t) => t.addEventListener('click', () => { if (state.settings.folded) { state.settings.folded = false; db.saveSettings(state.settings); applyLayout(); } }));
  $('#export-stl').addEventListener('click', () => exportAs('stl'));
  $('#export-3mf').addEventListener('click', () => exportAs('3mf'));
  $('#cut-axis').addEventListener('change', cutDefaultAt);
  $('#cut-preview').addEventListener('click', () => doCut('preview'));
  $('#cut-stl').addEventListener('click', () => doCut('stl'));
  $('#cut-3mf').addEventListener('click', () => doCut('3mf'));

  // Réglages : tolérance d'impression par défaut (nouvelles pièces)
  const jd = $('#jeu-default');
  jd.value = fmt(state.settings.jeu ?? 0.2);
  jd.addEventListener('change', () => {
    const v = parseNum(jd.value);
    if (v >= 0 && v <= 5) { state.settings.jeu = round2(v); db.saveSettings(state.settings); }
    jd.value = fmt(state.settings.jeu ?? 0.2);
  });
  // Boutons de jeu usuels dans l'éditeur
  for (const [label, v] of [['Serré 0,1', 0.1], ['Normal 0,2', 0.2], ['Large 0,3', 0.3], ['Très large 0,4', 0.4]]) {
    $('#jeu-presets').append(el('button', { class: 'mini', textContent: label, onclick: () => setJeu(v) }));
  }
  $('#jeu-presets').append(el('button', { class: 'mini', textContent: '★ Jeu par défaut', title: 'Utiliser ce jeu pour les nouvelles pièces', onclick: () => {
    state.settings.jeu = state.project.jeu; db.saveSettings(state.settings); jd.value = fmt(state.settings.jeu);
    toast(`Jeu par défaut : ${fmt(state.settings.jeu)} mm pour les nouvelles pièces.`);
  } }));

  // Réglages : aimantation au glisser
  $('#snap-setting').checked = state.settings.snap !== false;
  $('#snap-setting').addEventListener('change', (e) => { state.settings.snap = e.target.checked; db.saveSettings(state.settings); });

  // Réglages : taille du plateau
  ['#plate-x', '#plate-y', '#plate-z'].map((s) => $(s)).forEach((inp, i) => {
    inp.value = fmt(state.settings.plate[i]);
    inp.addEventListener('change', () => {
      const v = parseNum(inp.value);
      if (v > 0 && v < 10000) {
        state.settings.plate[i] = v;
        db.saveSettings(state.settings);
        viewer.setPlate(state.settings.plate);
      }
      inp.value = fmt(state.settings.plate[i]);
    });
  });

  // Bouton « Installer l'appli »
  let installEvent = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e;
    $('#install-btn').hidden = false;
  });
  $('#install-btn').addEventListener('click', async () => {
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null;
    $('#install-btn').hidden = true;
  });
}

// =====================================================================
//  DÉMARRAGE
// =====================================================================
async function start() {
  try {
    viewer = new Viewer($('#view'));
    viewer.setPlate(state.settings.plate);
    viewer.onTap = (x, y) => (state.sticking ? stickAt(x, y) : state.placing ? placeAt(x, y) : state.flatting ? flatAt(x, y) : state.measuring ? measureAt(x, y) : pickAt(x, y));
    viewer.onDragStart = dragStart;
    viewer.onDragMove = dragMove;
    viewer.onDragEnd = dragEnd;
    viewer.onRender = placeQuickDel;
  } catch (e) {
    toast(e.message, true, 10000);
  }
  startWorker();
  await loadCustomFonts();
  bindUI();
  history.replaceState({ screen: 'library' }, '');
  await showLibrary();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // Mise à jour automatique : quand une nouvelle version est installée,
    // on recharge l'appli (tout de suite si on est sur la liste, sinon
    // au prochain retour à la liste, pour ne pas couper un travail).
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController) return; // première installation : rien à recharger
      if (!$('#library').hidden) location.reload();
      else { state.reloadOnLibrary = true; toast('Nouvelle version téléchargée : elle s\'activera au retour à la liste.'); }
    });
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Hors-ligne indisponible :', e));
  }
}

start();

// Accès pour les tests automatiques
window.__etabli = { setFollow, cylinderUnder, magnet, saveMyTool, insertMyTool, deleteMyTool, renderMyTools, setSection, applySection, centerOnFace, shapeOf, insertTool, rebuildTool, startSticking, stickAt, surfaceAt, spinOnFace, unstick, setXray, setFlatting, flatAt, layFlat, faceAt, turnObjects, healTris, get viewer() { return viewer; }, quickDelete, placeQuickDel, fillHere, newFromTemplate, startPlacing, placeAt, dragStart, dragMove, dragEnd, computeUnion, state, addShape, setParam, change, exportAs, select, pickAt, measureAt, setMeasuring, plugHole };
