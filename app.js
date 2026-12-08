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
import { SHAPES, buildShape, polyToTris, nominalSize, halfHeight } from './shapes.js';
import { Viewer } from './viewer.js';
import * as db from './storage.js';

export const VERSION = '0.2.2';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

const COLOR_OK = [0.95, 0.55, 0.2];
const COLOR_BAD = [0.9, 0.3, 0.28];
const GHOST_ADD = [0.35, 0.65, 1];
const GHOST_SUB = [1, 0.3, 0.3];

// --- L'état de l'appli : tout ce qu'elle « sait » à un instant donné ---
const state = {
  settings: db.loadSettings(),
  project: null,
  meshes: new Map(), // fichiers importés : meshId → { tris, size, center }
  cache: new Map(), // formes déjà fabriquées : objId → { key, poly, tris }
  selected: null, // id de la forme choisie
  result: new Float32Array(0), // la pièce finale (triangles)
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
  return { id: uid(), version: 3, name, created: now, updated: now, jeu: 0.2, objects: [] };
}

async function newProject() {
  const project = blankProject('Nouvelle pièce');
  project.objects.push(makeObject('box', project));
  await db.saveProject(project);
  openEditor(project, project.objects[0].id);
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
    if (project.version === 2) migrateV2(project);
    openEditor(project, null);
  } catch (e) {
    toast(e.message, true);
  } finally {
    busy();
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
  const type = kind === 'hole' ? 'cyl' : kind;
  const def = SHAPES[type];
  const p = Object.fromEntries(def.params.map(([k, , v]) => [k, v]));
  const label = kind === 'hole' ? 'Trou' : def.label;
  const count = project.objects.filter((o) => o.name.startsWith(label)).length + 1;
  const obj = { id: uid(), type, name: `${label} ${count}`, mode: 'add', p, pos: [0, 0, 0], rot: [0, 0, 0], useJeu: true };
  if (kind === 'hole') {
    obj.mode = 'sub';
    // Un trou traverse toute la pièce par défaut (centré sur sa hauteur)
    const b = state.resultBox;
    const h = b ? b.max[2] - b.min[2] : 0;
    obj.p = { D: 5, H: h > 0.5 ? round2(h) : 10, Di: 0 };
    obj.pos[2] = b && h > 0.5 ? round2((b.min[2] + b.max[2]) / 2) : obj.p.H / 2;
  } else {
    obj.pos[2] = round2(halfHeight(obj, state.meshes)); // posée sur le plateau
  }
  return obj;
}

function openEditor(project, selectId) {
  state.measuring = false;
  $('#measure-btn').classList.remove('active');
  $('#measure-card').hidden = true;
  state.project = project;
  state.selected = selectId;
  state.undo = [];
  state.redo = [];
  state.cache.clear();
  state.resultBox = null;
  $('#library').hidden = true;
  $('#editor').hidden = false;
  $('#project-name').value = project.name;
  $('#export-name').value = project.name;
  $('#jeu-input').value = fmt(project.jeu);
  // Le bouton « retour » d'Android ramène à la liste au lieu de fermer l'appli
  if (history.state?.screen !== 'editor') history.pushState({ screen: 'editor' }, '');
  selectTab(selectId ? 'dims' : 'tools');
  refreshAll();
  state.frameNext = true;
}

// Une modification = on garde l'état d'avant (pour « Annuler »)
function change(fn, { rebuildForm = true } = {}) {
  const p = state.project;
  const before = JSON.stringify({ objects: p.objects, jeu: p.jeu });
  fn(p);
  const after = JSON.stringify({ objects: p.objects, jeu: p.jeu });
  if (before === after) { if (rebuildForm) renderDims(); return; }
  state.undo.push(before);
  if (state.undo.length > 100) state.undo.shift();
  state.redo = [];
  refreshAll(rebuildForm);
}

function undoRedo(from, to) {
  const p = state.project;
  if (!from.length) return;
  to.push(JSON.stringify({ objects: p.objects, jeu: p.jeu }));
  const snap = JSON.parse(from.pop());
  p.objects = snap.objects;
  p.jeu = snap.jeu;
  $('#jeu-input').value = fmt(p.jeu);
  if (!p.objects.some((o) => o.id === state.selected)) state.selected = null;
  refreshAll();
}

function refreshAll(rebuildForm = true) {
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

// Forme fabriquée (avec cache : on ne refait que ce qui a changé)
function shapeOf(obj) {
  const key = JSON.stringify([obj.type, obj.mode, obj.p, obj.pos, obj.rot, obj.useJeu, obj.meshId, obj.mode === 'sub' ? state.project.jeu : 0]);
  const c = state.cache.get(obj.id);
  if (c && c.key === key) return c;
  const poly = buildShape(obj, state.project.jeu, state.meshes);
  const entry = { key, poly, tris: polyToTris(poly) };
  state.cache.set(obj.id, entry);
  return entry;
}

function updateGhost() {
  if (state.measuring) return;
  const o = selected();
  if (!o) return viewer.setGhost(null);
  try {
    viewer.setGhost(shapeOf(o).tris, o.mode === 'sub' ? GHOST_SUB : GHOST_ADD);
  } catch { viewer.setGhost(null); }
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
    worker.onerror = (e) => { console.warn('Calcul en arrière-plan indisponible', e); worker = null; scheduleCompute(); };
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
    shapes = p.objects.map((o) => {
      const { poly } = shapeOf(o);
      return { mode: o.mode, pos: poly.pos.slice(), sizes: poly.sizes.slice(), min: poly.min, max: poly.max };
    });
  } catch (e) {
    return toast(e.message, true);
  }
  clearTimeout(calcShown);
  calcShown = setTimeout(() => ($('#overlay-calc').hidden = false), 150);
  if (worker) {
    worker.postMessage({ id, shapes }, shapes.flatMap((s) => [s.pos.buffer, s.sizes.buffer]));
  } else {
    // Secours : calcul direct (l'écran peut se figer un instant)
    const { evaluate } = await import('./csg-eval.js');
    try { onResult({ id, tris: evaluate(shapes) }); } catch (e) { onResult({ id, error: e.message }); }
  }
}

function onResult({ id, tris, error }) {
  if (id !== reqId) return; // un calcul plus récent est en route : on ignore celui-ci
  clearTimeout(calcShown);
  $('#overlay-calc').hidden = true;
  if (error) return toast(`Calcul impossible : ${error}`, true);
  state.result = tris;
  const b = bounds(tris);
  state.resultBox = tris.length ? b : null;
  viewer.setMesh(tris, b);

  const plate = state.settings.plate;
  let warn = '';
  if (!tris.length) warn = 'Pièce vide';
  else if (b.min[2] < -0.01) warn = 'Sous le plateau';
  else if (b.min[0] < -plate[0] / 2 - 0.01 || b.max[0] > plate[0] / 2 + 0.01 || b.min[1] < -plate[1] / 2 - 0.01 || b.max[1] > plate[1] / 2 + 0.01 || b.max[2] > plate[2] + 0.01)
    warn = 'Dépasse du plateau';
  viewer.setColor(warn ? COLOR_BAD : COLOR_OK);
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
    default: return '';
  }
}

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
    const li = el('li', { class: `obj ${o.mode}${sel ? ' sel' : ''}`, onclick: () => select(o.id) },
      el('span', { class: 'ic', textContent: o.mode === 'sub' && o.type === 'cyl' ? '⊙' : SHAPES[o.type].icon }),
      el('div', { class: 'txt' }, el('b', { textContent: o.name }), el('span', { textContent: describe(o) })),
      el('span', { class: `badge${useless ? ' warn' : ''}`, textContent: useless ? '⚠ ne creuse rien' : o.mode === 'sub' ? 'creuse' : 'ajoute' }));
    if (useless && sel) li.title = 'Elle est avant toute forme « ajoute » : descends-la dans la liste.';
    if (sel) {
      const move = (d) => (e) => {
        e.stopPropagation();
        change((p) => { const j = i + d; [p.objects[i], p.objects[j]] = [p.objects[j], p.objects[i]]; });
      };
      if (i > 0) li.append(el('button', { class: 'mv', textContent: '↑', 'aria-label': 'Monter', onclick: move(-1) }));
      if (i < objs.length - 1) li.append(el('button', { class: 'mv', textContent: '↓', 'aria-label': 'Descendre', onclick: move(1) }));
      li.append(el('button', { class: 'mv', textContent: '✎', 'aria-label': 'Modifier les cotes', onclick: (e) => { e.stopPropagation(); selectTab('dims'); } }));
    }
    ol.append(li);
  });
}

// =====================================================================
//  TABLEAU DES COTES (onglet Cotes)
// =====================================================================
// Une ligne : libellé, [−] valeur [+], unité
function numRow(label, value, unit, step, onSet) {
  const input = el('input', { inputmode: 'decimal', value: fmt(value) });
  const commit = (v) => { if (Number.isFinite(v)) onSet(v); else input.value = fmt(value); };
  input.addEventListener('change', () => commit(parseNum(input.value)));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  input.addEventListener('focus', () => input.select());
  const btn = (txt, d) => el('button', { textContent: txt, onclick: () => commit(round2(parseNum(input.value) + d * step)) });
  return el('div', { class: 'row-line' }, el('span', { textContent: label }),
    el('div', { class: 'num' }, btn('−', -1), input, btn('+', 1)), el('span', { class: 'unit', textContent: unit }));
}

const MIN_ZERO = new Set(['r', 'Di', 'D2']); // cotes qui peuvent valoir 0

function renderDims() {
  const form = $('#dims-form');
  const o = selected();
  $('#dims-empty').hidden = !!o;
  form.replaceChildren();
  if (!o) return;
  const def = SHAPES[o.type];

  // Nom + mode
  const name = el('input', { value: o.name, 'aria-label': 'Nom de la forme' });
  name.addEventListener('change', () => change((p) => { const v = name.value.trim(); if (v) find(p, o.id).name = v; }));
  const seg = el('div', { class: 'seg' },
    el('button', { class: `add${o.mode === 'add' ? ' on' : ''}`, textContent: '+ Ajouter', onclick: () => change((p) => (find(p, o.id).mode = 'add')) }),
    el('button', { class: `sub${o.mode === 'sub' ? ' on' : ''}`, textContent: '− Creuser', onclick: () => change((p) => (find(p, o.id).mode = 'sub')) }));
  form.append(el('div', { class: 'form-head' }, name), seg);

  // Dimensions
  const dims = el('div', { class: 'section' }, el('h4', { textContent: 'Dimensions' }));
  for (const [k, label] of def.params) {
    dims.append(numRow(label, o.p[k], 'mm', 1, (v) => setParam(o.id, k, v)));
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

  // Position
  const pos = el('div', { class: 'section' }, el('h4', { textContent: 'Position' }));
  const posLabels = ['X (centre)', 'Y (centre)', 'Z (centre)'];
  posLabels.forEach((lab, i) => pos.append(numRow(lab, o.pos[i], 'mm', 1, (v) => change((p) => { find(p, o.id).pos[i] = v; }))));
  let hh = 0;
  try { hh = halfHeight(o, state.meshes); } catch { /* forme invalide */ }
  pos.append(el('p', { class: 'hint small', textContent: `Dessous de la forme à Z = ${fmt(o.pos[2] - hh)} mm · dessus à Z = ${fmt(o.pos[2] + hh)} mm` }));
  pos.append(el('div', { class: 'btn-row' },
    el('button', { textContent: 'Poser sur le plateau', onclick: () => change((p) => { find(p, o.id).pos[2] = round2(hh); }) }),
    el('button', { textContent: 'Centrer en X / Y', onclick: () => change((p) => { const t = find(p, o.id); t.pos[0] = 0; t.pos[1] = 0; }) })));
  form.append(pos);

  // Rotation
  const rot = el('div', { class: 'section' }, el('h4', { textContent: 'Rotation' }));
  ['Autour de X', 'Autour de Y', 'Autour de Z'].forEach((lab, i) =>
    rot.append(numRow(lab, o.rot[i], '°', 90, (v) => change((p) => { find(p, o.id).rot[i] = normAngle(v); }))));
  form.append(rot);

  // Actions
  form.append(el('div', { class: 'btn-row' },
    el('button', { textContent: '⧉ Dupliquer', onclick: duplicate }),
    el('button', { class: 'danger', textContent: '🗑 Supprimer', onclick: removeSelected })));
}

const find = (p, id) => p.objects.find((o) => o.id === id);
const normAngle = (a) => { let r = ((a % 360) + 360) % 360; if (r > 180) r -= 360; return round2(r); };

function setParam(id, k, v) {
  const o = find(state.project, id);
  if (v < 0 || (v === 0 && !MIN_ZERO.has(k))) { toast('Cote invalide : elle doit être plus grande que 0.', true); return renderDims(); }
  if (v > 5000) { toast('Cote trop grande.', true); return renderDims(); }
  if (k === 'Di' && v > 0 && v >= o.p.D) { toast('Le Ø intérieur doit être plus petit que le diamètre.', true); return renderDims(); }
  change((p) => {
    const t = find(p, id);
    if (t.type === 'mesh' && state.lock && t.p[k] > 0) {
      const f = v / t.p[k]; // même facteur sur les 3 cotes
      for (const key of ['L', 'l', 'H']) t.p[key] = round2(t.p[key] * f);
      t.p[k] = v;
    } else t.p[k] = v;
  });
}

function addShape(kind) {
  const p = state.project;
  const obj = makeObject(kind, p);
  change((pr) => pr.objects.push(obj));
  select(obj.id, true);
}

function duplicate() {
  const o = selected();
  if (!o) return;
  const copy = JSON.parse(JSON.stringify(o));
  copy.id = uid();
  copy.name = `${o.name} (copie)`;
  // Décalée à droite pour qu'on la voie
  copy.pos[0] = round2(o.pos[0] + nominalSize(o)[0] + 5);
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
    change((p) => p.objects.push(obj));
    select(obj.id, true);
    state.frameNext = true;
    toast(`« ${file.name} » ajouté${note}.`);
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
      const t = rayHit(origin, dir, shapeOf(o).tris);
      if (t < best) { best = t; id = o.id; }
    } catch { /* forme invalide : ignorée */ }
  }
  select(id, !!id);
}

// =====================================================================
//  OUTIL MESURER
// =====================================================================
function setMeasuring(on) {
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
  $('#plug-btn').textContent = state.lastHole ? `Boucher ce trou (Ø ${fmt(round2(state.lastHole.D + PLUG_EXTRA))})` : '';
  $('#measure-card').hidden = false;
}

// Crée un cylindre qui remplit exactement le trou mesuré
function plugHole() {
  const h = state.lastHole;
  if (!h) return;
  const D = round2(h.D + PLUG_EXTRA), H = round2(h.depth);
  const a = h.axis;
  const mid = [0, 1, 2].map((k) => h.base[k] + a[k] * (h.depth / 2));
  const p = state.project;
  const count = p.objects.filter((o) => o.name.startsWith('Bouchon')).length + 1;
  const obj = {
    id: uid(), type: 'cyl', name: `Bouchon ${count}`, mode: 'add', p: { D, H, Di: 0 },
    pos: [round2(mid[0]), round2(mid[1]), round2(mid[2])], rot: rotationForAxis(a), useJeu: true,
  };
  setMeasuring(false);
  change((pr) => pr.objects.push(obj));
  select(obj.id);
  toast(`Trou bouché : cylindre Ø ${fmt(D)} × ${fmt(H)} mm ajouté.`);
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
    const blob = kind === 'stl' ? writeSTL(state.result, name) : write3MF(state.result, name);
    download(blob, `${name}.${kind}`);
    toast(`${name}.${kind} enregistré dans Téléchargements.`);
  } catch (e) {
    toast(`Export impossible : ${e.message}`, true);
  } finally {
    busy();
  }
}

function selectTab(name) {
  for (const t of $$('.tab')) t.classList.toggle('active', t.dataset.tab === name);
  for (const p of $$('.panel')) p.hidden = p.id !== `panel-${name}`;
}

// =====================================================================
//  BRANCHEMENT DES BOUTONS
// =====================================================================
function bindUI() {
  $('#version').textContent = `v${VERSION}`;

  $('#new-btn').addEventListener('click', newProject);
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
  $('#export-stl').addEventListener('click', () => exportAs('stl'));
  $('#export-3mf').addEventListener('click', () => exportAs('3mf'));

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
    viewer.onTap = (x, y) => (state.measuring ? measureAt(x, y) : pickAt(x, y));
  } catch (e) {
    toast(e.message, true, 10000);
  }
  startWorker();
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
window.__etabli = { get viewer() { return viewer; }, state, addShape, setParam, change, exportAs, select, pickAt, measureAt, setMeasuring, plugHole };
