// =====================================================================
//  csg-worker.js — Le calcul de la pièce, en arrière-plan
// ---------------------------------------------------------------------
//  Un « worker » est un programme qui tourne à côté de l'appli, sur un
//  autre cœur du processeur. Pendant qu'il calcule, l'écran reste fluide
//  (on peut continuer à tourner la vue, taper des cotes…).
//  Le calcul lui-même est dans csg-eval.js.
// =====================================================================

import { evaluate, evaluateParts } from './csg-eval.js';
import { healReport } from './repair.js';

self.onmessage = (e) => {
  const { id, shapes, kind, arrays } = e.data;
  try {
    if (kind === 'heal') {
      // Réparation d'étanchéité de maillages déjà calculés (export) avec avancement
      const healed = [];
      let open = 0;
      for (const a of arrays) {
        const r = healReport(a, { onProgress: (text) => self.postMessage({ id, progress: text }) });
        healed.push(r.tris); open += r.open;
      }
      self.postMessage({ id, healed, open }, healed.map((h) => h.buffer));
    } else if (kind === 'union') {
      // Tout fusionné en un seul bloc (pour l'export STL)
      const tris = evaluate(shapes, true);
      self.postMessage({ id, tris }, [tris.buffer]);
    } else {
      const parts = evaluateParts(shapes);
      self.postMessage({ id, parts }, parts.map((p) => p.tris.buffer));
    }
  } catch (err) {
    self.postMessage({ id, error: err.message || String(err) });
  }
};
