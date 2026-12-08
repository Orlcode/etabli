// ZIP64 : archive fabriquée (comme celles de Bambu Studio / MakerWorld) relue par zip.js et threemf.js
import { readZip, writeZip, crc32 } from '../zip.js';
import { write3MF } from '../threemf.js';
import fs from 'node:fs';
let bad = 0;
const check = (n, ok, i = '') => { if (!ok) bad++; console.log(`${ok ? '✓' : '✗ FAIL'} ${n} ${i}`); };

// Réécrit des fichiers en ZIP64 : sommaire en 0xFFFFFFFF + champ supplémentaire 0x0001 + EOCD64
function makeZip64(files, { bigOffsetsInExtra = true, stored64Eocd = true } = {}) {
  const enc = new TextEncoder();
  const parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const crc = crc32(data);
    const l = new DataView(new ArrayBuffer(30));
    l.setUint32(0, 0x04034b50, true); l.setUint16(4, 45, true); l.setUint16(6, 0x0800, true); l.setUint16(8, 0, true);
    l.setUint32(14, crc, true); l.setUint32(18, 0xffffffff, true); l.setUint32(22, 0xffffffff, true);
    l.setUint16(26, name.length, true); l.setUint16(28, 20, true);
    const ex = new DataView(new ArrayBuffer(20)); ex.setUint16(0, 1, true); ex.setUint16(2, 16, true);
    ex.setBigUint64(4, BigInt(data.length), true); ex.setBigUint64(12, BigInt(data.length), true);
    parts.push(new Uint8Array(l.buffer), name, new Uint8Array(ex.buffer), data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 45, true); c.setUint16(6, 45, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
    c.setUint32(16, crc, true); c.setUint32(20, 0xffffffff, true); c.setUint32(24, 0xffffffff, true);
    c.setUint16(28, name.length, true); c.setUint16(30, 28, true); c.setUint32(42, 0xffffffff, true);
    const cx = new DataView(new ArrayBuffer(28)); cx.setUint16(0, 1, true); cx.setUint16(2, 24, true);
    cx.setBigUint64(4, BigInt(data.length), true); cx.setBigUint64(12, BigInt(data.length), true); cx.setBigUint64(20, BigInt(off), true);
    central.push(new Uint8Array(c.buffer), name, new Uint8Array(cx.buffer));
    off += 30 + name.length + 20 + data.length;
  }
  const cdSize = central.reduce((s, x) => s + x.length, 0);
  const e64 = new DataView(new ArrayBuffer(56 + 20 + 22));
  e64.setUint32(0, 0x06064b50, true); e64.setBigUint64(4, 44n, true); e64.setUint16(12, 45, true); e64.setUint16(14, 45, true);
  e64.setBigUint64(24, BigInt(files.length), true); e64.setBigUint64(32, BigInt(files.length), true);
  e64.setBigUint64(40, BigInt(cdSize), true); e64.setBigUint64(48, BigInt(off + 0), true);
  e64.setUint32(56, 0x07064b50, true); e64.setBigUint64(64, BigInt(off + cdSize), true); e64.setUint32(72, 1, true);
  e64.setUint32(76, 0x06054b50, true); e64.setUint16(84, 0xffff, true); e64.setUint16(86, 0xffff, true);
  e64.setUint32(88, 0xffffffff, true); e64.setUint32(92, 0xffffffff, true);
  const all = [...parts, ...central, new Uint8Array(e64.buffer)];
  const out = new Uint8Array(all.reduce((s, x) => s + x.length, 0));
  let o = 0; for (const x of all) { out.set(x, o); o += x.length; }
  return out.buffer;
}

// 1) fichiers simples
const files = [{ name: 'a.txt', data: 'bonjour' }, { name: '3D/Objects/o.model', data: '<x>é</x>' }, { name: 'Metadata/plate_1.png', data: new Uint8Array(5000).fill(7) }];
const z = readZip(makeZip64(files));
check('ZIP64 : noms', JSON.stringify(z.names) === JSON.stringify(files.map((f) => f.name)), z.names.join(','));
check('ZIP64 : contenu texte', (await z.text('a.txt')) === 'bonjour');
check('ZIP64 : sous-dossier', (await z.text('3D/Objects/o.model')) === '<x>é</x>');
check('ZIP64 : binaire', (await z.bytes('Metadata/plate_1.png')).length === 5000);
// 2) archive normale toujours lisible
const zn = readZip(await writeZip(files).arrayBuffer?.() ?? writeZip(files));
check('ZIP normal toujours lisible', (await zn.text('a.txt')) === 'bonjour');
// 3) un vrai 3MF réécrit en ZIP64 : mêmes fichiers (l'import lui-même est testé dans le navigateur : test_v91_zip64.py)
const V = [[0,0,0],[10,0,0],[10,10,0],[0,10,0],[0,0,10],[10,0,10],[10,10,10],[0,10,10]];
const F = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];
const tri = Float32Array.from(F.flatMap((f) => f.flatMap((k) => V[k])));
const buf3 = await write3MF([{ name: 'A', tris: tri, color: '#FF6600' }], 'Test').arrayBuffer();
const zz = readZip(buf3);
const entries = await Promise.all(zz.names.map(async (n) => ({ name: n, data: await zz.bytes(n) })));
const rewritten = makeZip64(entries);
const rz = readZip(rewritten);
let same = rz.names.length === zz.names.length;
for (const n of zz.names) { const x = await zz.bytes(n), y = await rz.bytes(n); same = same && x.length === y.length && x.every((v, i) => v === y[i]); }
check('3MF réécrit en ZIP64 : mêmes fichiers', same, zz.names.join(', '));
if (process.argv[2]) { fs.writeFileSync(process.argv[2], Buffer.from(rewritten)); fs.writeFileSync(process.argv[2] + '.normal', Buffer.from(buf3)); }
// 4) fichier Orca du dépôt, relu tel quel
if (fs.existsSync(new URL('./fichiers/orca_style.3mf', import.meta.url))) {
  const ob = fs.readFileSync(new URL('./fichiers/orca_style.3mf', import.meta.url));
  const oz = readZip(ob.buffer.slice(ob.byteOffset, ob.byteOffset + ob.byteLength));
  check('3MF Orca du dépôt toujours lisible', oz.names.length > 0, oz.names.length + ' fichiers');
}
// 5) archive abîmée : message clair
let msg = ''; try { readZip(new Uint8Array(100).buffer); } catch (e) { msg = e.message; }
check('archive invalide : message clair', /pas une archive ZIP/.test(msg));
console.log(bad ? `${bad} échec(s)` : 'tout est bon'); process.exit(bad ? 1 : 0);
