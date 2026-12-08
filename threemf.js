// =====================================================================
//  threemf.js — Lire et écrire des fichiers 3MF
// ---------------------------------------------------------------------
//  Un 3MF = une archive zip qui contient :
//   - [Content_Types].xml : la liste des types de fichiers présents
//   - _rels/.rels         : indique où se trouve le modèle principal
//   - 3D/3dmodel.model    : le modèle, écrit en XML (texte balisé)
//
//  Dans le XML, une forme est décrite par :
//   - une liste de sommets   <vertex x=".." y=".." z=".."/>
//   - une liste de triangles <triangle v1=".." v2=".." v3=".."/>
//     (v1, v2, v3 = numéros des sommets à relier)
//
//  Les trancheurs comme ElegooSlicer / OrcaSlicer / Bambu Studio rangent
//  souvent les formes dans des fichiers séparés (3D/Objects/...) et le
//  modèle principal ne fait que les « appeler » avec un placement.
//  Ce lecteur sait suivre ces renvois.
// =====================================================================

import { readZip, writeZip, normPath } from './zip.js';

// Conversion de l'unité du fichier vers les millimètres
const UNIT_TO_MM = {
  micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000,
};

// --- Petites fonctions de « matrice de placement » ---------------------
// Une matrice 3MF = 12 nombres qui décrivent rotation + échelle + déplacement.
// On les stocke en 4x4 pour pouvoir les enchaîner (multiplier).
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

function parseTransform(str) {
  if (!str) return IDENTITY;
  const m = str.trim().split(/\s+/).map(Number);
  if (m.length !== 12 || m.some((v) => !Number.isFinite(v))) return IDENTITY;
  // Convention 3MF : x' = x*m0 + y*m3 + z*m6 + m9 (idem pour y', z')
  return [m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, m[9], m[10], m[11], 1];
}

// Enchaîne deux placements : d'abord a, puis b
function mul(a, b) {
  const r = new Array(16).fill(0);
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++)
      for (let k = 0; k < 4; k++) r[i * 4 + j] += a[i * 4 + k] * b[k * 4 + j];
  return r;
}

// Récupère un attribut XML quel que soit son préfixe (ex. « p:path »)
function attrLocal(el, local) {
  for (const a of el.attributes) if (a.localName === local) return a.value;
  return null;
}

// --- Lecture ----------------------------------------------------------
export async function parse3MF(buffer) {
  const zip = readZip(buffer);

  // 1) Où est le modèle principal ? (_rels/.rels le dit)
  let rootPath = '3D/3dmodel.model';
  if (zip.has('_rels/.rels')) {
    const rels = new DOMParser().parseFromString(await zip.text('_rels/.rels'), 'application/xml');
    for (const r of rels.getElementsByTagNameNS('*', 'Relationship')) {
      if ((r.getAttribute('Type') || '').endsWith('/3dmodel')) rootPath = r.getAttribute('Target');
    }
  }
  if (!zip.has(rootPath)) {
    const any = zip.names.find((n) => n.toLowerCase().endsWith('.model'));
    if (!any) throw new Error('Aucun modèle 3D trouvé dans ce 3MF.');
    rootPath = any;
  }

  // 2) Charger un fichier .model et indexer ses objets
  const docs = new Map();
  async function loadDoc(path) {
    const key = normPath(path);
    if (docs.has(key)) return docs.get(key);
    const xml = new DOMParser().parseFromString(await zip.text(path), 'application/xml');
    if (xml.getElementsByTagName('parsererror').length) throw new Error(`XML illisible dans ${path}`);
    const model = xml.documentElement;
    const unit = UNIT_TO_MM[model.getAttribute('unit') || 'millimeter'] ?? 1;
    const objects = new Map();
    for (const obj of xml.getElementsByTagNameNS('*', 'object')) objects.set(obj.getAttribute('id'), obj);
    const doc = { path, unit, xml, objects };
    docs.set(key, doc);
    return doc;
  }

  const root = await loadDoc(rootPath);
  const chunks = [];
  let total = 0;
  let guard = 0;

  // 3) Récupérer les triangles d'un objet (en suivant les renvois)
  async function emit(doc, id, transform) {
    if (++guard > 10000) throw new Error('3MF trop complexe (boucle de renvois ?).');
    const obj = doc.objects.get(id);
    if (!obj) throw new Error(`Objet ${id} introuvable dans ${doc.path}.`);
    const mesh = obj.getElementsByTagNameNS('*', 'mesh')[0];

    if (mesh) {
      const verts = mesh.getElementsByTagNameNS('*', 'vertex');
      const v = new Float64Array(verts.length * 3);
      const t = transform;
      const s = doc.unit;
      for (let i = 0; i < verts.length; i++) {
        const x = +verts[i].getAttribute('x') * s;
        const y = +verts[i].getAttribute('y') * s;
        const z = +verts[i].getAttribute('z') * s;
        v[i * 3] = x * t[0] + y * t[4] + z * t[8] + t[12] * s;
        v[i * 3 + 1] = x * t[1] + y * t[5] + z * t[9] + t[13] * s;
        v[i * 3 + 2] = x * t[2] + y * t[6] + z * t[10] + t[14] * s;
      }
      const tris = mesh.getElementsByTagNameNS('*', 'triangle');
      const out = new Float32Array(tris.length * 9);
      for (let i = 0; i < tris.length; i++) {
        const ids = [tris[i].getAttribute('v1'), tris[i].getAttribute('v2'), tris[i].getAttribute('v3')];
        for (let k = 0; k < 3; k++) {
          const vi = +ids[k] * 3;
          out[i * 9 + k * 3] = v[vi];
          out[i * 9 + k * 3 + 1] = v[vi + 1];
          out[i * 9 + k * 3 + 2] = v[vi + 2];
        }
      }
      chunks.push(out);
      total += out.length;
    }

    // Un objet peut être fait de « composants » (d'autres objets placés)
    for (const comp of obj.getElementsByTagNameNS('*', 'component')) {
      const subPath = attrLocal(comp, 'path');
      const subDoc = subPath ? await loadDoc(subPath) : doc;
      const local = parseTransform(comp.getAttribute('transform'));
      await emit(subDoc, comp.getAttribute('objectid'), mul(local, transform));
    }
  }

  // 4) Parcourir la liste « build » = ce qui doit être imprimé
  const items = root.xml.getElementsByTagNameNS('*', 'item');
  if (!items.length) throw new Error('Ce 3MF ne contient aucun objet à imprimer.');
  for (const item of items) {
    const p = attrLocal(item, 'path');
    const doc = p ? await loadDoc(p) : root;
    await emit(doc, item.getAttribute('objectid'), parseTransform(item.getAttribute('transform')));
  }

  // 5) Tout regrouper en une seule forme
  const pos = new Float32Array(total);
  let o = 0;
  for (const c of chunks) { pos.set(c, o); o += c.length; }
  return { positions: pos, objectCount: items.length };
}

// --- Écriture ---------------------------------------------------------
function escapeXml(s) {
  return String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);
}

const fmt = (v) => {
  const r = Math.round(v * 1e5) / 1e5;
  return Object.is(r, -0) ? '0' : String(r);
};

// Transforme une liste de triangles en <mesh> 3MF (sommets dédoublonnés)
function meshXml(pos) {
  const index = new Map();
  const verts = [];
  const tris = [];
  const tri = [0, 0, 0];
  for (let i = 0; i < pos.length; i += 9) {
    for (let k = 0; k < 3; k++) {
      const x = fmt(pos[i + k * 3]), y = fmt(pos[i + k * 3 + 1]), z = fmt(pos[i + k * 3 + 2]);
      const key = `${x} ${y} ${z}`;
      let id = index.get(key);
      if (id === undefined) {
        id = verts.length;
        index.set(key, id);
        verts.push(`<vertex x="${x}" y="${y}" z="${z}"/>`);
      }
      tri[k] = id;
    }
    // On ignore les triangles « écrasés » (deux sommets identiques)
    if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[0] !== tri[2]) {
      tris.push(`<triangle v1="${tri[0]}" v2="${tri[1]}" v3="${tri[2]}"/>`);
    }
  }
  return `<mesh><vertices>\n${verts.join('\n')}\n</vertices><triangles>\n${tris.join('\n')}\n</triangles></mesh>`;
}

// parts = [{ name, tris, color: '#RRGGBB' }]
// - une seule partie : un objet simple
// - plusieurs : un objet « assemblage » fait de plusieurs pièces. Dans
//   ElegooSlicer / OrcaSlicer, chaque pièce peut recevoir son filament.
export function write3MF(parts, name = 'Objet') {
  if (!Array.isArray(parts)) parts = [{ name, tris: parts, color: '#F28C33' }];
  const res = [];
  const colors = parts.map((p) => `<base name="${escapeXml(p.name)}" displaycolor="${(p.color || '#F28C33').toUpperCase()}FF"/>`);
  res.push(` <basematerials id="1">${colors.join('')}</basematerials>`);
  parts.forEach((p, i) => {
    res.push(`  <object id="${i + 2}" type="model" name="${escapeXml(p.name)}" pid="1" pindex="${i}">${meshXml(p.tris)}</object>`);
  });
  let buildId = 2;
  if (parts.length > 1) {
    buildId = parts.length + 2;
    res.push(`  <object id="${buildId}" type="model" name="${escapeXml(name)}"><components>${parts.map((_, i) => `<component objectid="${i + 2}"/>`).join('')}</components></object>`);
  }

  const model = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<model unit="millimeter" xml:lang="fr-FR" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">',
    ' <metadata name="Application">Etabli 3D</metadata>',
    ` <metadata name="Title">${escapeXml(name)}</metadata>`,
    ' <resources>',
    ...res,
    ' </resources>',
    ` <build><item objectid="${buildId}"/></build>`,
    '</model>',
  ].join('\n');

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>' +
    '</Types>';

  const rels =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>' +
    '</Relationships>';

  const blob = writeZip([
    { name: '[Content_Types].xml', data: contentTypes },
    { name: '_rels/.rels', data: rels },
    { name: '3D/3dmodel.model', data: model },
  ]);
  return new Blob([blob], { type: 'model/3mf' });
}
