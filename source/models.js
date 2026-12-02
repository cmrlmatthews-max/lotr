// 3D landmarks: small models of the great strongholds that stand on the map when the reader zooms in.
// Each model is built in code from basic shapes, in the look of an old painted map:
// stone and parchment tones, soft baked shading (no lights exist in the scene) and dark ink edges.
// A model fades in while the camera comes near, and the flat landmark drawing of the place fades out at the same rate.
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/* ---------- the models ----------
   sheet, place id, model function, footprint size in km (1 local unit = size km), facing (compass bearing of the model front, local +z), colour of the skirt (the foot under the model)
   Notes on facing:
   - Minas Tirith faces east, to the Pelennor and the Anduin.
   - Orthanc: the gate of the ring of Isengard is in the south.
   - The Black Gate: the wall runs about east-north-east to west-south-west across the pass (the map puts Narchost west and Carchost east of the gate); the gate faces north-north-west, to the Dagorlad.
   - The Hornburg: on this map the Deeping-coomb runs from the Glittering Caves (west) to Helm's Gate (east), so the wall faces east; the Hornburg stands on the north side.
   - The Argonath face north, up the Anduin (the river flows south-south-west there), one king on each bank. */
const MODELS = [
  ['me', 'TO065', minasTirith, 17, 90, 'ground'],
  ['me', 'BU021', orthanc, 16, 180, 'ground'],
  ['me', 'FT004', baradDur, 17, 270, 'ground'],
  ['me', 'TO064', minasMorgul, 16, 270, 'ground'],
  ['me', 'FT005', blackGate, 15, 335, 'ground'],
  ['me', 'FT016', hornburg, 16, 85, 'ground'],
  ['me', 'TO029', edoras, 16, 0, 'ground'],
  ['me', 'DO002', argonath, 16, 18, 'ground'],
  ['me', 'HI052', weathertop, 14, 0, 'ground'],
  ['me', 'FT008', dolGuldur, 16, 200, 'ground'],
  ['bel', 'b:TO03', gondolin, 17, 180, 'ground'],
  ['num', 'n:TO01', armenelos, 18, 180, 'ground'],
  ['ama', 'a:TO02', tirion, 17, 270, 'ground'],
  ['ama', 'a:HI02', twoTrees, 16, 180, 'ground'],
];

/* palette (sRGB) */
const C = {
  stone: '#cdbb97', stone2: '#b9a57f', white: '#e9e2cf', dark: '#4a4038', black: '#2e2823',
  roof: '#8a4a32', gold: '#c9a03a', green: '#8f9360',
  pale: '#cfd3bd',      // the corpse-pale stone of Minas Morgul
  silver: '#dfe3e2',    // Telperion
  ember: '#ff5a24',     // the red light of Barad-dûr
  ground: '#d8c8a0',    // the parchment of the map, for feet and skirts that meet the ground
};
// a colour that changes with the height: foot colour at y0 and below, top colour at y1 and above (local units)
const grad = (top, foot = 'ground', y0 = 0, y1 = 0.1) => ({ top, foot, y0, y1 });
const NEAR = 300, FAR = 420;   // km from the camera: the model is fully shown at NEAR and gone at FAR
const ART_R = 3;               // km: drawings of other ids of the same place (within this distance) fade too
const EDGE_ANGLE = 33;         // degrees: ink edges where faces meet at a sharper angle

export function initModels(MOD) {
  const { THREE, scene, camera, hooks, ITEMS } = MOD;
  const LIGHT = new THREE.Vector3(-1, 1.6, -1).normalize();   // towards the light: north-west and above (north is -z)
  let list = [], byId = new Map(), lastEX = -1, lastArt = null, glowTex = null;

  /* ---------- geometry kit: parts in a local frame (y up, base at y = 0, footprint about 1 unit) ---------- */
  function seeded(seed) { let s = seed % 2147483647 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
  class Kit {
    constructor(seed) { this.parts = []; this.glows = []; this.rnd = seeded(seed); }
    add(g, col) { this.parts.push([g, col]); return g; }
    box(col, w, h, d, x = 0, y = 0, z = 0, ry = 0) { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); if (ry) g.rotateY(ry); g.translate(x, y, z); return this.add(g, col); }
    // a box that stands on (x, y, z) and leans: tx about x, then tz about z
    bar(col, w, h, d, x, y, z, tx = 0, tz = 0) { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); if (tx) g.rotateX(tx); if (tz) g.rotateZ(tz); g.translate(x, y, z); return this.add(g, col); }
    cyl(col, rt, rb, h, x = 0, y = 0, z = 0, seg = 12, ry = 0) { const g = new THREE.CylinderGeometry(rt, rb, h, seg); g.translate(0, h / 2, 0); if (ry) g.rotateY(ry); g.translate(x, y, z); return this.add(g, col); }
    cone(col, r, h, x = 0, y = 0, z = 0, seg = 8, tx = 0, tz = 0) { const g = new THREE.ConeGeometry(r, h, seg); g.translate(0, h / 2, 0); if (tx) g.rotateX(tx); if (tz) g.rotateZ(tz); g.translate(x, y, z); return this.add(g, col); }
    lathe(col, pts, x = 0, y = 0, z = 0, seg = 16) { const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg); g.translate(x, y, z); return this.add(g, col); }
    // a smooth mound; flat = radius of a flat top (0 for a rounded top)
    // the foot of the mound takes the colour of the map, so that the hill grows out of the parchment; sz squeezes it along z
    mound(col, r, h, x = 0, y = 0, z = 0, flat = 0, seg = 16, sz = 1) {
      const pts = this.profile(r, h, flat).slice().reverse(); pts.unshift([r, -0.03]);
      const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(p[0], p[1])), seg); if (sz !== 1) g.scale(1, 1, sz); g.translate(x, y, z);
      return this.add(g, typeof col === 'string' ? grad(col, 'ground', y, y + h * 0.55) : col);
    }
    // the height of a mound made by mound() at the distance d from its centre
    // the side of a mound as [distance, height] points from the top to the foot: a gentle apron at the foot, steeper above
    profile(r, h, flat) { const f = flat || r * 0.12, q = t => f + (r - f) * t; return [[0, h], [f, h], [q(0.22), h * 0.93], [q(0.45), h * 0.72], [q(0.66), h * 0.42], [q(0.84), h * 0.15], [r, 0]]; }
    moundAt(r, h, d, flat = 0) {
      const pts = this.profile(r, h, flat);
      for (let i = 1; i < pts.length; i++) if (d <= pts[i][0]) { const a = pts[i - 1], b = pts[i], t = (d - a[0]) / Math.max(1e-6, b[0] - a[0]); return a[1] + (b[1] - a[1]) * t; }
      return 0;
    }
    // a prism: a polygon of [x, z] points raised from y to y + h
    prism(col, pts, h, x = 0, y = 0, z = 0, holes = []) {
      const sh = new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], -p[1])));
      for (const hp of holes) sh.holes.push(new THREE.Path(hp.map(p => new THREE.Vector2(p[0], -p[1]))));
      const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 1 }); g.rotateX(-Math.PI / 2); g.translate(x, y, z); return this.add(g, col);
    }
    // a ring or a part of a ring (angle 0 = +z, angles grow towards +x); rIn 0 gives a solid slice
    sector(col, rIn, rOut, a0, a1, h, x = 0, y = 0, z = 0, seg = 16) {
      const full = a1 - a0 >= Math.PI * 2 - 1e-6, P = (r, a) => [r * Math.sin(a), r * Math.cos(a)], out = [];
      for (let i = 0; i <= seg; i++) out.push(P(rOut, a0 + (a1 - a0) * i / seg));
      if (full) { out.pop(); if (!rIn) return this.prism(col, out, h, x, y, z); const hole = []; for (let i = seg - 1; i >= 0; i--) hole.push(P(rIn, a0 + (a1 - a0) * i / seg)); return this.prism(col, out, h, x, y, z, [hole]); }
      if (rIn > 0) for (let i = seg; i >= 0; i--) out.push(P(rIn, a0 + (a1 - a0) * i / seg)); else out.push([0, 0]);
      return this.prism(col, out, h, x, y, z);
    }
    // a side profile of [z, y] points, made w thick across x (centred on x)
    blade(col, pts, w, x = 0, y = 0, z = 0) {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(p[0], p[1]))), { depth: w, bevelEnabled: false }); g.rotateY(-Math.PI / 2); g.translate(x + w / 2, y, z); return this.add(g, col);
    }
    // a gabled roof: ridge along local z (before ry), eaves at y
    gable(col, w, h, len, x = 0, y = 0, z = 0, ry = 0) {
      const g = new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]), { depth: len, bevelEnabled: false });
      g.translate(0, 0, -len / 2); if (ry) g.rotateY(ry); g.translate(x, y, z); return this.add(g, col);
    }
    house(wall, roof, w, h, len, x, y, z, ry = 0) { this.box(wall, w, h, len, x, y, z, ry); this.gable(roof, w * 1.12, w * 0.55, len * 1.06, x, y + h, z, ry); }
    // a rough rock: a bent icosahedron
    rock(col, sx, sy, sz, x = 0, y = 0, z = 0, seed = 1, detail = 1) {
      const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const a = p.getX(i), b = p.getY(i), c = p.getZ(i), n = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719 + seed * 4.1) * 43758.5453, k = 0.86 + 0.22 * (n - Math.floor(n));
        p.setXYZ(i, a * k * sx, Math.max(b, -0.3) * k * sy, c * k * sz);
      }
      const m = mergeVertices(g); g.dispose(); m.computeVertexNormals(); m.translate(x, y, z);   // shared corners give soft shading
      return this.add(m, typeof col === 'string' ? grad(col, 'ground', y - sy * 0.1, y + sy * 0.45) : col);
    }
    glow(x, y, z, color, size) { this.glows.push({ x, y, z, color, size }); }
  }

  /* ---------- shading and merging ---------- */
  const _c = new THREE.Color(), _n = new THREE.Vector3();
  const rgb = name => { _c.set(C[name] || name); const o = { r: 0, g: 0, b: 0 }; _c.getRGB(o, THREE.SRGBColorSpace); return o; };
  // vertex colours: the base colour (or a height gradient, with the local heights in ys) times a shade from the normal
  function shadeInto(g, col, size, ys = null, soft = false) {
    const p = g.attributes.position, n = g.attributes.normal, out = new Float32Array(p.count * 3);
    const gr = typeof col === 'object', A = rgb(gr ? col.foot : col), B = gr ? rgb(col.top) : A;
    for (let i = 0; i < p.count; i++) {
      _n.fromBufferAttribute(n, i); const lam = Math.max(0, _n.dot(LIGHT)), up = Math.max(0, _n.y);
      const ao = soft ? 1 : 0.86 + 0.14 * Math.min(1, Math.max(0, p.getY(i) / (0.25 * size)));   // a little darker near the ground
      const s = soft ? 0.8 + 0.25 * lam : Math.min(1.12, (0.56 + 0.46 * lam + 0.08 * up) * ao);
      let t = gr && ys ? (ys[i] - col.y0) / (col.y1 - col.y0) : 1; t = Math.min(1, Math.max(0, t)); t = t * t * (3 - 2 * t);
      const base = { r: A.r + (B.r - A.r) * t, g: A.g + (B.g - A.g) * t, b: A.b + (B.b - A.b) * t };
      _c.setRGB(Math.min(1, base.r * s), Math.min(1, base.g * s), Math.min(1, base.b * s), THREE.SRGBColorSpace);
      out[i * 3] = _c.r; out[i * 3 + 1] = _c.g; out[i * 3 + 2] = _c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  }
  function bake(parts, size, rot) {
    const gs = [];
    for (const [g0, colName] of parts) {
      let g = g0.index ? g0.toNonIndexed() : g0; if (g !== g0) g0.dispose();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      if (!g.attributes.normal) g.computeVertexNormals();
      const ys = typeof colName === 'object' ? Float32Array.from({ length: g.attributes.position.count }, (_, i) => g.attributes.position.getY(i)) : null;
      g.rotateY(rot); g.scale(size, size, size); shadeInto(g, colName, size, ys); g.deleteAttribute('normal'); gs.push(g);
    }
    const m = mergeGeometries(gs, false); gs.forEach(g => g.dispose()); return m;
  }
  function glowTexture() {
    if (glowTex) return glowTex;
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); glowTex = new THREE.CanvasTexture(c); return glowTex;
  }

  /* ---------- build one model ---------- */
  function build(e) {
    const [, id, make, size, face, baseCol] = e.row, rot = Math.PI - face * Math.PI / 180, kit = new Kit(id.length * 977 + id.charCodeAt(id.length - 1));
    make(kit);
    const geo = bake(kit.parts, size, rot), tris = geo.attributes.position.count / 3;
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const lineMat = new THREE.LineBasicMaterial({ color: 0x3a2c1e, transparent: true, opacity: 0 });
    const group = new THREE.Group(); group.name = 'model:' + id;
    group.add(new THREE.Mesh(geo, mat), new THREE.LineSegments(new THREE.EdgesGeometry(geo, EDGE_ANGLE), lineMat));
    // the skirt: a rock or earth foot under the model that reaches down to the lowest ground under it, so that no part floats
    const sg = new THREE.CylinderGeometry(1, 1.06, 1, 20, 1, true).toNonIndexed(); sg.translate(0, -0.5, 0); sg.deleteAttribute('uv'); shadeInto(sg, baseCol, 1, null, true); sg.deleteAttribute('normal');
    const skirt = new THREE.Mesh(sg, mat); skirt.scale.set(e.br * size, 1, e.br * size); group.add(skirt);
    const glows = kit.glows.map(gl => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: gl.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
      const v = new THREE.Vector3(gl.x, gl.y, gl.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), rot).multiplyScalar(size); sp.position.copy(v); sp.scale.setScalar(gl.size); sp.renderOrder = 4; group.add(sp); return sp;
    });
    group.visible = false; scene.add(group);
    e.obj = { group, mat, lineMat, skirt, glows, tris };
    place(e);
  }
  function place(e) {
    if (!e.obj) return; const EX = MOD.EX, sink = 0.015 * e.row[3];
    e.obj.group.position.set(e.wx, e.hc * EX - sink, e.wz);
    e.obj.skirt.scale.y = Math.max(0.05, (e.hc - e.hmin) * EX + sink + 0.05);
  }
  function setFade(e, f) {
    e.fade = f; if (!e.obj) return; const o = e.obj; o.group.visible = f > 0.001;
    o.mat.opacity = f; o.lineMat.opacity = 0.55 * f; for (const g of o.glows) g.material.opacity = 0.85 * f;
  }
  function dispose(e) {
    if (!e.obj) return; const o = e.obj; scene.remove(o.group);
    o.group.traverse(x => { if (x.geometry) x.geometry.dispose(); if (x.material && x.material !== o.mat) x.material.dispose(); }); o.mat.dispose(); e.obj = null;
  }

  /* ---------- the switch in the menu ("3D landmarks"); the choice stays in this browser ---------- */
  let on = MOD.tryRun(() => localStorage.getItem('me-explorer.models')) !== '0' && MOD.params.get('models') !== '0';
  const box = MOD.$('#models-on');
  let touched = false;   // the reader used the switch: ?models=0 leaves the address
  MOD.urlState.push(p => { if (touched) p.delete('models'); });
  if (box) { box.checked = on; box.addEventListener('change', () => { on = box.checked; touched = true; MOD.tryRun(() => localStorage.setItem('me-explorer.models', on ? '1' : '0')); MOD.syncUrl(); MOD.dirty(); }); }

  /* ---------- hooks ---------- */
  hooks.land.push(L => {
    list = []; byId = new Map(); lastEX = -1; lastArt = null;
    for (const row of MODELS) {
      const it = ITEMS[row[1]]; if (row[0] !== L.id || !it || it.land !== L.id || it.x == null) continue;
      const size = row[3], br = 0.34, e = { row, it, obj: null, fade: 0, wx: MOD.wx(it.x), wz: MOD.wz(it.y), hc: MOD.hAt(it.x, it.y), br };
      // the lowest ground under the footprint, for the skirt
      let hmin = e.hc; for (const r of [0.25, 0.45, 0.65]) for (let a = 0; a < 16; a++) { const an = a * Math.PI / 8; hmin = Math.min(hmin, MOD.hAt(it.x + Math.sin(an) * r * size, it.y + Math.cos(an) * r * size)); }
      e.hmin = hmin;
      // the drawings that this model replaces: its own id and other ids of the same place
      e.ids = [it.id]; for (const o of Object.values(ITEMS)) if (o !== it && o.land === L.id && o.art && o.x != null && Math.hypot(o.x - it.x, o.y - it.y) < ART_R) e.ids.push(o.id);
      for (const k of e.ids) byId.set(k, e);
      list.push(e);
    }
    MOD.EXT.modelFade = id => { const e = byId.get(id); return e ? e.fade : 0; };
  });
  hooks.clear.push(() => { for (const e of list) dispose(e); list = []; byId = new Map(); MOD.EXT.modelFade = null; if (glowTex) { glowTex.dispose(); glowTex = null; } });
  const _w = new THREE.Vector3();
  hooks.frame.push(() => {
    if (!list.length) return false;
    const EX = MOD.EX, VF = MOD.VF || 1, art = on && !!MOD.S.layers.art; let changed = false;
    const exMoved = Math.abs(EX - lastEX) > 1e-4; if (exMoved) lastEX = EX;
    if (art !== lastArt) { lastArt = art; changed = true; }
    for (const e of list) {
      _w.set(e.wx, e.hc * EX, e.wz); const d = _w.distanceTo(camera.position);
      let f = art ? Math.min(1, Math.max(0, (FAR * VF - d) / ((FAR - NEAR) * VF))) : 0;
      f = f * f * (3 - 2 * f);
      if (f > 0 && !e.obj) { try { build(e); } catch (err) { console.error(err); e.row = null; list = list.filter(x => x !== e); continue; } }
      if (exMoved) place(e);
      if (Math.abs(f - e.fade) > 1e-3 || (f === 0) !== (e.fade === 0)) { setFade(e, f); changed = true; }
    }
    return changed;
  });

  const api = {
    has: id => byId.has(id) && byId.get(id).it.id === id,
    list: () => list.map(e => ({ id: e.it.id, title: e.it.title, built: !!e.obj, fade: e.fade, triangles: e.obj ? e.obj.tris : 0 })),
  };
  window.__models = api;   // for tests
  return api;
}

/* ======================================================================
   The model functions. Each one gets a Kit (k) and adds parts in the local frame:
   y up, base at y = 0, footprint about 1 unit, front towards +z, +x is the left hand of a viewer who looks at the front.
   ====================================================================== */

// Minas Tirith: seven ring-walls rise on the shoulder of Mindolluin; the prow of rock cuts through them; the White Tower stands on the top.
function minasTirith(k) {
  const cz = -0.3, A = 1.85;   // centre of the circles (towards the mountain) and the half angle of each ring
  k.rock(grad('stone2', 'ground', 0, 0.3), 0.6, 0.4, 0.3, 0, 0, -0.54, 3, 2);   // the shoulder of Mount Mindolluin behind
  for (let i = 0; i < 7; i++) {
    const r = 0.6 - i * 0.068, top = 0.075 + i * 0.068;
    k.sector(i === 0 ? 'dark' : 'white', 0, r, -A, A, top, 0, 0, cz, 14);   // the outer wall is black stone, like Orthanc
    const n = i < 5 ? 5 - (i >> 1) : 0;                       // houses along each terrace
    for (let j = 0; j < n; j++) {
      const a = (k.rnd() * 2 - 1) * (A - 0.3), rr = r - 0.03 - k.rnd() * 0.025, s = 0.022 + k.rnd() * 0.012;
      if (Math.abs(a) < 0.18) continue;                       // keep the prow clear
      k.box(k.rnd() < 0.3 ? 'stone' : 'white', s, 0.025 + k.rnd() * 0.02, s * 1.3, Math.sin(a) * rr, top, cz + Math.cos(a) * rr, a);
    }
  }
  // the prow: a keel of rock that rises from the first gate to the top circle and stands above each terrace
  k.blade('stone2', [[-0.15, 0], [0.57, 0], [0.57, 0.15], [0.45, 0.25], [0.3, 0.37], [0.15, 0.48], [0.02, 0.53], [-0.15, 0.53]], 0.07, 0, 0, cz);
  k.box('black', 0.07, 0.05, 0.03, 0, 0, cz + 0.6);           // the Great Gate
  const ty = 0.075 + 6 * 0.068;                               // the citadel on the seventh level
  k.box('white', 0.12, 0.05, 0.08, 0.06, ty, cz - 0.06);
  k.cyl('white', 0.036, 0.044, 0.46, 0, ty, cz - 0.02, 12);    // the White Tower of Ecthelion
  k.cyl('white', 0.048, 0.048, 0.03, 0, ty + 0.42, cz - 0.02, 12);
  k.cone('white', 0.038, 0.11, 0, ty + 0.45, cz - 0.02, 12);
}

// Orthanc: a black tower of four joined piers that ends in four sharp horns, in the ring-wall of Isengard.
function orthanc(k) {
  k.sector('stone2', 0, 0.45, 0, Math.PI * 2, 0.012, 0, 0, 0, 24);            // the floor of Isengard
  k.sector('dark', 0.43, 0.5, 0.16, Math.PI * 2 - 0.16, 0.1, 0, 0, 0, 24);    // the ring-wall, open at the gate
  k.box('dark', 0.13, 0.1, 0.07, 0.085, 0, 0.465); k.box('dark', 0.13, 0.1, 0.07, -0.085, 0, 0.465);
  k.box('black', 0.06, 0.06, 0.08, 0, 0, 0.47);                                // the gate
  const H = 1.0, o = 0.042;
  k.box('black', 0.085, H - 0.02, 0.085, 0, 0.012, 0);                         // the core
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    k.cyl('black', 0.038, 0.05, H, sx * o, 0.012, sz * o, 8, Math.PI / 8);     // the four piers
    // a horn: a sharp cone that leans out from the top of the pier
    k.cone('black', 0.034, 0.17, sx * o * 1.05, H + 0.005, sz * o * 1.05, 8, sz * 0.32, -sx * 0.32);
  }
}

// Barad-dûr: a huge dark tower of stacked bastions with an iron crown and a red light.
function baradDur(k) {
  k.mound(grad('dark', 'ground', -0.02, 0.04), 0.5, 0.09, 0, 0, 0, 0.36, 16);  // the dark hill under it
  let y = 0.08;
  for (let i = 0; i < 6; i++) {
    const w = 0.56 - i * 0.075, h = 0.2 - i * 0.008;
    k.box('black', w, h, w, 0, y, 0);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) k.cyl(i % 2 ? 'dark' : 'black', w * 0.17, w * 0.2, h * 1.12, sx * w / 2, y, sz * w / 2, 8);
    if (i < 5) k.box('dark', w * 0.42, h * 0.55, 0.04, 0, y, w / 2 + 0.01);  // a gate or a buttress on the front of each level
    y += h;
  }
  const w = 0.13;
  k.cyl('black', w * 0.9, w * 0.75, 0.04, 0, y, 0, 12);
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; k.cone(i % 2 ? 'dark' : 'black', 0.022, i % 2 ? 0.1 : 0.17, Math.sin(a) * w * 0.8, y + 0.03, Math.cos(a) * w * 0.8, 6, Math.cos(a) * 0.35, -Math.sin(a) * 0.35); }   // the iron crown
  k.lathe('ember', [[0, 0], [0.025, 0.02], [0.018, 0.045], [0, 0.055]], 0, y + 0.04, 0, 8);   // the red light
  k.glow(0, y + 0.07, 0, 0xff4a1a, 4.5);
}

// Minas Morgul: a pale walled city with a tower whose top turns; a faint pale light.
function minasMorgul(k) {
  k.rock('dark', 0.5, 0.14, 0.45, 0, 0, 0, 11);                               // the rock shelf in the vale
  k.sector('pale', 0, 0.36, 0, Math.PI * 2, 0.1, 0, 0, 0, 8);                 // the inner ground
  k.sector('pale', 0.34, 0.4, 0, Math.PI * 2, 0.16, 0, 0, 0, 8);              // the walls
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; k.cyl('pale', 0.035, 0.04, 0.22, Math.sin(a) * 0.395, 0, Math.cos(a) * 0.395, 8); }
  k.box('black', 0.07, 0.08, 0.04, 0, 0, 0.4);                                // the gate
  for (let i = 0; i < 12; i++) {
    const a = k.rnd() * Math.PI * 2, r = 0.14 + k.rnd() * 0.15, s = 0.035 + k.rnd() * 0.02;
    k.box('pale', s, 0.04 + k.rnd() * 0.06, s, Math.sin(a) * r, 0.1, Math.cos(a) * r, a);
  }
  // the tower and its turned top
  k.cyl('pale', 0.055, 0.08, 0.72, 0, 0.1, -0.02, 4, Math.PI / 4);
  k.cyl('pale', 0.085, 0.05, 0.1, 0, 0.8, -0.02, 4, 0);                      // the head, turned against the shaft
  k.cone('pale', 0.06, 0.12, 0, 0.9, -0.02, 4, 0, 0);
  for (const [sx, sz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) k.cone('pale', 0.016, 0.07, sx * 0.07, 0.88, -0.02 + sz * 0.07, 4, sz * 0.4, -sx * 0.4);
  k.glow(0, 0.86, -0.02, 0xbfe8c0, 3.2);
}

// The Black Gate: a dark wall across the pass with a gate, and the Towers of the Teeth on the hills at its ends.
function blackGate(k) {
  k.box('dark', 0.9, 0.17, 0.08, 0, 0, 0);
  for (let i = -6; i <= 6; i++) if (Math.abs(i) > 1) k.box('dark', 0.035, 0.03, 0.085, i * 0.065, 0.17, 0);   // battlements
  k.box('black', 0.2, 0.22, 0.13, 0, 0, 0.01);                               // the gate-house
  k.box('dark', 0.11, 0.16, 0.02, 0, 0, 0.08);                               // the iron gates
  for (const sx of [1, -1]) {
    k.cyl('black', 0.045, 0.055, 0.28, sx * 0.13, 0, 0.02, 8);
    k.cone('black', 0.05, 0.08, sx * 0.13, 0.28, 0.02, 8);
    k.rock('stone2', 0.2, 0.28, 0.22, sx * 0.55, 0, -0.02, sx > 0 ? 5 : 9, 2);   // the hills at the ends
    // a Tower of the Teeth
    k.cyl('black', 0.04, 0.065, 0.46, sx * 0.55, 0.2, -0.02, 4, Math.PI / 4);
    k.cone('black', 0.045, 0.11, sx * 0.55, 0.66, -0.02, 4);
  }
}

// The Hornburg: a round keep on a spur of rock with an outer wall, and the Deeping Wall across the mouth of the coomb.
function hornburg(k) {
  k.rock('stone2', 0.2, 0.22, 0.24, 0.24, 0, 0.0, 8, 2);                     // the spur of the Hornburg
  k.rock('stone2', 0.16, 0.26, 0.3, -0.46, 0, -0.04, 4, 2);                  // the south cliff of the coomb
  const y = 0.19, hx = 0.24, hz = 0.0;
  k.sector('stone', 0.13, 0.155, 0, Math.PI * 2, 0.08, hx, y - 0.03, hz, 16); // the outer wall of the Hornburg
  k.cyl('stone', 0.145, 0.155, 0.03, hx, y - 0.03, hz, 16);                  // its court
  k.cyl('stone', 0.06, 0.068, 0.32, hx, y, hz, 14);                          // the keep
  k.cyl('stone', 0.074, 0.074, 0.04, hx, y + 0.32, hz, 14);
  k.box('stone', 0.66, 0.11, 0.05, -0.12, 0, 0.1);                           // the Deeping Wall, from the spur to the south cliff
  for (let i = 0; i < 9; i++) k.box('stone', 0.03, 0.025, 0.055, -0.42 + i * 0.065, 0.11, 0.1);
  k.box('black', 0.04, 0.03, 0.06, -0.1, 0, 0.1);                            // the culvert
  k.sector('green', 0.6, 0.66, -0.7, 0.7, 0.035, 0, 0, -0.12, 12);           // Helm's Dike, further out
}

// Edoras: a green hill with a wall and a dike, houses, and the golden hall on the top.
function edoras(k) {
  const R = 0.44, Hh = 0.24, F = 0.09;
  k.mound('green', R, Hh, 0, 0, 0, F);
  k.sector('green', 0.46, 0.5, 0.2, Math.PI * 2 - 0.2, 0.03, 0, 0, 0, 20);     // the dike
  k.sector('roof', 0.4, 0.42, 0.25, Math.PI * 2 - 0.25, 0.05, 0, 0, 0, 20);    // the wall (a dark timber palisade)
  for (let i = 0; i < 16; i++) {
    const a = k.rnd() * Math.PI * 2, d = 0.14 + k.rnd() * 0.21; if (Math.abs(Math.sin(a)) < 0.12 && Math.cos(a) > 0) continue;
    const x = Math.sin(a) * d, z = Math.cos(a) * d, y = k.moundAt(R, Hh, d, F) - 0.01;
    k.house('stone', 'roof', 0.04, 0.03, 0.06, x, y, z, a);
  }
  k.box('stone2', 0.17, 0.02, 0.24, 0, Hh, -0.01);                            // the terrace
  k.box('stone', 0.08, 0.05, 0.2, 0, Hh + 0.02, -0.02);                       // Meduseld
  k.gable('gold', 0.11, 0.08, 0.22, 0, Hh + 0.07, -0.02);
}

// The Argonath: two kings of stone, each with the left hand raised, on the two sides of the river.
function argonath(k) {
  for (const sx of [1, -1]) {
    const x = sx * 0.3;
    k.rock('dark', 0.16, 0.14, 0.18, x, 0, 0, sx > 0 ? 3 : 12);               // the rock of the bank
    k.box('stone2', 0.15, 0.09, 0.14, x, 0.1, 0);                             // the base
    k.cyl('stone2', 0.05, 0.075, 0.44, x, 0.19, 0, 6, Math.PI / 6);           // the robed body
    k.box('stone2', 0.15, 0.06, 0.07, x, 0.6, 0);                             // the shoulders
    k.box('stone2', 0.055, 0.065, 0.06, x, 0.66, 0.005);                      // the head
    k.cone('stone2', 0.042, 0.075, x, 0.725, 0.005, 6);                       // the helm
    // the left hand raised in warning (the left of each king is towards local +x, since they face +z)
    const ax = x + 0.085; k.bar('stone2', 0.04, 0.24, 0.04, ax, 0.6, 0.01, 0.25, -0.3);
    k.box('stone2', 0.05, 0.06, 0.02, ax + 0.07, 0.82, 0.07);                // the open palm
    // the right arm hangs down and holds an axe
    k.box('stone2', 0.035, 0.24, 0.04, x - 0.085, 0.38, 0.02);
    k.box('stone2', 0.016, 0.42, 0.016, x - 0.09, 0.26, 0.06);
    k.box('stone2', 0.016, 0.08, 0.07, x - 0.09, 0.58, 0.085);
  }
}

// Weathertop: a broken ring of stone on a hill top.
function weathertop(k) {
  const R = 0.48, H = 0.42, F = 0.14;
  k.mound('green', R, H, 0, 0, 0, F);
  const n = 9;
  for (let i = 0; i < n; i++) {
    if (i === 2 || i === 6) continue;   // gaps in the broken ring
    const a0 = i * Math.PI * 2 / n, a1 = a0 + Math.PI * 2 / n * (0.55 + k.rnd() * 0.3);
    k.sector('stone2', 0.085, 0.13, a0, a1, 0.04 + k.rnd() * 0.07, 0, H - 0.005, 0, 3);
  }
  for (let i = 0; i < 6; i++) { const a = k.rnd() * Math.PI * 2, r = 0.15 + k.rnd() * 0.1; k.box('stone2', 0.025, 0.015, 0.035, Math.sin(a) * r, k.moundAt(R, H, r, F) - 0.005, Math.cos(a) * r, a); }
}

// Dol Guldur: a dark ruined fortress with broken towers on a hill.
function dolGuldur(k) {
  const R = 0.48, H = 0.3, F = 0.2;
  k.mound(grad('dark', 'green', 0.03, 0.26), R, H, 0, 0, 0, F);
  for (let i = 0; i < 10; i++) { if (i === 3 || i === 7) continue; const a0 = i * Math.PI / 5; k.sector('black', 0.2, 0.24, a0, a0 + Math.PI / 5 * 0.8, 0.06 + k.rnd() * 0.06, 0, H - 0.01, 0, 3); }
  k.box('black', 0.14, 0.16, 0.12, -0.02, H, -0.03, 0.3);                     // the keep
  const towers = [[0.2, 0.1, 0.42], [-0.16, 0.16, 0.28], [0.08, -0.21, 0.34], [-0.2, -0.12, 0.18]];
  for (const [x, z, h] of towers) {
    k.cyl('black', 0.045, 0.055, h, x, H - 0.01, z, 8);
    k.cone('dark', 0.03, 0.06, x + 0.02, H - 0.01 + h, z, 4, 0.5, 0.3);       // a broken top
  }
  for (let i = 0; i < 8; i++) { const a = k.rnd() * Math.PI * 2, r = 0.27 + k.rnd() * 0.12; k.box('dark', 0.03, 0.02, 0.04, Math.sin(a) * r, k.moundAt(R, H, r, F) - 0.01, Math.cos(a) * r, a); }
}

// Gondolin: a white walled city on a hill with a tall tower of the king.
function gondolin(k) {
  const R = 0.5, H = 0.18, F = 0.37;
  k.mound('green', R, H, 0, 0, 0, F, 20);
  k.sector('white', 0.34, 0.375, 0, Math.PI * 2, 0.09, 0, H - 0.005, 0, 20);
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; k.cyl('white', 0.03, 0.035, 0.13, Math.sin(a) * 0.36, H - 0.005, Math.cos(a) * 0.36, 8); }
  for (let i = 0; i < 22; i++) {
    const a = k.rnd() * Math.PI * 2, r = 0.1 + k.rnd() * 0.21, s = 0.03 + k.rnd() * 0.015;
    k.box('white', s, 0.03 + k.rnd() * 0.04, s * 1.3, Math.sin(a) * r, H, Math.cos(a) * r, a);
  }
  k.box('white', 0.12, 0.06, 0.1, 0.06, H, 0.02);                             // the king's house
  k.cyl('white', 0.03, 0.04, 0.5, 0, H, -0.02, 12);                           // the king's tower
  k.cyl('white', 0.042, 0.042, 0.03, 0, H + 0.48, -0.02, 12);
  k.cone('gold', 0.034, 0.1, 0, H + 0.51, -0.02, 12);
}

// Armenelos: the city of the kings of Númenor with the high tower of the King's Court.
function armenelos(k) {
  k.sector('stone', 0, 0.46, 0, Math.PI * 2, 0.03, 0, 0, 0, 10);
  k.sector('stone', 0.44, 0.48, 0, Math.PI * 2, 0.08, 0, 0, 0, 10);
  for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; k.cyl('stone', 0.03, 0.034, 0.11, Math.sin(a) * 0.46, 0, Math.cos(a) * 0.46, 8); }
  for (let i = 0; i < 30; i++) {
    const a = k.rnd() * Math.PI * 2, r = 0.17 + k.rnd() * 0.24;
    k.house(k.rnd() < 0.5 ? 'white' : 'stone', 'roof', 0.035, 0.03, 0.05, Math.sin(a) * r, 0.03, Math.cos(a) * r, a);
  }
  k.box('white', 0.26, 0.04, 0.26, 0, 0.03, 0);                               // the King's Court
  k.box('white', 0.06, 0.05, 0.2, 0.08, 0.07, 0); k.gable('roof', 0.07, 0.04, 0.21, 0.08, 0.12, 0);
  k.cyl('white', 0.045, 0.055, 0.62, -0.04, 0.07, 0, 12);                     // the King's tower
  k.cyl('white', 0.06, 0.06, 0.03, -0.04, 0.69, 0, 12);
  k.cone('gold', 0.05, 0.12, -0.04, 0.72, 0, 12);
}

// Tirion: a white city on the green hill of Túna, with the tall slender Mindon Eldaliéva and its light.
function tirion(k) {
  const R = 0.48, H = 0.3, F = 0.24;
  k.mound('green', R, H, 0, 0, 0, F, 20);
  k.sector('white', 0.22, 0.25, 0, Math.PI * 2, 0.07, 0, H - 0.005, 0, 18);
  for (let i = 0; i < 16; i++) {
    const a = k.rnd() * Math.PI * 2, r = 0.06 + k.rnd() * 0.14, s = 0.025 + k.rnd() * 0.015;
    k.box('white', s, 0.03 + k.rnd() * 0.05, s * 1.2, Math.sin(a) * r, H, Math.cos(a) * r, a);
  }
  for (let i = 0; i < 10; i++) { const a = k.rnd() * Math.PI * 2, r = 0.27 + k.rnd() * 0.12; k.box('white', 0.03, 0.03, 0.04, Math.sin(a) * r, k.moundAt(R, H, r, F) - 0.01, Math.cos(a) * r, a); }
  k.cyl('white', 0.018, 0.03, 0.7, 0, H, 0, 12);                              // the Mindon
  k.cyl('white', 0.03, 0.03, 0.02, 0, H + 0.68, 0, 12);
  k.cone('white', 0.02, 0.08, 0, H + 0.7, 0, 12);
  k.glow(0, H + 0.69, 0, 0xfff4d8, 3.2);
}

// The Two Trees on the green mound of Ezellohar: Laurelin the gold and Telperion the silver.
function twoTrees(k) {
  const R = 0.48, H = 0.16, F = 0.24;
  k.mound('green', R, H, 0, 0, 0, F, 20);
  // a tall crown like a flame: widest low down, a point at the top
  const crown = [[0, 0], [0.07, 0.015], [0.13, 0.08], [0.15, 0.18], [0.13, 0.3], [0.09, 0.42], [0.04, 0.53], [0, 0.6]];
  for (const [sx, col, glow, w] of [[1, 'gold', 0xffd36a, 1], [-1, 'silver', 0xe6f0ff, 0.88]]) {
    const x = sx * 0.17;
    k.cyl('stone2', 0.016, 0.03, 0.24, x, H - 0.01, 0, 8);
    k.cone('stone2', 0.035, 0.05, x, H - 0.01, 0, 8);                             // the roots
    k.lathe(col, crown.map(([r, y]) => [r * w, y * (2 - w)]), x, H + 0.16, 0, 14);
    k.glow(x, H + 0.45, 0, glow, 6);
  }
}
