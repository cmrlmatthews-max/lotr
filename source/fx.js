// Atmosphere: quiet effects that make the painted map feel alive.
// Smoke over Mount Doom and Thangorodrim, glows, a dark veil over Mordor, mist on the Dead Marshes,
// faint moving light on the sea and very faint cloud shadows. A switch in the menu turns them off.

/* ---------- where each effect stands ----------
   land: the sheet id ('*' = every sheet). kind: smoke, glow, veil, mist, sea, clouds. at: the card id of the place.
   art: [u, v] the point on the landmark drawing (0..1 from the left and from the bottom) where the effect sits
        while the drawing shows; otherwise the effect sits on the ground at the place.
   Sizes of smoke and glows are in "drawing heights": the height that a landmark drawing has at that distance,
   so an effect keeps the same size beside its drawing at every zoom. */
const FX_TABLE = [
  { land: 'me', kind: 'smoke', at: 'MT036', art: [0.43, 0.68], o: { n: 20, tone: '#3a2d26', alpha: 0.5, life: 15, rise: 1.7, drift: 0.75, w0: 0.14, w1: 0.55 } },
  { land: 'me', kind: 'glow', at: 'MT036', art: [0.43, 0.66], o: { color: '#a3260f', size: 0.95, alpha: 0.3, core: '#ff6a2a', coreSize: 0.2, coreAlpha: 0.55, pulse: true } },
  { land: 'me', kind: 'veil', at: 'realm:mordor', o: { shape: 'Mordor', floor: 0.42, wall: [1.0, 1.55], color: '#1e150f', alpha: 0.44, lift: 0.3, dome: 0.35 } },
  { land: 'me', kind: 'glow', at: 'FT004', art: [0.54, 0.9], o: { color: '#c22a12', size: 0.16, alpha: 0.8, core: '#ff7a3a', coreSize: 0.06, coreAlpha: 0.7 } },
  { land: 'me', kind: 'glow', at: 'TO018', art: [0.5, 0.5], o: { color: '#f0d27a', size: 1.6, alpha: 0.34, core: '#f6e2a0', coreSize: 0.8, coreAlpha: 0.22 } },
  { land: 'me', kind: 'mist', at: 'SW002', o: { color: '#ece6d2', alpha: 0.5, lift: 0.04, pad: 18 } },
  // Thangorodrim: three plumes from the three peaks of the Angband drawing while it shows, else from the three highest points near the place
  { land: 'bel', kind: 'smoke', at: 'b:MT02', art: [[0.33, 0.69], [0.52, 0.78], [0.7, 0.75]], o: { drawingOf: 'angband', plumes: 3, n: 10, tone: '#2a201c', alpha: 0.68, life: 18, rise: 2.3, drift: 0.8, w0: 0.14, w1: 0.62 } },
  { land: 'ama', kind: 'glow', at: 'a:HI02', art: [0.34, 0.6], o: { colors: ['#e9b636', '#b8c8e6'], cycle: 24, size: 2.3, alpha: 0.42, coreSize: 0.45, coreAlpha: 0.24, coreOver: true } },
  { land: '*', kind: 'sea', o: { color: '#fffaea', alpha: 0.55, tile: 34 } },
  { land: '*', kind: 'clouds', o: { color: '#22180f', alpha: 0.075, scale: 620, speed: 1.6 } },
];

const STORE = 'me-explorer.fx';
const store = {
  get() { try { return localStorage.getItem(STORE); } catch (e) { return null; } },
  set(v) { try { localStorage.setItem(STORE, v); } catch (e) { /* storage is not available */ } },
};
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const frac = x => x - Math.floor(x);
const hash = (i, k = 0) => frac(Math.sin(i * 127.1 + k * 311.7) * 43758.5453);

/* ---------- small canvas textures (256 px at most) ---------- */
function noiseCanvas(n, cells, oct, seed) {   // tiling value noise with a few octaves, 0..255 in a grey canvas
  const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d'), im = x.createImageData(n, n), acc = new Float32Array(n * n);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++, cells *= 2, amp *= 0.5) {
    const g = new Float32Array(cells * cells); for (let i = 0; i < g.length; i++) g[i] = hash(i + seed * 101 + o * 977, seed);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const fx = i / n * cells, fy = j / n * cells, x0 = fx | 0, y0 = fy | 0, u = smooth(0, 1, fx - x0), v = smooth(0, 1, fy - y0), x1 = (x0 + 1) % cells, y1 = (y0 + 1) % cells;
      const a = g[y0 * cells + x0], b = g[y0 * cells + x1], cc = g[y1 * cells + x0], d = g[y1 * cells + x1];
      acc[j * n + i] += amp * ((a * (1 - u) + b * u) * (1 - v) + (cc * (1 - u) + d * u) * v);
    }
    tot += amp;
  }
  for (let i = 0; i < acc.length; i++) { const v = acc[i] / tot * 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
  x.putImageData(im, 0, 0); return c;
}
function puffCanvas() {   // one soft, lumpy puff of smoke, painted with a few overlapping blots
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d');
  const blot = (cx, cy, r, a) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.55, `rgba(255,255,255,${a * 0.55})`); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, n, n); };
  blot(64, 64, 58, 0.55);
  for (let i = 0; i < 7; i++) { const an = i / 7 * 6.283 + hash(i, 3), r = 16 + 14 * hash(i, 4); blot(64 + Math.cos(an) * 22, 64 + Math.sin(an) * 22, r, 0.35); }
  const im = x.getImageData(0, 0, n, n);   // a little grain, like a dry brush
  for (let i = 0; i < n * n; i++) im.data[i * 4 + 3] *= 0.82 + 0.18 * hash(i, 9);
  x.putImageData(im, 0, 0); return c;
}
function glowCanvas() {
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.22, 'rgba(255,255,255,.62)'); g.addColorStop(0.5, 'rgba(255,255,255,.2)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, n, n); return c;
}
function rippleCanvas() {   // short engraved strokes of light on the water; it tiles
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, n, n); x.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const cx = hash(i, 1) * n, cy = hash(i, 2) * n, len = 10 + 22 * hash(i, 3), a = 0.35 + 0.65 * hash(i, 4);
    x.strokeStyle = `rgba(255,255,255,${a})`; x.lineWidth = 1.6 + 2 * hash(i, 5);
    for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { x.beginPath(); x.moveTo(cx - len / 2 + ox, cy + oy); x.quadraticCurveTo(cx + ox, cy - 2.5 + oy, cx + len / 2 + ox, cy + oy); x.stroke(); }
  }
  return c;
}
function blur(a, w, h, r, passes = 3) {   // box blur of a float grid, edges clamp
  const t = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < h; j++) { let s = 0; for (let i = -r; i <= r; i++) s += a[j * w + Math.max(0, Math.min(w - 1, i))]; for (let i = 0; i < w; i++) { t[j * w + i] = s / (2 * r + 1); s += a[j * w + Math.min(w - 1, i + r + 1)] - a[j * w + Math.max(0, i - r)]; } }
    for (let i = 0; i < w; i++) { let s = 0; for (let j = -r; j <= r; j++) s += t[Math.max(0, Math.min(h - 1, j)) * w + i]; for (let j = 0; j < h; j++) { a[j * w + i] = s / (2 * r + 1); s += t[Math.min(h - 1, j + r + 1) * w + i] - t[Math.max(0, j - r) * w + i]; } }
  }
  return a;
}
function gridCanvas(a, w, h) {   // a float grid 0..1 -> grey canvas
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), im = x.createImageData(w, h);
  for (let i = 0; i < a.length; i++) { const v = Math.max(0, Math.min(1, a[i])) * 255; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
  x.putImageData(im, 0, 0); return c;
}

/* ---------- shaders ---------- */
const VERT = `varying vec2 vUv; varying vec2 vW;
#include <fog_pars_vertex>
void main() { vUv = uv; vW = (modelMatrix * vec4(position, 1.0)).xz; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`;
// a soft shape (mask) broken up by drifting noise: veil, mist and cloud shadows
const DRAPE_FRAG = `uniform sampler2D mask; uniform sampler2D noise; uniform vec3 color; uniform float alpha; uniform float t; uniform float nScale; uniform vec2 drift; uniform vec2 band; uniform float edge;
varying vec2 vUv; varying vec2 vW;
#include <fog_pars_fragment>
void main() {
  float m = texture2D(mask, vUv).r;
  if (edge > 0.0) m *= smoothstep(0.0, edge, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
  vec2 p = vW * nScale;
  // the pattern moves in the direction of drift; the finer layer a little faster and a little across
  float n = texture2D(noise, p - drift * t).r * 0.62 + texture2D(noise, p * 2.13 + vec2(0.37, 0.71) - (drift * 1.3 + vec2(drift.y, -drift.x) * 0.35) * t).r * 0.38;
  float a = alpha * m * smoothstep(band.x, band.y, n);
  if (a < 0.002) discard;
  gl_FragColor = vec4(color, a);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
// faint moving strokes of light on the sea
const SEA_FRAG = `uniform sampler2D mask; uniform sampler2D ripple; uniform vec3 color; uniform float alpha; uniform float t; uniform vec2 tiles;
varying vec2 vUv; varying vec2 vW;
#include <fog_pars_fragment>
void main() {
  float m = texture2D(mask, vUv).r; if (m < 0.01) discard;
  vec2 p = vUv * tiles;
  float a1 = texture2D(ripple, p + vec2(t * 0.011, t * 0.004)).r;
  float a2 = texture2D(ripple, p * 1.31 + vec2(0.5, 0.21) + vec2(-t * 0.008, t * 0.006)).r;
  float l = max(a1 * (0.55 + 0.45 * sin(t * 0.7 + p.x * 3.1 + p.y * 1.7)), a2 * (0.55 + 0.45 * sin(t * 0.53 - p.x * 2.3 + p.y * 2.9)));
  float a = alpha * m * smoothstep(0.18, 0.85, l);
  if (a < 0.002) discard;
  gl_FragColor = vec4(color, a);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function initFx(MOD) {
  const { THREE, scene, camera, ITEMS, S, hooks, params } = MOD;
  let on = params.get('fx') === '0' ? false : store.get() !== '0';
  const group = new THREE.Group(); group.name = 'fx'; group.visible = on; scene.add(group);
  let FX = [];              // effects of the current sheet: { kind, update(T, view), anim(view) -> fps or 0, center(), dispose() }
  let T = 0, lastStep = 0, sig = '';
  const T_STILL = 6.5;      // the moment shown as a still picture under reduced motion
  const shared = {};        // textures that every sheet uses; made once
  const tex = (k, make, wrap) => { if (shared[k]) return shared[k]; const t = new THREE.CanvasTexture(make()); if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping; return shared[k] = t; };
  const colorOf = s => new THREE.Color(s);
  const disposables = [];   // per sheet: geometries, materials, textures
  const own = o => { disposables.push(o); return o; };

  /* camera helpers */
  const camR = new THREE.Vector3(), camU = new THREE.Vector3(), camF = new THREE.Vector3(), tmp = new THREE.Vector3(), frustum = new THREE.Frustum(), pm = new THREE.Matrix4(), sph = new THREE.Sphere();
  function readCamera() {
    camera.updateMatrixWorld(); const e = camera.matrixWorld.elements;
    camR.set(e[0], e[1], e[2]).normalize(); camU.set(e[4], e[5], e[6]).normalize(); camF.set(-e[8], -e[9], -e[10]).normalize();
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); frustum.setFromProjectionMatrix(pm);
  }
  const inView = (c, r) => { sph.center.copy(c); sph.radius = r; return frustum.intersectsSphere(sph); };

  /* where an effect sits: at a point of the landmark drawing while the drawing shows, else on the ground.
     The sums below repeat how app.js sizes the drawings (updateSprites), so both stay in step. */
  function anchor(it, art, out) {
    const EX = MOD.EX, VF = MOD.VF, hy = MOD.hAt(it.x, it.y);
    out.base.set(MOD.wx(it.x), (hy + 0.03) * EX, MOD.wz(it.y));
    const d = out.base.distanceTo(camera.position), depth = Math.max(1, tmp.copy(out.base).sub(camera.position).dot(camF));
    const px = MOD.clamp(62 + 96 * (1 - d / (1500 * VF)), 62, 158) * (MOD.PHONE ? 0.74 : 1), k = px / MOD.vh * 0.65;
    out.S = k * depth; out.dist = d;   // the height of a drawing at this distance, in km
    const mf = MOD.EXT.modelFade ? MOD.EXT.modelFade(it.id) : 0;
    out.drawing = !!(art && it.art && S.layers.art && MOD.artReady(it.art + ':sprite') && (!it.artNear || d < 1150 * VF) && mf < 0.5);
    out.p.copy(out.base);
    if (out.drawing) out.p.addScaledVector(camR, (art[0] - 0.5) * out.S).addScaledVector(camU, (art[1] - 0.06) * out.S);
    return out;
  }
  const newAnchor = () => ({ base: new THREE.Vector3(), p: new THREE.Vector3(), S: 1, dist: 1, drawing: false });

  /* ---------- smoke ---------- */
  function makeSmoke(it, row) {
    const o = row.o, L = MOD.LAND, PH = MOD.PHONE0, map = tex('puff', puffCanvas), tone = colorOf(o.tone);
    let sources = [{ x: it.x, y: it.y }];
    if (o.plumes > 1) sources = peaks(it.x, it.y, 24, o.plumes, 7);
    const host = o.drawingOf ? Object.values(ITEMS).find(i => i.land === L.id && i.art === o.drawingOf) : it;   // the item whose drawing the plumes start from
    const n = Math.max(4, Math.round(o.n * (PH ? 0.5 : 1)));
    const plumes = sources.map((s, k) => {
      const parts = [];
      for (let i = 0; i < n; i++) {
        const m = own(new THREE.SpriteMaterial({ map, color: tone, transparent: true, depthWrite: false, opacity: 0 }));
        // over the drawings (order 6): the plume may pass in front of a tower, thin as it is
        const sp = new THREE.Sprite(m); sp.renderOrder = 6; sp.frustumCulled = false; group.add(sp);
        parts.push({ sp, j: hash(i + k * 31, 7), r0: hash(i + k * 31, 8) * 6.28, spin: (hash(i + k * 31, 9) - 0.5) * 0.08 });
      }
      const art = row.art ? (Array.isArray(row.art[0]) ? row.art[k] : row.art) : null;
      return { s, parts, a: newAnchor(), art, it: host || it };
    });
    const top = new THREE.Vector3();
    return {
      kind: 'smoke', fps: 30,
      layout(T) {
        for (const pl of plumes) {
          const a = anchor(pl.it, pl.art, pl.a);
          if (!a.drawing) { a.p.copy(a.base); a.p.y = (MOD.hAt(pl.s.x, pl.s.y) + 0.02) * MOD.EX; }
          const Sz = a.S * (o.plumes ? 0.9 : 1);
          pl.parts.forEach((q, i) => {
            const t = frac(i / pl.parts.length + T / o.life + q.j * 0.04), e = Math.pow(t, 1.5);
            q.sp.position.set(a.p.x + Sz * (o.drift * e + 0.05 * Math.sin(q.r0 + T * 0.25)), a.p.y + Sz * o.rise * Math.pow(t, 0.8), a.p.z + Sz * 0.08 * Math.sin(q.r0 * 2 + T * 0.18) * t);
            const w = Sz * (o.w0 + o.w1 * Math.pow(t, 0.7)) * (0.85 + 0.3 * q.j); q.sp.scale.set(w, w, 1);
            q.sp.material.opacity = o.alpha * smooth(0, 0.14, t) * Math.pow(1 - t, 1.1) * (0.8 + 0.2 * q.j);
            q.sp.material.rotation = q.r0 + T * q.spin;
            q.sp.material.depthTest = !a.drawing;   // a plume that leaves a drawing shows wherever the drawing shows, even behind a ridge
          });
        }
      },
      view() { let best = null; for (const pl of plumes) { top.copy(pl.a.p); top.y += pl.a.S * 0.6; if (inView(top, pl.a.S * 1.3) && (!best || pl.a.dist < best)) best = pl.a.dist; } return best; },
      animDist: 1500,
    };
  }
  function peaks(x, y, rkm, count, gap) {   // the highest points near (x, y), at least `gap` km apart
    const W = MOD.W, H = MOD.H, GW = MOD.GW, GH = MOD.GH, h = MOD.heights, cand = [];
    const i0 = Math.max(0, Math.floor((x - rkm) / W * (GW - 1))), i1 = Math.min(GW - 1, Math.ceil((x + rkm) / W * (GW - 1)));
    const j0 = Math.max(0, Math.floor((1 - (y + rkm) / H) * (GH - 1))), j1 = Math.min(GH - 1, Math.ceil((1 - (y - rkm) / H) * (GH - 1)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const px = i / (GW - 1) * W, py = (1 - j / (GH - 1)) * H; if (Math.hypot(px - x, py - y) <= rkm) cand.push([h[j * GW + i], px, py]); }
    cand.sort((a, b) => b[0] - a[0]); const out = [];
    for (const c of cand) { c[0] -= Math.hypot(c[1] - x, c[2] - y) * 0.012; }   // prefer points near the place
    cand.sort((a, b) => b[0] - a[0]);
    for (const c of cand) { if (out.every(p => Math.hypot(p.x - c[1], p.y - c[2]) >= gap)) out.push({ x: c[1], y: c[2] }); if (out.length >= count) break; }
    return out.length ? out : [{ x, y }];
  }

  /* ---------- glow ---------- */
  function makeGlow(it, row) {
    const o = row.o, map = tex('glow', glowCanvas), a = newAnchor();
    const c0 = colorOf(o.colors ? o.colors[0] : o.color), c1 = o.colors ? colorOf(o.colors[1]) : null, cc = colorOf(o.core || (o.colors ? o.colors[0] : o.color));
    const halo = new THREE.Sprite(own(new THREE.SpriteMaterial({ map, color: c0.clone(), transparent: true, depthWrite: false, fog: false })));
    halo.renderOrder = 4; halo.frustumCulled = false; group.add(halo);
    const core = new THREE.Sprite(own(new THREE.SpriteMaterial({ map, color: cc.clone(), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending })));
    core.renderOrder = 6; core.frustumCulled = false; group.add(core);
    if (o.coreOver) halo.renderOrder = 6;   // a light that falls on the drawing as well
    const mix = new THREE.Color();
    return {
      kind: 'glow', fps: o.pulse ? 15 : o.colors ? 8 : 0,
      layout(T) {
        anchor(it, row.art, a); if (!a.drawing) a.p.y += a.S * 0.12;
        // the pulse of Mount Doom: slow and uneven (three slow waves that never line up)
        const pl = o.pulse ? 0.78 + 0.13 * Math.sin(T * 0.9) + 0.07 * Math.sin(T * 2.3 + 1.1) + 0.05 * Math.sin(T * 0.37 + 2.0) : 1;
        let col = c0; if (c1) { const k = 0.5 + 0.5 * Math.sin(T * 6.283 / o.cycle); col = mix.copy(c0).lerp(c1, smooth(0, 1, k)); }
        halo.material.color.copy(col); core.material.color.copy(o.colors ? col : cc);
        halo.position.copy(a.p); core.position.copy(a.p);
        const s = a.S * o.size * (o.pulse ? 0.94 + 0.08 * pl : 1); halo.scale.set(s, s, 1);
        const cs = a.S * o.coreSize * (o.pulse ? 0.9 + 0.15 * pl : 1); core.scale.set(cs, cs, 1);
        halo.material.opacity = o.alpha * pl; core.material.opacity = o.coreAlpha * pl;
        halo.material.depthTest = core.material.depthTest = !a.drawing;   // beside a drawing the glow shows wherever the drawing shows
      },
      view() { return inView(a.p, a.S * o.size) ? a.dist : null; },
      animDist: 1500,
    };
  }

  /* ---------- draped sheets: veil, mist, cloud shadows ---------- */
  // a grid that lies on the ground a little above the highest point under each cell; y is in km (mesh.scale.y = EX)
  function drape(x0, y0, x1, y1, nx, ny, lift) {
    const W = MOD.W, H = MOD.H, GW = MOD.GW, GH = MOD.GH, h = MOD.heights;
    const g = own(new THREE.PlaneGeometry(1, 1, nx, ny)), pos = g.attributes.position, uv = g.attributes.uv;
    const ri = Math.max(1, Math.ceil((x1 - x0) / nx / W * (GW - 1) * 0.7)), rj = Math.max(1, Math.ceil((y1 - y0) / ny / H * (GH - 1) * 0.7));
    for (let k = 0; k < pos.count; k++) {
      const u = uv.getX(k), v = uv.getY(k), x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * v;
      const ci = Math.round(MOD.clamp(x / W, 0, 1) * (GW - 1)), cj = Math.round(MOD.clamp(1 - y / H, 0, 1) * (GH - 1)); let m = 0;
      for (let j = Math.max(0, cj - rj); j <= Math.min(GH - 1, cj + rj); j++) for (let i = Math.max(0, ci - ri); i <= Math.min(GW - 1, ci + ri); i++) m = Math.max(m, h[j * GW + i]);
      pos.setXYZ(k, MOD.wx(x), m + (typeof lift === 'function' ? lift(u, v) : lift), MOD.wz(y));
    }
    pos.needsUpdate = true; g.computeBoundingSphere(); return g;
  }
  function drapeMaterial(mask, o, extra) {
    const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      mask: { value: mask }, noise: { value: tex('noise', () => noiseCanvas(256, 4, 4, 3), true) }, color: { value: colorOf(o.color) }, alpha: { value: o.alpha },
      t: { value: 0 }, nScale: { value: 1 / 180 }, drift: { value: new THREE.Vector2(0.004, 0.0015) }, band: { value: new THREE.Vector2(0.25, 0.75) }, edge: { value: 0 },
    }]);
    u.mask.value = mask; u.noise.value = tex('noise', () => noiseCanvas(256, 4, 4, 3), true);   // merge() clones textures: put the shared ones back
    Object.entries(extra || {}).forEach(([k, v]) => { if (u[k].value && u[k].value.set && Array.isArray(v)) u[k].value.set(...v); else u[k].value = v; });
    return own(new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: DRAPE_FRAG, transparent: true, depthWrite: false, fog: true }));
  }
  // a mask on a rectangle of the sheet: a polygon of the map (by card id or name), else a circle
  function regionMask(rect, n, feat, cx, cy, r) {
    const [x0, y0, x1, y1] = rect, w = n, hgt = Math.max(8, Math.round(n * (y1 - y0) / (x1 - x0)));
    const c = document.createElement('canvas'); c.width = w; c.height = hgt; const x = c.getContext('2d');
    x.fillStyle = '#000'; x.fillRect(0, 0, w, hgt); x.fillStyle = '#fff';
    const X = px => (px - x0) / (x1 - x0) * w, Y = py => (1 - (py - y0) / (y1 - y0)) * hgt;
    if (feat && feat.geom) { x.beginPath(); for (const p of feat.geom) { for (let i = 0; i < p.length; i += 2) i ? x.lineTo(X(p[i]), Y(p[i + 1])) : x.moveTo(X(p[i]), Y(p[i + 1])); x.closePath(); } x.fill('evenodd'); }
    else { x.beginPath(); x.ellipse(X(cx), Y(cy), r / (x1 - x0) * w, r / (y1 - y0) * hgt, 0, 0, 7); x.fill(); }
    const d = x.getImageData(0, 0, w, hgt).data, a = new Float32Array(w * hgt); for (let i = 0; i < a.length; i++) a[i] = d[i * 4] / 255;
    c.width = c.height = 0; return { a, w, h: hgt, X: i => x0 + (i + 0.5) / w * (x1 - x0), Y: j => y1 - (j + 0.5) / hgt * (y1 - y0) };
  }
  const findFeat = (card, name) => (MOD.LAND.features || []).find(f => f.geom && ((card && f.card === card) || (name && f.name === name)));

  function makeVeil(it, row) {
    const o = row.o, R = it.radius || 200, pad = R * 1.35, rect = [it.x - pad, it.y - pad, it.x + pad, it.y + pad];
    const M = regionMask(rect, 160, findFeat(it.id, o.shape), it.x, it.y, R * 1.1), a = M.a, w = M.w, hh = M.h;
    // keep the shadow on the high plateau inside the walls: a fill from the centre over the plateau, lighter on the high ridges
    const seen = new Uint8Array(a.length), st = [], ci = Math.floor((it.x - rect[0]) / (rect[2] - rect[0]) * w), cj = Math.floor((1 - (it.y - rect[1]) / (rect[3] - rect[1])) * hh);
    const ok = k => a[k] > 0.5 && MOD.hAt(M.X(k % w), M.Y((k / w) | 0)) > o.floor && Math.hypot(M.X(k % w) - it.x, M.Y((k / w) | 0) - it.y) < R * 1.3;
    if (ok(cj * w + ci)) { st.push(cj * w + ci); seen[cj * w + ci] = 1; }
    while (st.length) { const k = st.pop(), i = k % w, j = (k / w) | 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= w || jj >= hh) continue; const q = jj * w + ii; if (!seen[q] && ok(q)) { seen[q] = 1; st.push(q); } } }
    if (!st.length && !seen.some(v => v)) seen.fill(1);   // no plateau found: use the polygon or circle as it is
    // shrink the shape inward (about 20 km) so that its edge lies on the walls, not outside them; then soften it
    for (let k = 0; k < a.length; k++) a[k] = seen[k] ? a[k] : 0;
    blur(a, w, hh, 4); for (let k = 0; k < a.length; k++) a[k] = smooth(0.6, 0.97, a[k]) * (1 - 0.92 * smooth(o.wall[0], o.wall[1], MOD.hAt(M.X(k % w), M.Y((k / w) | 0))));
    blur(a, w, hh, 2, 3);
    const mt = own(new THREE.CanvasTexture(gridCanvas(a, w, hh)));
    const g = drape(rect[0], rect[1], rect[2], rect[3], 72, 72, (u, v) => o.lift + o.dome * Math.max(0, 1 - ((u - 0.5) ** 2 + (v - 0.5) ** 2) * 4));
    const m = drapeMaterial(mt, o, { nScale: 1 / 140, drift: [0.0035, 0.0012], band: [0.05, 0.8] });
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 3; group.add(mesh);
    const c = new THREE.Vector3(MOD.wx(it.x), 0, MOD.wz(it.y));
    return {
      kind: 'veil', fps: 10, mesh,
      layout(T) { mesh.scale.y = MOD.EX; m.uniforms.t.value = T; },
      view() { c.y = MOD.hAt(it.x, it.y) * MOD.EX; return inView(c, pad) ? c.distanceTo(camera.position) - pad * 0.5 : null; },
      animDist: 1200,
    };
  }
  function makeMist(it, row) {
    const o = row.o, feat = findFeat(it.id); let rect;
    if (feat) { let a = [1e9, 1e9, -1e9, -1e9]; for (const p of feat.geom) for (let i = 0; i < p.length; i += 2) a = [Math.min(a[0], p[i]), Math.min(a[1], p[i + 1]), Math.max(a[2], p[i]), Math.max(a[3], p[i + 1])]; rect = [a[0] - o.pad, a[1] - o.pad, a[2] + o.pad, a[3] + o.pad]; }
    else { const r = Math.sqrt((it.area || 900) / Math.PI) + o.pad; rect = [it.x - r, it.y - r, it.x + r, it.y + r]; }
    const M = regionMask(rect, 96, feat, it.x, it.y, Math.sqrt((it.area || 900) / Math.PI));
    blur(M.a, M.w, M.h, 3);
    const mt = own(new THREE.CanvasTexture(gridCanvas(M.a, M.w, M.h)));
    const g = drape(rect[0], rect[1], rect[2], rect[3], 40, 40, o.lift);
    const m = drapeMaterial(mt, o, { nScale: 1 / 45, drift: [0.006, -0.002], band: [0.3, 0.8] });
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 3; group.add(mesh);
    const c = new THREE.Vector3(MOD.wx((rect[0] + rect[2]) / 2), 0, MOD.wz((rect[1] + rect[3]) / 2)), rad = Math.hypot(rect[2] - rect[0], rect[3] - rect[1]) / 2;
    return {
      kind: 'mist', fps: 10, mesh,
      layout(T) { mesh.scale.y = MOD.EX; m.uniforms.t.value = T; },
      view() { return inView(c, rad) ? c.distanceTo(camera.position) : null; },
      animDist: 900,
    };
  }
  function makeClouds(row) {
    const o = row.o, W = MOD.W, H = MOD.H;
    const one = tex('white', () => { const c = document.createElement('canvas'); c.width = c.height = 4; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 4, 4); return c; });
    const g = drape(0, 0, W, H, 64, Math.round(64 * H / W), 0.06);
    const m = drapeMaterial(one, o, { nScale: 1 / o.scale, drift: [o.speed / o.scale, 0], band: [0.5, 0.85], edge: 0.06 });
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 1; group.add(mesh);
    // drift east: the pattern moves toward +x (world x grows to the east)
    return { kind: 'clouds', fps: 0, mesh, layout(T) { mesh.scale.y = MOD.EX; m.uniforms.t.value = T + 40; }, view: () => null };
  }
  function makeSea(row) {
    const o = row.o, W = MOD.W, H = MOD.H, GW = MOD.GW, GH = MOD.GH, h = MOD.heights, PH = MOD.PHONE0;
    // the mask: sea cells (height 0) on a grid of 256 px at most, brighter near the coast
    const n = 256, w = W >= H ? n : Math.round(n * W / H), hh = W >= H ? Math.round(n * H / W) : n;
    const sea = new Float32Array(w * hh); let any = 0;
    for (let j = 0; j < hh; j++) for (let i = 0; i < w; i++) {
      let s = 0, c = 0; const gi0 = Math.floor(i / w * GW), gi1 = Math.max(gi0 + 1, Math.floor((i + 1) / w * GW)), gj0 = Math.floor(j / hh * GH), gj1 = Math.max(gj0 + 1, Math.floor((j + 1) / hh * GH));
      for (let gj = gj0; gj < gj1; gj++) for (let gi = gi0; gi < gi1; gi++) { s += h[gj * GW + gi] <= 0.0005 ? 1 : 0; c++; }
      sea[j * w + i] = s / c; any += s;
    }
    if (!any) return null;
    const near = blur(sea.map(v => 1 - v), w, hh, 6);   // how much land is close by
    const a = new Float32Array(w * hh);
    for (let k = 0; k < a.length; k++) a[k] = smooth(0.85, 1, sea[k]) * (0.3 + 0.7 * smooth(0.02, 0.35, near[k]));
    blur(a, w, hh, 1, 1);
    const mt = own(new THREE.CanvasTexture(gridCanvas(a, w, hh)));
    const g = own(new THREE.PlaneGeometry(W, H)); g.rotateX(-Math.PI / 2);
    const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { mask: { value: null }, ripple: { value: null }, color: { value: colorOf(o.color) }, alpha: { value: o.alpha * (PH ? 0.5 : 1) }, t: { value: 0 }, tiles: { value: new THREE.Vector2(W / o.tile, H / o.tile) } }]);
    u.mask.value = mt; u.ripple.value = tex('ripple', rippleCanvas, true);
    const m = own(new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: SEA_FRAG, transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    const mesh = new THREE.Mesh(g, m); mesh.renderOrder = 0; group.add(mesh);
    return {
      kind: 'sea', fps: PH ? 0 : 15, mesh,
      layout(T) { mesh.position.y = 0.02 * MOD.EX; u.t.value = PH ? 3 : T; },
      view() {   // sea counts as in view when the camera is close and there is water near the middle of the screen
        const t = MOD.controls.target, d = camera.position.distanceTo(t); if (d > 900 * MOD.VF) return null;
        const cx = t.x + W / 2, cy = H / 2 - t.z, r = d * 0.6;
        for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const x = cx + i * r / 2, y = cy + j * r / 2; if (x > 0 && y > 0 && x < W && y < H && MOD.hAt(x, y) <= 0.001) return d; }
        return null;
      },
      animDist: 900,
    };
  }

  /* ---------- build and remove ---------- */
  function build(L) {
    clear();
    for (const row of FX_TABLE) {
      if (row.land !== '*' && row.land !== L.id) continue;
      if (row.kind === 'clouds' && MOD.PHONE0) continue;
      const it = row.at ? ITEMS[row.at] : null; if (row.at && (!it || it.land !== L.id)) continue;   // skip a row when its place is not on this sheet
      const e = MOD.tryRun(() => row.kind === 'smoke' ? makeSmoke(it, row) : row.kind === 'glow' ? makeGlow(it, row) : row.kind === 'veil' ? makeVeil(it, row) : row.kind === 'mist' ? makeMist(it, row) : row.kind === 'sea' ? makeSea(row) : row.kind === 'clouds' ? makeClouds(row) : null);
      if (e) FX.push(e);
    }
    sig = ''; layout(MOD.RM ? T_STILL : T);
  }
  function clear() {
    for (let i = group.children.length - 1; i >= 0; i--) group.remove(group.children[i]);
    for (const d of disposables) d.dispose(); disposables.length = 0; FX = [];
  }
  function layout(t) { readCamera(); for (const e of FX) e.layout(t); }

  /* ---------- the loop ---------- */
  hooks.land.push(L => { build(L); });
  hooks.clear.push(() => { clear(); });
  hooks.frame.push((dt, now) => {
    if (!on || !FX.length || MOD.covered) return false;   // nothing to draw below a dialog that hides the map
    readCamera();
    const s = [camera.position.x, camera.position.y, camera.position.z, MOD.EX, MOD.vh, S.layers.art ? 1 : 0].map(v => v.toFixed(2)).join(',');
    const moved = s !== sig; sig = s;
    if (MOD.RM) { if (moved) layout(T_STILL); return false; }   // a still picture: never ask for frames
    // the highest frame rate that an animated effect in view asks for (0: nothing moves in view)
    let fps = 0; for (const e of FX) if (e.fps) { const d = e.view(); if (d !== null && d < e.animDist * MOD.VF) fps = Math.max(fps, e.fps); }
    if (MOD.PHONE0) fps = Math.min(fps, 15);
    const step = fps > 0 && now - lastStep >= 1000 / fps - 2;
    if (step || moved) { T += Math.min(0.1, Math.max(0, (now - lastStep) / 1000)); lastStep = now; layout(T); }
    return step;
  });

  /* ---------- the switch ---------- */
  function setOn(v) {
    on = !!v; group.visible = on; const ck = document.getElementById('fx-on'); if (ck) ck.checked = on;
    if (on) { sig = ''; layout(MOD.RM ? T_STILL : T); }
    MOD.dirty();
  }
  const ck = document.getElementById('fx-on');
  let touched = false;   // the reader used the switch: ?fx=0 leaves the address
  MOD.urlState.push(p => { if (touched) p.delete('fx'); });
  if (ck) { ck.checked = on; ck.addEventListener('change', () => { setOn(ck.checked); touched = true; store.set(on ? '1' : '0'); MOD.syncUrl(); MOD.say(on ? 'Atmosphere on' : 'Atmosphere off'); }); }
  return { setOn, isOn: () => on };
}
