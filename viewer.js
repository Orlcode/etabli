// =====================================================================
//  viewer.js — La vue 3D
// ---------------------------------------------------------------------
//  On dessine avec WebGL, le moteur 3D intégré à tous les navigateurs
//  (il utilise la puce graphique du téléphone).
//
//  Gestes :
//   - 1 doigt (ou clic gauche)         → tourner autour de la pièce
//   - 2 doigts écartés/rapprochés      → zoomer
//   - 2 doigts qui glissent ensemble   → déplacer la vue
//   - molette / clic droit (sur PC)    → zoomer / déplacer
//   - simple appui                     → choisir une forme
//   - double appui                     → recentrer la vue
// =====================================================================

import { faceNormals } from './geometry.js';

// --- Mathématiques de la caméra (matrices 4x4) -------------------------
function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}

function lookAt(eye, target, up) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz) || 1; xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return [
    xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1,
  ];
}

function mul4(a, b) {
  // résultat = a × b (matrices rangées colonne par colonne, comme WebGL)
  const r = new Array(16);
  for (let c = 0; c < 4; c++)
    for (let rI = 0; rI < 4; rI++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + rI] * b[c * 4 + k];
      r[c * 4 + rI] = s;
    }
  return r;
}

// --- Programmes de dessin (« shaders ») ---------------------------------
// Ce sont de petits programmes exécutés par la puce graphique pour
// chaque sommet (position) et chaque pixel (couleur + éclairage).
const MESH_VS = `
attribute vec3 aPos; attribute vec3 aNor;
uniform mat4 uMVP; varying vec3 vNor; varying vec3 vPos;
void main(){ vNor = aNor; vPos = aPos; gl_Position = uMVP * vec4(aPos, 1.0); }`;

const MESH_FS = `
precision mediump float;
varying vec3 vNor; varying vec3 vPos; uniform vec3 uColor; uniform vec3 uLight; uniform float uAlpha;
uniform vec4 uClip; // vue en coupe : on efface ce qui est du côté « dot(n, p) > d »
void main(){
  if (uClip.x != 0.0 || uClip.y != 0.0 || uClip.z != 0.0) {
    if (dot(uClip.xyz, vPos) > uClip.w) discard;
    // L'intérieur de la pièce (faces vues de dos) apparaît en rouge sombre
    if (!gl_FrontFacing) { gl_FragColor = vec4(0.55, 0.16, 0.14, uAlpha); return; }
  }
  vec3 n = normalize(vNor);
  if (!gl_FrontFacing) n = -n;
  float key  = max(dot(n, normalize(uLight)), 0.0);
  float fill = max(dot(n, normalize(vec3(-0.4, -0.6, 0.5))), 0.0);
  float top  = max(n.z, 0.0);
  gl_FragColor = vec4(uColor * (0.28 + 0.55 * key + 0.17 * fill + 0.10 * top), uAlpha);
}`;

const LINE_VS = `
attribute vec3 aPos; uniform mat4 uMVP; uniform vec2 uOff;
void main(){ vec4 p = uMVP * vec4(aPos, 1.0); p.xy += uOff * p.w; gl_Position = p; }`;

// Arêtes « vives » d'un ensemble de triangles : bords ouverts, et arêtes
// où deux faces font un angle de plus de 30°. Sert au contour de la forme choisie.
function sharpEdges(tris) {
  const n = tris.length / 9;
  if (n > 150000) return new Float32Array(0); // trop gros : pas de contour
  const key = (i) => `${Math.round(tris[i] * 1000)},${Math.round(tris[i + 1] * 1000)},${Math.round(tris[i + 2] * 1000)}`;
  const nor = faceNormals(tris);
  const map = new Map();
  for (let t = 0; t < n; t++) {
    for (let e = 0; e < 3; e++) {
      const a = t * 9 + e * 3, b = t * 9 + ((e + 1) % 3) * 3;
      const ka = key(a), kb = key(b);
      if (ka === kb) continue;
      const k = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      const m = map.get(k);
      if (m) m.faces.push(t); else map.set(k, { a, b, faces: [t] });
    }
  }
  const out = [];
  const cos30 = Math.cos(Math.PI / 6);
  for (const { a, b, faces } of map.values()) {
    let sharp = faces.length !== 2;
    if (!sharp) {
      const [f, g] = faces;
      const d = nor[f * 9] * nor[g * 9] + nor[f * 9 + 1] * nor[g * 9 + 1] + nor[f * 9 + 2] * nor[g * 9 + 2];
      sharp = d < cos30;
    }
    if (sharp) out.push(tris[a], tris[a + 1], tris[a + 2], tris[b], tris[b + 1], tris[b + 2]);
  }
  return new Float32Array(out);
}

const LINE_FS = `
precision mediump float; uniform vec4 uColor;
void main(){ gl_FragColor = uColor; }`;

function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error("Ton navigateur n'a pas WebGL : la vue 3D est impossible.");
    this.gl = gl;
    this.meshProg = compile(gl, MESH_VS, MESH_FS);
    this.lineProg = compile(gl, LINE_VS, LINE_FS);
    this.meshes = []; // une entrée par couleur : { posBuf, norBuf, count, color }
    this.gridBuf = gl.createBuffer();
    this.minorBuf = gl.createBuffer();
    this.plateBuf = gl.createBuffer();
    this.ghostBuf = gl.createBuffer();
    this.ghostNorBuf = gl.createBuffer();
    this.ghostCount = 0;
    this.guideBuf = gl.createBuffer(); // lignes d'aimantation (pendant un glisser)
    this.guideCount = 0;
    this.edgeBuf = gl.createBuffer();
    this.edgeCount = 0;
    this.clip = [0, 0, 0, 0]; // vue en coupe : plan (normale, distance), [0,0,0,0] = sans coupe
    this.xray = false; // vue « en transparence » : on voit à travers la pièce
    this.hidden = []; // formes cachées montrées en transparence (ex. les formes qui creusent)
    this.ghostColor = [0.3, 0.6, 1];
    this.onTap = null; // fonction appelée quand on touche la vue (sélection)
    this.color = [0.95, 0.55, 0.2];
    this.bbox = { min: [-10, -10, 0], max: [10, 10, 20], size: [20, 20, 20] };

    // Caméra « orbitale » : elle tourne autour d'un point (target)
    this.theta = -Math.PI / 2 + 0.6; // angle horizontal
    this.phi = 0.55; // angle vertical
    this.dist = 200;
    this.target = [0, 0, 10];

    this.setPlate([256, 256, 256]);
    this.bindGestures();
    new ResizeObserver(() => this.requestRender()).observe(canvas);
    this.requestRender();
  }

  setPlate(plate) {
    this.plate = plate;
    const [px, py] = plate;
    const hx = px / 2, hy = py / 2;
    const major = [], minor = [];
    // Lignes tous les 10 mm, plus marquées tous les 50 mm
    for (let x = -Math.floor(hx / 10) * 10; x <= hx; x += 10) (x % 50 === 0 ? major : minor).push(x, -hy, 0, x, hy, 0);
    for (let y = -Math.floor(hy / 10) * 10; y <= hy; y += 10) (y % 50 === 0 ? major : minor).push(-hx, y, 0, hx, y, 0);
    major.push(-hx, -hy, 0, hx, -hy, 0, hx, -hy, 0, hx, hy, 0, hx, hy, 0, -hx, hy, 0, -hx, hy, 0, -hx, -hy, 0);
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(major), gl.STATIC_DRAW);
    this.gridCount = major.length / 3;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.minorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(minor), gl.STATIC_DRAW);
    this.minorCount = minor.length / 3;
    const z = -0.05;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.plateBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-hx, -hy, z, hx, -hy, z, hx, hy, z, -hx, -hy, z, hx, hy, z, -hx, hy, z]), gl.STATIC_DRAW);
    this.requestRender();
  }

  // Envoie une forme à la puce graphique
  // list = [{ tris, color }] (une entrée par couleur d'impression)
  // b = boîte englobante de la pièce {min, max, size} (pour cadrer la vue)
  setMeshes(list, b) {
    const gl = this.gl;
    for (const m of this.meshes) { gl.deleteBuffer(m.posBuf); gl.deleteBuffer(m.norBuf); }
    this.meshes = list.filter((m) => m.tris.length).map(({ tris, color }) => {
      const posBuf = gl.createBuffer(), norBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, tris, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, norBuf);
      gl.bufferData(gl.ARRAY_BUFFER, faceNormals(tris), gl.STATIC_DRAW);
      return { posBuf, norBuf, count: tris.length / 3, color };
    });
    if (b && this.meshes.length) this.bbox = b;
    this.requestRender();
  }

  // Formes montrées seulement en transparence : list = [{ tris, color }]
  setHiddenShapes(list) {
    const gl = this.gl;
    for (const m of this.hidden) { gl.deleteBuffer(m.posBuf); gl.deleteBuffer(m.norBuf); }
    this.hidden = (list || []).filter((m) => m.tris.length).map(({ tris, color }) => {
      const posBuf = gl.createBuffer(), norBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
      gl.bufferData(gl.ARRAY_BUFFER, tris, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, norBuf);
      gl.bufferData(gl.ARRAY_BUFFER, faceNormals(tris), gl.STATIC_DRAW);
      return { posBuf, norBuf, count: tris.length / 3, color };
    });
    this.requestRender();
  }

  setXray(on) { this.xray = !!on; this.requestRender(); }

  // Lignes de repère (aimantation) : liste de segments [x1,y1,z1, x2,y2,z2, …], ou null
  setGuides(pts) {
    const gl = this.gl;
    this.guideCount = pts && pts.length ? pts.length / 3 : 0;
    if (this.guideCount) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.guideBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.DYNAMIC_DRAW);
    }
    this.requestRender();
  }

  // Vue en coupe : axis = 0/1/2 (X/Y/Z), at = position du plan, flip = garder l'autre côté ; null = sans coupe
  setClip(c) {
    if (!c) this.clip = [0, 0, 0, 0];
    else { const s = c.flip ? -1 : 1; const n = [0, 0, 0]; n[c.axis] = s; this.clip = [...n, s * c.at]; }
    this.requestRender();
  }

  // Vues toutes faites : dessus, dessous, face, arrière, gauche, droite, 3d
  setView(name) {
    const V = { '3d': [-Math.PI / 2 + 0.6, 0.55], dessus: [-Math.PI / 2, 1.5703], dessous: [-Math.PI / 2, -1.5703], face: [-Math.PI / 2, 0], arriere: [Math.PI / 2, 0], gauche: [Math.PI, 0], droite: [0, 0] }[name];
    if (!V) return;
    this.frame();
    [this.theta, this.phi] = V;
    this.requestRender();
  }

  setMesh(pos, b) { this.setMeshes([{ tris: pos, color: this.color }], b); }

  // Couleur forcée (ex. rouge si la pièce dépasse du plateau), ou null
  setTint(rgb) { this.tint = rgb; this.requestRender(); }

  // « Fantôme » : la forme sélectionnée, dessinée en transparence par-dessus
  // la pièce (on la voit même si elle est cachée à l'intérieur, ex. un trou)
  setGhost(tris, rgb) {
    const gl = this.gl;
    this.ghostCount = tris ? tris.length / 3 : 0;
    if (tris) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostBuf);
      gl.bufferData(gl.ARRAY_BUFFER, tris, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostNorBuf);
      gl.bufferData(gl.ARRAY_BUFFER, faceNormals(tris), gl.STATIC_DRAW);
      this.ghostColor = rgb;
      const edges = sharpEdges(tris);
      this.edgeCount = edges.length / 3;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeBuf);
      gl.bufferData(gl.ARRAY_BUFFER, edges, gl.STATIC_DRAW);
    } else this.edgeCount = 0;
    this.requestRender();
  }

  // Rayon partant de l'œil et passant par le point touché à l'écran
  pickRay(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const nx = ((clientX - r.left) / r.width) * 2 - 1;
    const ny = 1 - ((clientY - r.top) / r.height) * 2;
    const eye = this.eye();
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
    const f = unit(sub(this.target, eye));
    const right = unit(cross(f, [0, 0, 1]));
    const up = cross(right, f);
    const t = Math.tan(Math.PI / 8), asp = r.width / r.height;
    const dir = unit([0, 1, 2].map((k) => f[k] + right[k] * nx * t * asp + up[k] * ny * t));
    return { origin: eye, dir };
  }

  // Recadre la vue pour voir toute la pièce
  frame() {
    const { min, max, size } = this.bbox;
    const r = Math.max(Math.hypot(...size) / 2, 5);
    this.target = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    this.dist = r / Math.sin(Math.PI / 8) * 1.05;
    this.theta = -Math.PI / 2 + 0.6;
    this.phi = 0.55;
    this.requestRender();
  }

  eye() {
    const c = Math.cos(this.phi);
    return [
      this.target[0] + this.dist * c * Math.cos(this.theta),
      this.target[1] + this.dist * c * Math.sin(this.theta),
      this.target[2] + this.dist * Math.sin(this.phi),
    ];
  }

  requestRender() {
    if (this.pending) return;
    this.pending = true;
    requestAnimationFrame(() => { this.pending = false; this.render(); });
  }

  render() {
    const gl = this.gl, c = this.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.13, 0.14, 0.16, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    const eye = this.eye();
    const proj = perspective(Math.PI / 4, w / h, this.dist / 200, this.dist * 20 + 2000);
    const mvp = mul4(proj, lookAt(eye, this.target, [0, 0, 1]));
    this.mvp = mvp; // gardée pour toScreen()

    // 1) Plateau : surface + quadrillage
    gl.useProgram(this.lineProg);
    const lp = gl.getAttribLocation(this.lineProg, 'aPos');
    const lc = gl.getUniformLocation(this.lineProg, 'uColor');
    gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProg, 'uMVP'), false, mvp);
    gl.enableVertexAttribArray(lp);
    const below = eye[2] < 0; // vue de dessous : plateau en transparence
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.plateBuf);
    gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 0, 0);
    gl.uniform4fv(lc, below ? [0.2, 0.22, 0.26, 0.35] : [0.2, 0.22, 0.26, 1]);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.minorBuf);
    gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 0, 0);
    gl.uniform4fv(lc, [0.32, 0.34, 0.38, 0.7]);
    gl.drawArrays(gl.LINES, 0, this.minorCount);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridBuf);
    gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 0, 0);
    gl.uniform4fv(lc, [0.48, 0.5, 0.55, 0.9]);
    gl.drawArrays(gl.LINES, 0, this.gridCount);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // 2) La pièce (une passe par couleur)
    gl.useProgram(this.meshProg);
    const ap = gl.getAttribLocation(this.meshProg, 'aPos');
    const an = gl.getAttribLocation(this.meshProg, 'aNor');
    gl.uniformMatrix4fv(gl.getUniformLocation(this.meshProg, 'uMVP'), false, mvp);
    // La lumière principale vient de la caméra, un peu au-dessus
    gl.uniform3fv(gl.getUniformLocation(this.meshProg, 'uLight'), [eye[0] - this.target[0], eye[1] - this.target[1], eye[2] - this.target[2] + this.dist * 0.5]);
    const uAlpha = gl.getUniformLocation(this.meshProg, 'uAlpha');
    gl.uniform4fv(gl.getUniformLocation(this.meshProg, 'uClip'), this.clip);
    const drawList = (list, color) => {
      for (const m of list) {
        gl.uniform3fv(gl.getUniformLocation(this.meshProg, 'uColor'), color || m.color);
        gl.bindBuffer(gl.ARRAY_BUFFER, m.posBuf);
        gl.enableVertexAttribArray(ap);
        gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, m.norBuf);
        gl.enableVertexAttribArray(an);
        gl.vertexAttribPointer(an, 3, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, m.count);
      }
    };
    if (this.xray) {
      // Transparence : on ne remplit pas la « profondeur » (chaque face reste
      // visible derrière les autres) et on mélange les couleurs.
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      gl.uniform1f(uAlpha, 0.16);
      drawList(this.hidden);
      gl.uniform1f(uAlpha, 0.3);
      drawList(this.meshes, this.tint);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    } else {
      gl.uniform1f(uAlpha, 1);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 2);
      drawList(this.meshes, this.tint);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    gl.disableVertexAttribArray(an);

    // 3) La forme sélectionnée (v0.16) : un voile léger de sa couleur, et son
    //    contour : net là où on la voit, pâle là où elle est cachée (ex. un trou).
    if (this.ghostCount) {
      gl.useProgram(this.meshProg);
      const ap = gl.getAttribLocation(this.meshProg, 'aPos');
      const an = gl.getAttribLocation(this.meshProg, 'aNor');
      gl.uniformMatrix4fv(gl.getUniformLocation(this.meshProg, 'uMVP'), false, mvp);
      gl.uniform3fv(gl.getUniformLocation(this.meshProg, 'uColor'), this.ghostColor);
      gl.uniform1f(gl.getUniformLocation(this.meshProg, 'uAlpha'), 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostBuf);
      gl.enableVertexAttribArray(ap);
      gl.vertexAttribPointer(ap, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.ghostNorBuf);
      gl.enableVertexAttribArray(an);
      gl.vertexAttribPointer(an, 3, gl.FLOAT, false, 0, 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
      gl.depthMask(false);
      // a) la partie cachée derrière la matière (ex. un trou) : très pâle,
      //    seulement les faces tournées vers nous et vraiment cachées
      if (this.edgeCount) {
        gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
        gl.depthFunc(gl.GREATER);
        gl.blendColor(0, 0, 0, 0.2);
        gl.drawArrays(gl.TRIANGLES, 0, this.ghostCount);
        gl.disable(gl.CULL_FACE);
      } else {
        gl.disable(gl.DEPTH_TEST);
        gl.blendColor(0, 0, 0, 0.32);
        gl.drawArrays(gl.TRIANGLES, 0, this.ghostCount);
      }
      // b) faces visibles : un peu plus marqué
      if (this.edgeCount) {
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LEQUAL);
        gl.enable(gl.CULL_FACE);
        gl.blendColor(0, 0, 0, 0.22);
        gl.drawArrays(gl.TRIANGLES, 0, this.ghostCount);
        gl.disable(gl.CULL_FACE);
      }
      gl.disableVertexAttribArray(an);
      // c) contour : trait épais (dessiné plusieurs fois, décalé d'un pixel)
      if (this.edgeCount) {
        gl.useProgram(this.lineProg);
        const lp = gl.getAttribLocation(this.lineProg, 'aPos');
        const lc = gl.getUniformLocation(this.lineProg, 'uColor');
        const uOff = gl.getUniformLocation(this.lineProg, 'uOff');
        gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProg, 'uMVP'), false, mvp);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.edgeBuf);
        gl.enableVertexAttribArray(lp);
        gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 0, 0);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        const [r, g, b] = this.ghostColor.map((c) => c * 0.7 + 0.3);
        const px = Math.max(1, (window.devicePixelRatio || 1) * 0.6);
        const ox = (2 * px) / Math.max(1, this.canvas.width), oy = (2 * px) / Math.max(1, this.canvas.height);
        const offs = [[0, 0], [ox, 0], [-ox, 0], [0, oy], [0, -oy]];
        gl.depthFunc(gl.GREATER); // arêtes cachées : pâles
        gl.uniform4fv(lc, [r, g, b, 0.22]);
        gl.uniform2fv(uOff, [0, 0]);
        gl.drawArrays(gl.LINES, 0, this.edgeCount);
        gl.depthFunc(gl.LEQUAL); // arêtes visibles : nettes
        gl.uniform4fv(lc, [r, g, b, 1]);
        for (const o of offs) { gl.uniform2fv(uOff, o); gl.drawArrays(gl.LINES, 0, this.edgeCount); }
        gl.uniform2fv(uOff, [0, 0]);
      }
      gl.depthFunc(gl.LESS);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.enable(gl.DEPTH_TEST);
    }
    // 4) Lignes d'aimantation, par-dessus tout
    if (this.guideCount) {
      gl.useProgram(this.lineProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(this.lineProg, 'uMVP'), false, mvp);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.guideBuf);
      gl.enableVertexAttribArray(lp);
      gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 0, 0);
      gl.uniform4fv(lc, [1, 0.84, 0.2, 1]);
      gl.disable(gl.DEPTH_TEST);
      gl.drawArrays(gl.LINES, 0, this.guideCount);
      gl.enable(gl.DEPTH_TEST);
    }
    // Les boutons posés sur la vue (ex. la corbeille) suivent la caméra
    this.onRender?.();
  }

  // Où apparaît un point de la scène sur l'écran ? (en pixels, depuis le
  // coin haut-gauche de la vue). null si le point est derrière la caméra.
  toScreen([x, y, z]) {
    const m = this.mvp;
    if (!m) return null;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (w <= 1e-6) return null;
    const nx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
    const ny = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
    const c = this.canvas;
    return { x: ((nx + 1) / 2) * c.clientWidth, y: ((1 - ny) / 2) * c.clientHeight };
  }

  // Petite image de la vue, pour la liste des projets
  thumbnail(size = 160) {
    const xr = this.xray, cl = this.clip;
    this.xray = false; // la vignette montre toujours la pièce pleine
    this.clip = [0, 0, 0, 0];
    this.render();
    this.xray = xr;
    this.clip = cl;
    const t = document.createElement('canvas');
    t.width = t.height = size;
    const ctx = t.getContext('2d');
    const c = this.canvas, s = Math.min(c.width, c.height);
    ctx.drawImage(c, (c.width - s) / 2, (c.height - s) / 2, s, s, 0, 0, size, size);
    if (xr || cl.some((v) => v)) this.requestRender();
    return t.toDataURL('image/jpeg', 0.75);
  }

  // --- Gestes tactiles et souris ---------------------------------------
  bindGestures() {
    const c = this.canvas;
    const pts = new Map();
    let last = null;
    let lastTap = 0;
    let down = null; // pour reconnaître un simple appui (sans glisser)
    let dragging = false; // le doigt déplace une forme (au lieu de tourner la vue)
    let dragStill = true; // le doigt n'a pas encore vraiment bougé (moins de 8 px)
    let dragT0 = 0; // moment où le doigt s'est posé

    const snapshot = () => {
      const a = [...pts.values()];
      if (a.length === 1) return { x: a[0].x, y: a[0].y, d: 0 };
      const [p, q] = a;
      return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2, d: Math.hypot(p.x - q.x, p.y - q.y) };
    };

    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey });
      last = snapshot();
      if (pts.size === 1) {
        const now = Date.now();
        if (now - lastTap < 300) this.frame();
        lastTap = now;
        down = { x: e.clientX, y: e.clientY, t: now };
        dragT0 = now;
        dragging = e.button === 0 && !e.shiftKey && !!this.onDragStart && this.onDragStart(e.clientX, e.clientY);
      } else {
        // Un 2e doigt se pose : c'est un pincement (zoom), pas un déplacement.
        // Si le 1er doigt venait juste de se poser sur la forme, on l'annule
        // (la forme revient à sa place) ; sinon on garde le déplacement fait.
        if (dragging) { dragging = false; this.onDragEnd?.(Date.now() - dragT0 < 500); }
        down = null;
      }
      dragStill = true;
    });

    c.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = pts.get(e.pointerId);
      p.x = e.clientX; p.y = e.clientY;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) { down = null; dragStill = false; }
      if (dragging) {
        // Un petit tremblement du doigt pendant un simple appui ne doit pas
        // déplacer la forme : on attend que le doigt ait bougé de plus de 8 px.
        if (!dragStill) this.onDragMove?.(e.clientX, e.clientY);
        return;
      }
      const now = snapshot();
      const dx = now.x - last.x, dy = now.y - last.y;
      if (pts.size >= 2) {
        if (last.d > 0 && now.d > 0) this.zoom(last.d / now.d);
        this.pan(dx, dy);
      } else if (p.button === 2 || p.button === 1 || p.shift) {
        this.pan(dx, dy);
      } else {
        this.theta -= dx * 0.008;
        this.phi = Math.max(-1.5703, Math.min(1.5703, this.phi + dy * 0.008));
        this.requestRender();
      }
      last = now;
    });

    const end = (e) => {
      if (e.type === 'pointerup' && down && pts.size === 1 && Date.now() - down.t < 400 && this.onTap) {
        this.onTap(e.clientX, e.clientY);
      }
      down = null;
      // pointercancel = le téléphone a interrompu le geste : on annule le déplacement
      if (dragging) { dragging = false; this.onDragEnd?.(e.type === 'pointercancel'); }
      pts.delete(e.pointerId);
      last = pts.size ? snapshot() : null;
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoom(Math.exp(e.deltaY * 0.0015));
    }, { passive: false });
  }

  zoom(f) {
    this.dist = Math.max(2, Math.min(5000, this.dist * f));
    this.requestRender();
  }

  pan(dx, dy) {
    const k = this.dist * 0.0018;
    const rx = -Math.sin(this.theta), ry = Math.cos(this.theta);
    // axe « haut » de l'écran projeté dans la scène
    const ux = -Math.sin(this.phi) * Math.cos(this.theta), uy = -Math.sin(this.phi) * Math.sin(this.theta), uz = Math.cos(this.phi);
    this.target[0] += (-dx * rx + dy * ux) * k;
    this.target[1] += (-dx * ry + dy * uy) * k;
    this.target[2] += dy * uz * k;
    this.requestRender();
  }
}
