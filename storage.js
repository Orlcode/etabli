// =====================================================================
//  storage.js — Enregistrer les projets dans le téléphone
// ---------------------------------------------------------------------
//  On utilise IndexedDB : une petite base de données intégrée au
//  navigateur. Les données restent dans le téléphone (rien n'est envoyé
//  sur internet) et survivent à la fermeture de l'appli.
//
//  Deux « tiroirs » (object stores) :
//   - projects : nom, dates, réglages, miniature  → léger, pour la liste
//   - meshes   : les fichiers importés (les triangles) → lourd, chargé à la demande
// =====================================================================

const DB_NAME = 'etabli';
const DB_VERSION = 1;
let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meshes')) db.createObjectStore('meshes', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

// Petite aide : transforme une requête IndexedDB en promesse
function run(storeNames, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeNames, mode);
        const result = fn(tx);
        tx.oncomplete = () => resolve(result && 'result' in result ? result.result : result);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Enregistrement annulé (mémoire pleine ?)'));
      }),
  );
}

export function listProjects() {
  return run(['projects'], 'readonly', (tx) => tx.objectStore('projects').getAll()).then((list) =>
    list.sort((a, b) => b.updated - a.updated),
  );
}

export function getProject(id) {
  return run(['projects'], 'readonly', (tx) => tx.objectStore('projects').get(id));
}

export function getMesh(id) {
  return run(['meshes'], 'readonly', (tx) => tx.objectStore('meshes').get(id)).then((m) =>
    m ? new Float32Array(m.positions) : null,
  );
}

// Range la forme d'un fichier importé (les triangles), sous un identifiant
export function putMesh(id, positions) {
  return run(['meshes'], 'readwrite', (tx) => {
    tx.objectStore('meshes').put({ id, positions: positions.buffer.slice(positions.byteOffset, positions.byteOffset + positions.byteLength) });
  });
}

// Fichiers bruts (ex. polices importées), rangés dans le même tiroir
export function putRaw(id, buffer) {
  return run(['meshes'], 'readwrite', (tx) => { tx.objectStore('meshes').put({ id, positions: buffer }); });
}
export function getRaw(id) {
  return run(['meshes'], 'readonly', (tx) => tx.objectStore('meshes').get(id)).then((m) => (m ? m.positions : null));
}

export function deleteMeshes(ids) {
  return run(['meshes'], 'readwrite', (tx) => { for (const id of ids) tx.objectStore('meshes').delete(id); });
}

export function saveProject(project) {
  return run(['projects'], 'readwrite', (tx) => tx.objectStore('projects').put({ ...project, updated: Date.now() }));
}

export function deleteProject(id) {
  return run(['projects'], 'readwrite', (tx) => tx.objectStore('projects').delete(id));
}

// Réglages simples (taille du plateau…) : localStorage suffit
export function loadSettings() {
  const defaults = { plate: [256, 256, 256] }; // Elegoo Centauri Carbon
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem('etabli-settings') || '{}') };
  } catch {
    return defaults;
  }
}

export function saveSettings(s) {
  try {
    localStorage.setItem('etabli-settings', JSON.stringify(s));
  } catch {
    /* stockage indisponible : on garde les réglages en mémoire seulement */
  }
}
