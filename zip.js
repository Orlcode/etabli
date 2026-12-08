// =====================================================================
//  zip.js — Lire et écrire des archives ZIP
// ---------------------------------------------------------------------
//  Pourquoi ? Un fichier .3mf est en réalité un .zip (une archive) qui
//  contient plusieurs fichiers texte (XML). Pour lire un 3MF, il faut
//  d'abord savoir « dézipper ». On le fait nous-mêmes, sans bibliothèque
//  extérieure, pour que l'appli marche hors ligne et reste lisible.
// =====================================================================

// --- CRC32 : une « empreinte » de contrôle obligatoire dans un ZIP ----
// Chaque fichier rangé dans le zip est accompagné de ce nombre, calculé
// à partir de son contenu. Le lecteur s'en sert pour vérifier qu'il n'est
// pas abîmé. La table ci-dessous accélère le calcul.
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Les chemins dans un 3MF s'écrivent parfois « /3D/x.model », parfois
// « 3D/x.model ». On les met tous sous la même forme pour les comparer.
export function normPath(p) {
  return p.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

// Décompresse des données « deflate » (la compression standard du zip)
// grâce à l'outil intégré au navigateur (DecompressionStream).
async function inflateRaw(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

// --- Lecture ----------------------------------------------------------
// Un zip se lit par la fin : on y trouve un « sommaire » (le répertoire
// central) qui indique où est rangé chaque fichier.
export function readZip(buffer) {
  const dv = new DataView(buffer);
  const u8 = new Uint8Array(buffer);
  const size = buffer.byteLength;

  // 1) Trouver la fin du sommaire (signature 0x06054b50)
  let eocd = -1;
  for (let i = size - 22; i >= Math.max(0, size - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Ce fichier n'est pas une archive ZIP valide (3MF abîmé ?).");

  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  if (p === 0xffffffff) throw new Error('Archive trop grosse (format ZIP64) : pas encore pris en charge.');

  // 2) Lire chaque entrée du sommaire
  const entries = new Map();
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Sommaire du ZIP abîmé.');
    const method = dv.getUint16(p + 10, true); // 0 = rangé tel quel, 8 = compressé
    const csize = dv.getUint32(p + 20, true); // taille compressée
    const nlen = dv.getUint16(p + 28, true);
    const elen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const offset = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    entries.set(normPath(name), { name, method, csize, offset });
    p += 46 + nlen + elen + clen;
  }

  return {
    names: [...entries.values()].map((e) => e.name),
    has: (name) => entries.has(normPath(name)),
    // Renvoie le contenu brut (octets) d'un fichier de l'archive
    async bytes(name) {
      const e = entries.get(normPath(name));
      if (!e) throw new Error(`Fichier « ${name} » absent de l'archive.`);
      const nlen = dv.getUint16(e.offset + 26, true);
      const elen = dv.getUint16(e.offset + 28, true);
      const start = e.offset + 30 + nlen + elen;
      const data = u8.subarray(start, start + e.csize);
      if (e.method === 0) return data;
      if (e.method === 8) return inflateRaw(data);
      throw new Error(`Compression inconnue (méthode ${e.method}).`);
    },
    async text(name) {
      return new TextDecoder().decode(await this.bytes(name));
    },
  };
}

// --- Écriture ---------------------------------------------------------
// On range les fichiers sans compression (« stored ») : c'est plus simple,
// accepté par tous les logiciels, et le fichier reste de taille raisonnable.
export function writeZip(files) {
  const enc = new TextEncoder();
  const parts = [];
  const central = [];
  let offset = 0;
  const DOS_TIME = 0;
  const DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1; // 1er janvier 2026

  for (const f of files) {
    const name = enc.encode(f.name);
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version nécessaire
    local.setUint16(6, 0x0800, true); // noms en UTF-8
    local.setUint16(8, 0, true); // méthode 0 = sans compression
    local.setUint16(10, DOS_TIME, true);
    local.setUint16(12, DOS_DATE, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, data);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, DOS_TIME, true);
    c.setUint16(14, DOS_DATE, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);

    offset += 30 + name.length + data.length;
  }

  const centralSize = central.reduce((s, a) => s + a.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);

  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}
