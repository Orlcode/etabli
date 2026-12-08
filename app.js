// =====================================================================
//  app.js — Le « chef d'orchestre » de l'appli
// ---------------------------------------------------------------------
//  Il relie l'interface (boutons, tableau) aux autres modules :
//   stl.js / threemf.js → lire et écrire les fichiers
//   geometry.js         → calculer tailles, rotations, échelle
//   viewer.js           → afficher en 3D
//   storage.js          → enregistrer dans le téléphone
// =====================================================================

import { parseSTL, writeSTL } from './stl.js';
import { parse3MF, write3MF } from './threemf.js';
import { IDENTITY_ROT, rotateQuarter, applyRot, scaleAndPlace, bounds, volume } from './geometry.js';
import { Viewer } from './viewer.js';
import * as db from './storage.js';

export const VERSION = '0.1.0';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

// --- L'état de l'appli : tout ce qu'elle « sait » à un instant donné ---
const state = {
  settings: db.loadSettings(),
  project: null, // le projet ouvert (nom, réglages…)
  base: null, // la forme d'origine, jamais modifiée
  rotated: null, // la forme tournée (gardée en mémoire pour aller vite)
  rotKey: '',
  orig: [0, 0, 0], // taille d'origine après rotation, en mm
  final: null, // la forme finale (tournée + mise à l'échelle + posée)
  lock: true, // cadenas des proportions
};

let viewer;

// --- Petits outils d'affichage ----------------------------------------
const nf = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 });
const fmt = (v) => nf.format(v);
// Accepte « 12,5 » comme « 12.5 »
const parseNum = (s) => parseFloat(String(s).replace(',', '.').replace(/\s/g, ''));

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

// Laisse le navigateur afficher l'écran d'attente avant un calcul lourd
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// =====================================================================
//  BIBLIOTHÈQUE
// =====================================================================
async function showLibrary() {
  $('#editor').hidden = true;
  $('#library').hidden = false;
  state.project = null;
  state.base = state.rotated = state.final = null;
  await renderList();
}

async function renderList() {
  const list = await db.listProjects();
  const ul = $('#project-list');
  ul.replaceChildren();
  $('#empty').hidden = list.length > 0;
  for (const p of list) {
    const li = document.createElement('li');
    li.className = 'project';

    const img = document.createElement(p.thumb ? 'img' : 'div');
    if (p.thumb) img.src = p.thumb; else img.className = 'noimg';
    img.alt = '';

    const meta = document.createElement('div');
    meta.className = 'meta';
    const name = document.createElement('b');
    name.textContent = p.name;
    const info = document.createElement('span');
    const d = p.size ? `${fmt(p.size[0])} × ${fmt(p.size[1])} × ${fmt(p.size[2])} mm · ` : '';
    info.textContent = d + new Date(p.updated).toLocaleDateString('fr-FR');
    meta.append(name, info);
    meta.addEventListener('click', () => openFromList(p.id));
    img.addEventListener('click', () => openFromList(p.id));

    const del = document.createElement('button');
    del.className = 'del';
    del.textContent = '🗑';
    del.setAttribute('aria-label', `Supprimer ${p.name}`);
    del.addEventListener('click', async () => {
      if (!confirm(`Supprimer « ${p.name} » ? (Le fichier d'origine sur ton téléphone n'est pas touché.)`)) return;
      await db.deleteProject(p.id);
      renderList();
    });

    li.append(img, meta, del);
    ul.append(li);
  }
}

async function openFromList(id) {
  busy('Ouverture…');
  try {
    const [project, base] = await Promise.all([db.getProject(id), db.getMesh(id)]);
    if (!project || !base) throw new Error('Projet introuvable.');
    openEditor(project, base);
  } catch (e) {
    toast(e.message, true);
  } finally {
    busy();
  }
}

// --- Import d'un fichier ----------------------------------------------
async function importFile(file) {
  busy(`Lecture de « ${file.name} »…`);
  await nextFrame();
  try {
    const buf = await file.arrayBuffer();
    const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
    const isZip = head[0] === 0x50 && head[1] === 0x4b; // « PK » = début d'un zip
    const ext = file.name.split('.').pop().toLowerCase();

    let positions;
    let note = '';
    if (ext === '3mf' || isZip) {
      const r = await parse3MF(buf);
      positions = r.positions;
      if (r.objectCount > 1) note = ` (${r.objectCount} objets regroupés en un seul)`;
    } else {
      positions = parseSTL(buf);
    }
    if (!positions.length) throw new Error('Le fichier ne contient aucun triangle.');
    if (positions.some((v) => !Number.isFinite(v))) throw new Error('Le fichier contient des coordonnées invalides.');

    const now = Date.now();
    const project = {
      id: uid(),
      name: file.name.replace(/\.[^.]+$/, ''),
      source: file.name,
      created: now,
      updated: now,
      rot: IDENTITY_ROT,
      scale: [1, 1, 1],
      triangles: positions.length / 9,
    };
    await db.createProject(project, positions);
    openEditor(project, positions);
    toast(`« ${file.name} » ouvert${note}.`);
  } catch (e) {
    console.error(e);
    toast(`Impossible d'ouvrir ce fichier : ${e.message}`, true, 6000);
  } finally {
    busy();
  }
}

// =====================================================================
//  ATELIER
// =====================================================================
function openEditor(project, base) {
  state.project = project;
  state.base = base;
  state.rotKey = '';
  $('#library').hidden = true;
  $('#editor').hidden = false;
  $('#project-name').value = project.name;
  $('#export-name').value = project.name;
  selectTab('dims');
  // On ajoute une étape dans l'historique : le bouton « retour » d'Android
  // ramène alors à la liste au lieu de fermer l'appli.
  if (history.state?.screen !== 'editor') history.pushState({ screen: 'editor' }, '');
  recompute();
  viewer.frame();
  saveSoon(true);
}

// Recalcule la forme finale à partir de l'origine + des réglages
function recompute() {
  const p = state.project;
  const key = p.rot.join(',');
  if (key !== state.rotKey) {
    state.rotated = applyRot(state.base, p.rot);
    state.orig = bounds(state.rotated).size;
    state.rotKey = key;
  }
  state.final = scaleAndPlace(state.rotated, p.scale);
  const size = state.orig.map((v, i) => v * p.scale[i]);
  p.size = size;

  const plate = state.settings.plate;
  const fits = size.every((v, i) => v <= plate[i] + 1e-6);
  viewer.setMesh(state.final, size);
  viewer.setColor(fits ? [0.95, 0.55, 0.2] : [0.9, 0.3, 0.28]);
  $('#overlay-warn').hidden = fits;
  $('#overlay-dims').textContent = `${fmt(size[0])} × ${fmt(size[1])} × ${fmt(size[2])} mm`;
  updateTable(size);
}

function updateTable(size) {
  const p = state.project;
  for (const row of $$('.dims tbody tr')) {
    const a = +row.dataset.axis;
    row.querySelector('.orig').textContent = fmt(state.orig[a]);
    const mm = row.querySelector('.mm');
    const pct = row.querySelector('.pct');
    if (document.activeElement !== mm) mm.value = fmt(size[a]);
    if (document.activeElement !== pct) pct.value = fmt(p.scale[a] * 100);
  }
  const vol = volume(state.final) / 1000; // mm³ → cm³
  $('#infos').innerHTML = '';
  const rows = [
    ['Triangles', fmt(p.triangles)],
    ['Volume (pièce pleine)', `${fmt(vol)} cm³`],
    ['Plateau', state.settings.plate.map(fmt).join(' × ') + ' mm'],
  ];
  for (const [k, v] of rows) {
    const s = document.createElement('span'); s.textContent = k;
    const b = document.createElement('b'); b.textContent = v;
    $('#infos').append(s, b);
  }
}

// Change une cote (en mm) sur un axe
function setDimension(axis, mm) {
  const p = state.project;
  const o = state.orig[axis];
  if (!(mm > 0) || o < 1e-9) { recompute(); return toast('Cote invalide.', true); }
  if (mm > 100000) { recompute(); return toast('Cote trop grande.', true); }
  const current = o * p.scale[axis];
  if (state.lock) {
    const f = mm / current; // facteur appliqué aux trois axes
    p.scale = p.scale.map((s) => s * f);
  } else {
    p.scale = p.scale.map((s, i) => (i === axis ? mm / o : s));
  }
  recompute();
  viewer.frame(); // recadre la vue sur la nouvelle taille
  saveSoon();
}

// --- Enregistrement automatique (avec un petit délai) -----------------
// On attend 0,6 s après le dernier changement pour ne pas écrire dans la
// base de données à chaque appui.
function saveSoon(withThumb = true) {
  clearTimeout(saveSoon.timer);
  saveSoon.timer = setTimeout(async () => {
    const p = state.project;
    if (!p) return;
    if (withThumb) p.thumb = viewer.thumbnail();
    try { await db.saveProject(p); } catch (e) { toast(`Enregistrement impossible : ${e.message}`, true); }
  }, 600);
}

// --- Export -----------------------------------------------------------
function safeFileName(s) {
  const clean = s.normalize('NFKC').replace(/[^\p{L}\p{N} ._-]/gu, '_').trim();
  return clean || 'piece';
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function exportAs(kind) {
  if (!state.final) return;
  const name = safeFileName($('#export-name').value || state.project.name);
  busy('Préparation du fichier…');
  await nextFrame();
  try {
    const blob = kind === 'stl' ? writeSTL(state.final, name) : write3MF(state.final, name);
    download(blob, `${name}.${kind}`);
    toast(`${name}.${kind} enregistré dans Téléchargements.`);
  } catch (e) {
    toast(`Export impossible : ${e.message}`, true);
  } finally {
    busy();
  }
}

// --- Onglets ----------------------------------------------------------
function selectTab(name) {
  for (const t of $$('.tab')) t.classList.toggle('active', t.dataset.tab === name);
  for (const p of $$('.panel')) p.hidden = p.id !== `panel-${name}`;
}

// =====================================================================
//  BRANCHEMENT DES BOUTONS
// =====================================================================
function bindUI() {
  $('#version').textContent = `v${VERSION}`;

  // Ouvrir un fichier
  $('#file-input').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = ''; // permet de rouvrir le même fichier ensuite
    if (f) importFile(f);
  });

  // Retour à la liste (bouton de l'appli ou bouton retour d'Android)
  $('#back-btn').addEventListener('click', () => history.back());
  window.addEventListener('popstate', () => { if (!$('#editor').hidden) showLibrary(); });

  // Renommer le projet
  $('#project-name').addEventListener('change', (e) => {
    const v = e.target.value.trim();
    if (!v) { e.target.value = state.project.name; return; }
    state.project.name = v;
    $('#export-name').value = v;
    saveSoon(false);
  });

  // Onglets
  for (const t of $$('.tab')) t.addEventListener('click', () => selectTab(t.dataset.tab));

  // Tableau des cotes : on valide à la sortie du champ ou avec « OK »
  for (const row of $$('.dims tbody tr')) {
    const a = +row.dataset.axis;
    row.querySelector('.mm').addEventListener('change', (e) => setDimension(a, parseNum(e.target.value)));
    row.querySelector('.pct').addEventListener('change', (e) => setDimension(a, (state.orig[a] * parseNum(e.target.value)) / 100));
  }
  for (const input of $$('input')) {
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
    input.addEventListener('focus', (e) => e.target.select());
  }

  // Cadenas des proportions
  $('#lock-btn').addEventListener('click', () => {
    state.lock = !state.lock;
    const b = $('#lock-btn');
    b.classList.toggle('on', state.lock);
    b.textContent = state.lock ? '🔒 Garder les proportions' : '🔓 Proportions libres';
    $('#lock-hint').textContent = state.lock
      ? 'Cadenas fermé : si tu changes une cote, les autres suivent pour que la pièce ne se déforme pas.'
      : 'Cadenas ouvert : chaque cote se change seule. La pièce peut s\'étirer (pratique pour allonger un support).';
  });

  $('#reset-scale').addEventListener('click', () => {
    state.project.scale = [1, 1, 1];
    recompute();
    viewer.frame();
    saveSoon();
  });

  // Rotations
  for (const b of $$('[data-rot]')) {
    b.addEventListener('click', () => {
      const [axis, dir] = b.dataset.rot.split(',').map(Number);
      Object.assign(state.project, rotateQuarter(state.project, axis, dir));
      recompute();
      viewer.frame();
      saveSoon();
    });
  }
  $('#reset-rot').addEventListener('click', () => {
    state.project.rot = IDENTITY_ROT;
    recompute();
    viewer.frame();
    saveSoon();
  });

  $('#frame-btn').addEventListener('click', () => viewer.frame());
  $('#export-stl').addEventListener('click', () => exportAs('stl'));
  $('#export-3mf').addEventListener('click', () => exportAs('3mf'));

  // Réglages : taille du plateau
  const plateInputs = ['#plate-x', '#plate-y', '#plate-z'].map((s) => $(s));
  plateInputs.forEach((inp, i) => {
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

  // Bouton « Installer l'appli » (Chrome Android le propose quand c'est possible)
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
  } catch (e) {
    toast(e.message, true, 10000);
  }
  bindUI();
  history.replaceState({ screen: 'library' }, '');
  await showLibrary();

  // Le « service worker » garde l'appli en mémoire pour le hors-ligne
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Hors-ligne indisponible :', e));
  }
}

start();

// Accès pour les tests automatiques
window.__etabli = { state, importFile, setDimension, exportAs };
