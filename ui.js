// =====================================================================
//  ui.js — Petits outils d'interface (v0.16)
// ---------------------------------------------------------------------
//  - Blocs repliables de l'onglet Cotes (on ne voit que les titres,
//    on touche un titre pour l'ouvrir ; l'appli se souvient du choix).
//  - Textes d'aide raccourcis à une ligne (toucher pour lire la suite).
//  - Position de défilement gardée pour chaque onglet.
//  - Petite vibration au toucher (si le téléphone le permet).
//  - Icônes dessinées (SVG) : même style partout, quel que soit le téléphone.
// =====================================================================

const FOLD_KEY = 'etabli-folds';

// Blocs ouverts au départ (les plus utilisés). Les autres sont repliés.
const OPEN_BY_DEFAULT = ['Dimensions', 'Position', 'Réglages', 'Dessin du contour', 'Profil à faire tourner', 'Tailles courantes', 'Outil :'];

function loadFolds() {
  try { return JSON.parse(localStorage.getItem(FOLD_KEY) || '{}') || {}; } catch { return {}; }
}
function saveFolds(f) {
  try { localStorage.setItem(FOLD_KEY, JSON.stringify(f)); } catch { /* stockage plein ou interdit */ }
}

// Pour les tests automatiques : tout ouvert (localStorage « etabli-folds-all » = 1)
export const allOpen = () => { try { return localStorage.getItem('etabli-folds-all') === '1'; } catch { return false; } };

// Le titre « simple » d'un bloc (sans le « ? » ajouté à côté)
const titleOf = (h) => (h.firstChild?.textContent || '').trim();
// Clé mémorisée : « Outil : Charnière » et « Outil : Clip » partagent la même
const keyOf = (t) => (t.startsWith('Outil :') ? 'Outil :' : t);

export function isOpenByDefault(title) {
  return OPEN_BY_DEFAULT.some((k) => title === k || (k.endsWith(':') && title.startsWith(k)));
}

// Rend repliables les blocs (.section avec un titre h4) d'un formulaire.
// active(title) → vrai si le bloc contient un réglage en service (petit point orange).
export function foldSections(root, active = () => false) {
  const folds = loadFolds();
  const every = allOpen();
  for (const sec of root.querySelectorAll(':scope > .section')) {
    const h = sec.querySelector(':scope > h4');
    if (!h) continue;
    const title = titleOf(h);
    const key = keyOf(title);
    const open = every || (key in folds ? folds[key] : isOpenByDefault(title));
    sec.classList.add('foldable');
    sec.classList.toggle('folded', !open);
    if (active(title)) h.classList.add('active-dot');
    h.setAttribute('role', 'button');
    h.setAttribute('aria-expanded', String(open));
    h.tabIndex = 0;
    const toggle = (e) => {
      if (e.target.closest('.help-btn')) return;
      const now = sec.classList.toggle('folded');
      h.setAttribute('aria-expanded', String(!now));
      const f = loadFolds(); f[key] = !now; saveFolds(f);
      buzz();
      if (!now) requestAnimationFrame(() => sec.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    };
    h.addEventListener('click', toggle);
    h.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(e); } });
  }
}

// Donne un titre (h4) à un bloc qui n'en a pas (ex. une case à cocher seule)
export function titleSection(sec, title) {
  if (!sec || sec.querySelector(':scope > h4')) return sec;
  const h = document.createElement('h4');
  h.textContent = title;
  sec.prepend(h);
  return sec;
}

// Textes d'aide : une seule ligne, toucher pour tout lire (et re-toucher pour replier)
export function initHintClamp(container) {
  container.addEventListener('click', (e) => {
    const p = e.target.closest('.hint.small');
    if (!p || e.target.closest('button, a, input, select, label')) return;
    p.classList.toggle('open');
  });
}

// Défilement mémorisé par onglet
const scrollByTab = {};
// top = position de l'onglet quitté, notée AVANT de changer de panneau
export function rememberScroll(panels, from, to, top) {
  if (from) scrollByTab[from] = top;
  panels.scrollTop = scrollByTab[to] || 0;
}
export function resetScrolls(panels) {
  for (const k of Object.keys(scrollByTab)) scrollByTab[k] = 0;
  panels.scrollTop = 0;
}

// Petite vibration (10 ms) : retour au toucher, sans bruit
export function buzz(ms = 8) {
  try { if (navigator.vibrate && matchMedia('(pointer: coarse)').matches) navigator.vibrate(ms); } catch { /* pas de vibreur */ }
}

// Appui long (0,5 s) sur un bouton → fonction (ex. afficher l'aide).
// L'appui court garde son effet normal ; après un appui long, le clic est annulé.
export function onLongPress(btn, fn) {
  let t = null, fired = false, x0 = 0, y0 = 0;
  const stop = () => { clearTimeout(t); t = null; };
  btn.addEventListener('pointerdown', (e) => {
    fired = false; x0 = e.clientX; y0 = e.clientY;
    t = setTimeout(() => { fired = true; buzz(15); fn(); }, 500);
  });
  btn.addEventListener('pointermove', (e) => { if (t && Math.hypot(e.clientX - x0, e.clientY - y0) > 10) stop(); });
  btn.addEventListener('pointerup', stop);
  btn.addEventListener('pointercancel', stop);
  btn.addEventListener('pointerleave', stop);
  btn.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!fired) { fired = true; fn(); } });
  btn.addEventListener('click', (e) => { if (fired) { e.preventDefault(); e.stopImmediatePropagation(); fired = false; } }, true);
}

// --- Icônes (traits de 2 px, couleur du texte) ------------------------
const S = (body, extra = '') => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${body}</svg>`;
export const ICONS = {
  box: S('<path d="M12 3 4 7v10l8 4 8-4V7z"/><path d="M4 7l8 4 8-4M12 11v10"/>'),
  cyl: S('<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/>'),
  hole: S('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/>'),
  cone: S('<path d="M12 3 5 18"/><path d="M12 3l7 15"/><ellipse cx="12" cy="18" rx="7" ry="3"/>'),
  sphere: S('<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="8.5" ry="3.2"/>'),
  text: S('<path d="M5 20 12 4l7 16M8 14h8"/>'),
  prism: S('<path d="M3 7l4-3h10l4 3-4 3H7z"/><path d="M3 7v10l4 3h10l4-3V7M7 10v10M17 10v10"/>'),
  screw: S('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v10M7 12h10"/>'),
  thread: S('<path d="M6 5h12M6 19h12"/><path d="M6 8l12 2M6 11l12 2M6 14l12 2"/>'),
  sketch: S('<path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/>'),
  revolve: S('<path d="M12 4v16"/><path d="M8 7a6 6 0 1 0 8 0"/><path d="M16 4v3h3"/>'),
  tap: S('<circle cx="12" cy="12" r="8.5"/><path d="M8 9l8 1.5M8 12l8 1.5M8 15l8 1.5"/>'),
  mesh: S('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>'),
  frame: S('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  ruler: S('<path d="M3 16 16 3l5 5L8 21z"/><path d="M7 12l2 2M10 9l2 2M13 6l2 2"/>'),
  views: S('<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>'),
  more: S('<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>'),
  eye: S('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  flat: S('<path d="M12 3v11M7 9l5 5 5-5"/><path d="M3 20h18"/>'),
  cut: S('<circle cx="6" cy="7" r="3"/><circle cx="6" cy="17" r="3"/><path d="M8.5 8.5 20 18M8.5 15.5 20 6"/>'),
  trash: S('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  copy: S('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>'),
  more_v: S('<circle cx="12" cy="5" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="19" r="1.3" fill="currentColor"/>'),
  chevron: S('<path d="M9 6l6 6-6 6"/>'),
};

// Remplace le contenu des éléments [data-icon] par l'icône correspondante
export function paintIcons(root = document) {
  for (const n of root.querySelectorAll('[data-icon]')) {
    const svg = ICONS[n.dataset.icon];
    if (svg) n.innerHTML = svg;
  }
}
