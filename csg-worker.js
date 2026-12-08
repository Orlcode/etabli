// =====================================================================
//  csg-worker.js — Le calcul de la pièce, en arrière-plan
// ---------------------------------------------------------------------
//  Un « worker » est un programme qui tourne à côté de l'appli, sur un
//  autre cœur du processeur. Pendant qu'il calcule, l'écran reste fluide
//  (on peut continuer à tourner la vue, taper des cotes…).
//  Le calcul lui-même est dans csg-eval.js.
// =====================================================================

import { evaluate } from './csg-eval.js';

self.onmessage = (e) => {
  const { id, shapes } = e.data;
  try {
    const tris = evaluate(shapes);
    self.postMessage({ id, tris }, [tris.buffer]);
  } catch (err) {
    self.postMessage({ id, error: err.message || String(err) });
  }
};
