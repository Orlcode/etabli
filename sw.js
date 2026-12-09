// =====================================================================
//  sw.js — Le « service worker » : ce qui rend l'appli utilisable hors ligne
// ---------------------------------------------------------------------
//  Au premier lancement, il range une copie de tous les fichiers de
//  l'appli dans le téléphone (le « cache »). Ensuite, même sans réseau,
//  l'appli est servie depuis cette copie.
//
//  Pour publier une mise à jour : changer le numéro de VERSION ci-dessous.
//  Le téléphone verra que ce fichier a changé, téléchargera la nouvelle
//  version et effacera l'ancienne copie.
// =====================================================================

const VERSION = 'etabli-v0.16.6';
const FILES = [
  './',
  './index.html',
  './style.css',
  './manifest.webmanifest',
  './app.js',
  './help.js',
  './viewer.js',
  './ui.js',
  './geometry.js',
  './orient.js',
  './shapes.js',
  './csg.js',
  './csg-eval.js',
  './repair.js',
  './csg-worker.js',
  './stl.js',
  './threemf.js',
  './zip.js',
  './storage.js',
  './measure.js',
  './polygon.js',
  './text.js',
  './templates.js',
  './expr.js',
  './hull.js',
  './cut.js',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
];

// Installation : on met tous les fichiers en cache
self.addEventListener('install', (event) => {
  // « cache: 'reload' » : on force le téléchargement depuis le site, sans
  // réutiliser une vieille copie gardée par le navigateur. Sans ça, on
  // pouvait se retrouver avec le nouveau code et l'ancienne apparence.
  event.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

// Activation : on supprime les anciennes versions du cache
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Chaque fois que l'appli demande un fichier : d'abord la copie locale,
// sinon internet.
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then(
      (hit) => hit || fetch(req).catch(() => (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())),
    ),
  );
});
