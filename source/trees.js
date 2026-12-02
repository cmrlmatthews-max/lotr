// Family trees: a menu list, a modal dialog that draws one tree (pan and zoom), and a "Family tree" block on person cards.
// The data is MOD.D.trees (one object for each tree: id, title, sub, blurb, sources, confidence, notes, roots).

const BW = 164;    // width of a person box (layout units = CSS pixels at zoom 1)
const ML = 28;     // length of the marriage link between two boxes
const HG = 22;     // gap between the subtrees of siblings
const RG = 76;     // gap between two roots
const VG = 70;     // vertical gap between two generations
const PAD = 48;    // empty border around the drawing
const LINKY = 21;  // height of the marriage link below the top of a box
const KMAX = 1.6;  // the largest zoom

export function initTrees(MOD) {
  const { $, esc, clamp } = MOD;
  const TREES = (MOD.D && MOD.D.trees) || [];
  const wrap = $('#trees'), dlgEl = wrap && wrap.querySelector('.tdlg'), area = $('#trees-area'), layer = $('#trees-w');
  const list = $('#treelist');
  if (!wrap || !TREES.length) { if (list) list.innerHTML = '<p class="muted">No family trees loaded.</p>'; return { open() {}, close() {} }; }
  const byId = new Map(TREES.map(t => [t.id, t]));
  const dlg = MOD.dialog('trees', wrap, dlgEl);
  const pick = $('#trees-pick'), foot = $('#trees-foot'), info = $('#trees-info');

  /* ---------- index: which trees hold a person (by card id) ---------- */
  const inTrees = new Map();   // card id -> [tree id]
  const walk = (n, f) => { f(n); for (const u of n.unions || []) { if (u.spouse) f(u.spouse); for (const c of u.children || []) walk(c, f); } };
  for (const t of TREES) for (const r of t.roots || []) walk(r, p => {
    if (p.id && MOD.ITEMS[p.id]) { const L = inTrees.get(p.id) || []; if (!L.includes(t.id)) L.push(t.id); inTrees.set(p.id, L); }
  });

  /* ---------- the menu list and the select ---------- */
  if (list) {
    list.innerHTML = TREES.map(t => `<button type="button" data-tree="${esc(t.id)}"><b>${esc(t.title)}</b><span>${esc(t.sub || '')}</span></button>`).join('');
    list.addEventListener('click', e => { const b = e.target.closest('button[data-tree]'); if (b) open(b.dataset.tree); });
  }
  pick.innerHTML = TREES.map(t => `<option value="${esc(t.id)}">${esc(t.title)}</option>`).join('');
  pick.addEventListener('change', () => show(pick.value, null, true));
  $('#trees-fit').addEventListener('click', () => fit(true));
  $('#trees-x').addEventListener('click', close);
  wrap.addEventListener('click', e => { if (e.target === wrap) close(); });   // a click on the dark border closes

  /* ---------- the "Family tree" block on person cards ---------- */
  MOD.hooks.card.push((it, extra) => {
    const L = it && it.type === 'person' ? inTrees.get(it.id) : null; if (!L) return;
    extra.push(`<h4>Family tree</h4><div class="chips">${L.map(tid => `<a class="chip" data-tree="${esc(tid)}" tabindex="0" role="button" data-kb>${esc(byId.get(tid).title)}</a>`).join(' ')}</div>`);
  });
  MOD.card.addEventListener('click', e => { const c = e.target.closest('[data-tree]'); if (c) { e.preventDefault(); open(c.dataset.tree, MOD.S.sel); } });

  /* ---------- state of the view ---------- */
  let cur = null;            // the tree on screen
  let boxes = [];            // every box of the tree on screen
  let TW = 1, TH = 1;        // size of the drawing in layout units
  let k = 1, tx = 0, ty = 0; // zoom and pan
  let anim = 0, hiBox = null;
  let gk = 1, gx = 0, gy = 0;  // where the current ease ends

  /* ---------- layout ---------- */
  // A subtree is { boxes, unions, cont }. cont[2i] = { l, r }: the left and right edge of the boxes in the i-th row below
  // the top of the subtree; cont[2i + 1]: the same for the lines that hang below that row (null when there are none). Subtrees pack side by side by these contours,
  // so a short branch can stand beside a wide generation further down (Reingold and Tilford).
  function mkBox(p, depth, role, extra) {
    const b = { p, depth, role, x: 0, h: 0, el: null, card: !!(p.id && MOD.ITEMS[p.id]), ...extra };
    boxes.push(b); return b;
  }
  function shift(sub, dx) {
    for (const b of sub.boxes) b.x += dx; for (const u of sub.unions) u.dx += dx; for (const c of sub.cont) if (c) { c.l += dx; c.r += dx; }
  }
  function pack(subs, gap) {   // place subtrees left to right; returns the merged contour
    let acc = [];
    for (const s of subs) {
      if (acc.length) {
        let off = -Infinity; const n = Math.min(acc.length, s.cont.length);
        for (let i = 0; i < n; i++) if (acc[i] && s.cont[i]) off = Math.max(off, acc[i].r + gap - s.cont[i].l);
        if (off > -Infinity) shift(s, off);
      }
      s.cont.forEach((c, i) => { if (!c) { if (!acc[i]) acc[i] = null; return; } if (acc[i]) { acc[i].l = Math.min(acc[i].l, c.l); acc[i].r = Math.max(acc[i].r, c.r); } else acc[i] = { l: c.l, r: c.r }; });
    }
    return acc;
  }
  function lay(n, depth, parent) {
    const P = mkBox(n, depth, 'main', { parent });
    const U = n.unions || [];
    const sp = U.map(u => (u.spouse ? mkBox(u.spouse, depth, 'spouse', { partner: P }) : null));
    // the row of this person and the spouses; drop = where the line to the children starts
    const drops = []; const two = U.length === 2 && sp[0] && sp[1];
    if (two) {   // first spouse on the left, second on the right
      sp[0].x = 0; P.x = BW + ML; sp[1].x = 2 * (BW + ML);
      drops.push({ dx: BW + ML / 2, kind: 'link' }, { dx: 2 * BW + 1.5 * ML, kind: 'link' });
    } else {
      P.x = 0; let x = BW + ML, first = true;
      U.forEach((u, i) => {
        if (!sp[i]) { drops.push({ dx: BW / 2, kind: 'down' }); return; }
        sp[i].x = x;
        drops.push(first ? { dx: x - ML / 2, kind: 'link' } : { dx: x + BW / 2, kind: 'arc' });
        first = false; x += BW + ML;
      });
    }
    const row = [P, ...sp.filter(Boolean)];
    // the children of all unions, packed in order
    const kids = [], owner = [];
    U.forEach((u, i) => (u.children || []).forEach(c => { kids.push(lay(c, depth + 1, { box: P, spouse: sp[i] })); owner.push(i); }));
    const below = pack(kids, HG);
    const kb = i => kids.filter((s, j) => owner[j] === i).map(s => s.boxes[0]);
    const withKids = U.map((u, i) => kb(i)).map((L, i) => ({ i, L })).filter(o => o.L.length);
    // place the row over the children
    let off = 0;
    if (withKids.length) {
      if (two && withKids.length === 2) {
        const a = withKids[0].L, b = withKids[1].L;
        off = (a[a.length - 1].x + BW + b[0].x) / 2 - (P.x + BW / 2);
      } else off = withKids.reduce((s, o) => s + (o.L[0].x + o.L[o.L.length - 1].x + BW) / 2 - drops[o.i].dx, 0) / withKids.length;
    }
    for (const b of row) b.x += off;
    const out = { boxes: [...row], unions: [], cont: [] };
    const top = { l: Math.min(...row.map(b => b.x)), r: Math.max(...row.map(b => b.x + BW)) };
    let lines = null;   // the lines that hang below this row
    for (const s of kids) { out.boxes.push(...s.boxes); out.unions.push(...s.unions); }
    U.forEach((u, i) => {
      const L = kb(i), dx = drops[i].dx + off;
      out.unions.push({ dx, kind: drops[i].kind, a: sp[i], p: P, depth, kids: L, idx: withKids.findIndex(o => o.i === i), n: withKids.length });
      for (const c of L) { lines = lines || { l: dx, r: dx }; lines.l = Math.min(lines.l, dx, c.x + BW / 2 - 2); lines.r = Math.max(lines.r, dx, c.x + BW / 2 + 2); }
    });
    out.cont = [top, lines, ...below];
    return out;
  }

  /* ---------- words for the screen reader ---------- */
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  function label(b) {
    const p = b.p, bits = [p.name + '.'];
    if (p.gap) bits.push('Several generations in one box.');
    if (p.note) bits.push(p.note + '.');
    if (p.dates) bits.push(p.dates + '.');
    if (b.role === 'main' && b.parent) {
      const a = b.parent.box.p.name, s = b.parent.spouse ? b.parent.spouse.p.name : null;
      bits.push(`Child of ${a}${s ? ' and ' + s : ''}.`);
    }
    if (b.role === 'spouse') bits.push(`Married to ${b.partner.p.name}.`);
    const src = b.role === 'main' ? p.unions || [] : (b.partner.p.unions || []).filter(u => u.spouse === p);
    const nk = src.reduce((s, u) => s + (u.children || []).length, 0);
    if (nk) bits.push(plural(nk, 'child', 'children') + '.');
    if (b.card) bits.push('Opens the card.');
    return bits.join(' ').replace(/\.\./g, '.');
  }

  /* ---------- drawing ---------- */
  function boxHtml(b) {
    const p = b.p, t = p.tree && p.tree !== cur.id && byId.get(p.tree);
    const inner = `<b>${esc(p.name)}</b>${p.note ? `<small>${esc(p.note)}</small>` : ''}${p.dates ? `<small>${esc(p.dates)}</small>` : ''}`;
    const main = b.card
      ? `<button type="button" class="tn" data-id="${esc(p.id)}" aria-label="${esc(label(b))}">${inner}</button>`
      : `<div class="tn" role="group" aria-label="${esc(label(b))}">${inner}</div>`;
    const go = t ? `<button type="button" class="tl" data-goto="${esc(t.id)}" aria-label="${esc(`${p.name} in the tree ${t.title}`)}">&rarr; ${esc(t.title)}</button>` : '';
    return main + go;
  }
  function render(t) {
    cancelAnimationFrame(anim); cur = t; boxes = []; hiBox = null;
    layer.innerHTML = '';
    // 1. layout in x
    const subs = (t.roots || []).map(r => lay(r, 0, null));
    const all = pack(subs, RG), x0 = Math.min(...all.filter(Boolean).map(c => c.l)), x1 = Math.max(...all.filter(Boolean).map(c => c.r));
    for (const s of subs) shift(s, -x0);
    const unions = subs.flatMap(s => s.unions);
    const width = Math.max(BW, x1 - x0);
    // 2. make the boxes; tab order goes by generation, then from left to right
    boxes.sort((a, b) => a.depth - b.depth || a.x - b.x);
    const frag = document.createDocumentFragment();
    for (const b of boxes) {
      const el = document.createElement('div');
      el.className = 'tb' + (b.card ? ' card' : ' plain') + (b.p.gap ? ' gap' : '') + (b.role === 'spouse' ? ' sp' : '');
      el.style.width = BW + 'px'; el.innerHTML = boxHtml(b); b.el = el; el._b = b; frag.appendChild(el);
    }
    layer.appendChild(frag);
    // 3. heights: each generation gets the height of its tallest box
    const rowH = [];
    for (const b of boxes) { b.h = b.el.offsetHeight; rowH[b.depth] = Math.max(rowH[b.depth] || 0, b.h); }
    const rowY = [PAD]; for (let d = 1; d < rowH.length; d++) rowY[d] = rowY[d - 1] + rowH[d - 1] + VG;
    for (const b of boxes) { b.y = rowY[b.depth]; b.el.style.left = (PAD + b.x) + 'px'; b.el.style.top = b.y + 'px'; }
    TW = width + 2 * PAD; TH = rowY[rowY.length - 1] + rowH[rowH.length - 1] + PAD;
    layer.style.width = TW + 'px'; layer.style.height = TH + 'px';
    // 4. lines: marriage links, and lines with right angles from each union down to its children
    const d = [], r1 = v => Math.round(v * 2) / 2;
    const M = (x0, y0) => `M${r1(x0)} ${r1(y0)}`, L = (x1, y1) => `L${r1(x1)} ${r1(y1)}`;
    for (const u of unions) {
      const P = u.p, y0 = rowY[u.depth], cx = PAD + u.dx;
      let sy;
      if (u.kind === 'link') {
        const l = PAD + Math.min(P.x, u.a.x) + BW, r = PAD + Math.max(P.x, u.a.x), ly = y0 + LINKY;
        d.push(M(l, ly - 2.5) + L(r, ly - 2.5), M(l, ly + 2.5) + L(r, ly + 2.5));
        sy = ly + 2.5;
      } else if (u.kind === 'arc') {   // a later spouse who does not stand next to the person: a link over the boxes
        const ax = PAD + P.x + BW * 0.75, bx2 = PAD + u.a.x + BW / 2, top = y0 - 12;
        d.push(M(ax, y0) + L(ax, top) + L(bx2, top) + L(bx2, y0));
        sy = y0 + u.a.h;
      } else sy = y0 + P.h;
      if (!u.kids.length) continue;
      const by = y0 + rowH[u.depth] + VG * (u.n > 1 ? 0.32 + 0.36 * u.idx / (u.n - 1) : 0.5);
      const xs = u.kids.map(c => PAD + c.x + BW / 2);
      d.push(M(cx, sy) + L(cx, by));
      const lo = Math.min(cx, ...xs), hi = Math.max(cx, ...xs);
      if (hi - lo > 0.5) d.push(M(lo, by) + L(hi, by));
      for (const kx of xs) d.push(M(kx, by) + L(kx, rowY[u.depth + 1]));
    }
    const svg = `<svg width="${TW}" height="${TH}" viewBox="0 0 ${TW} ${TH}" aria-hidden="true"><path d="${d.join('')}"/></svg>`;
    layer.insertAdjacentHTML('afterbegin', svg);
    // 5. the head and the foot
    $('#trees-title').textContent = t.title; $('#trees-sub').textContent = t.sub || '';
    pick.value = t.id;
    const notes = (t.notes || []).length ? `<ul>${t.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : '';
    const conf = t.confidence || 'medium';
    foot.querySelector('summary').innerHTML = `<span class="tsh">About this tree</span>${t.blurb ? `<span class="tbl">${esc(t.blurb)}</span>` : ''}`;
    info.innerHTML = `${notes}${(t.sources || []).length ? `<p><b>Sources:</b> ${t.sources.map(esc).join('; ')}</p>` : ''}<p class="tconf c-${esc(conf)}">Confidence: ${esc(conf)}${conf === 'high' ? '' : '. Check this tree against the books.'}</p>`;
  }

  /* ---------- pan and zoom ---------- */
  const aw = () => area.clientWidth, ah = () => area.clientHeight;
  const fitK = () => Math.min((aw() - 24) / TW, (ah() - 24) / TH);
  const kmin = () => Math.min(fitK(), 1);
  function clampView(K, X, Y) {
    K = clamp(K, kmin(), KMAX);
    const m = 60, cw = TW * K, ch = TH * K, W = aw(), H = ah();
    X = cw <= W ? (W - cw) / 2 : clamp(X, W - cw - m, m);
    Y = ch <= H ? (H - ch) / 2 : clamp(Y, H - ch - m, m);
    return [K, X, Y];
  }
  function apply() { layer.style.transform = `translate(${tx}px,${ty}px) scale(${k})`; }
  function setView(K, X, Y, smooth) {
    [K, X, Y] = clampView(K, X, Y); cancelAnimationFrame(anim); gk = K; gx = X; gy = Y;
    if (!smooth || MOD.RM) { k = K; tx = X; ty = Y; apply(); return; }
    const k0 = k, x0 = tx, y0 = ty, t0 = performance.now(), dur = 280;
    const step = now => {
      const f = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - f, 3);
      k = k0 + (K - k0) * e; tx = x0 + (X - x0) * e; ty = y0 + (Y - y0) * e; apply();
      if (f < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  function zoomAt(sx, sy, K, smooth) {   // keep the point under (sx, sy) in place; keys start from the end of a running ease
    const k0 = smooth ? gk : k, x0 = smooth ? gx : tx, y0 = smooth ? gy : ty;
    K = clamp(K, kmin(), KMAX); const lx = (sx - x0) / k0, ly = (sy - y0) / k0;
    setView(K, sx - lx * K, sy - ly * K, smooth);
  }
  function fit(smooth) { const K = Math.min(fitK(), 1.2); setView(K, (aw() - TW * K) / 2, (ah() - TH * K) / 2, smooth); }
  function centerOn(b, smooth, K) {
    K = clamp(K || Math.max(k, 0.85), kmin(), KMAX);
    const cx = PAD + b.x + BW / 2, cy = b.y + b.h / 2;
    setView(K, aw() / 2 - cx * K, ah() * 0.45 - cy * K, smooth);
  }
  function startView() {   // the whole tree if it is readable, else the top of the tree
    const f = fitK();
    if (f >= (MOD.PHONE ? 0.9 : 0.62)) { fit(false); return; }
    const K = MOD.PHONE ? 0.85 : 0.9, top = boxes.filter(b => b.depth === 0);
    const first = top.find(b => b.role === 'main') || boxes[0];
    setView(K, aw() / 2 - (PAD + first.x + BW / 2) * K, 16, false);
  }
  function ensureVisible(el) {   // a focused button scrolls into view
    const r = el.getBoundingClientRect(), a = area.getBoundingClientRect(), m = 24;
    let dx = 0, dy = 0;
    if (r.left < a.left + m) dx = a.left + m - r.left; else if (r.right > a.right - m) dx = a.right - m - r.right;
    if (r.top < a.top + m) dy = a.top + m - r.top; else if (r.bottom > a.bottom - m) dy = a.bottom - m - r.bottom;
    if (dx || dy) setView(k, tx + dx, ty + dy, true);
  }

  // pointers: one pointer pans, two pointers pinch
  const pts = new Map(); let moved = 0, swallow = false, pinch = null, panFrom = null;
  const local = e => { const a = area.getBoundingClientRect(); return [e.clientX - a.left, e.clientY - a.top]; };
  area.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    cancelAnimationFrame(anim); swallow = false;
    pts.set(e.pointerId, local(e));
    if (pts.size === 1) { moved = 0; panFrom = local(e); pinch = null; }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; moved = 99; area.setPointerCapture(e.pointerId); }
  });
  area.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    const p = local(e); pts.set(e.pointerId, p);
    if (pts.size >= 2 && pinch) {
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const K = clamp(k * d / (pinch.d || 1), kmin(), KMAX), lx = (pinch.m[0] - tx) / k, ly = (pinch.m[1] - ty) / k;
      [k, tx, ty] = clampView(K, m[0] - lx * K, m[1] - ly * K); gk = k; gx = tx; gy = ty; apply();
      pinch = { d, m };
    } else if (pts.size === 1 && panFrom) {
      const dx = p[0] - panFrom[0], dy = p[1] - panFrom[1];
      if (moved < 6) { moved = Math.hypot(dx, dy); if (moved >= 6) { area.setPointerCapture(e.pointerId); area.classList.add('drag'); } else return; }
      [k, tx, ty] = clampView(k, tx + dx, ty + dy); gk = k; gx = tx; gy = ty; apply(); panFrom = p;
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (moved >= 6) swallow = true;
    if (pts.size === 1) { panFrom = [...pts.values()][0]; pinch = null; }
    if (!pts.size) { area.classList.remove('drag'); panFrom = null; pinch = null; }
  };
  area.addEventListener('pointerup', up); area.addEventListener('pointercancel', up);
  area.addEventListener('click', e => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } }, true);
  area.addEventListener('wheel', e => {
    e.preventDefault(); cancelAnimationFrame(anim);
    const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    const [sx, sy] = local(e); zoomAt(sx, sy, k * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0016)), false);
  }, { passive: false });
  for (const g of ['gesturestart', 'gesturechange']) area.addEventListener(g, e => e.preventDefault());   // Safari: no page zoom over the tree
  area.addEventListener('focusin', e => { if (e.target.matches('button')) ensureVisible(e.target.closest('.tb') || e.target); });
  area.addEventListener('scroll', () => { area.scrollLeft = 0; area.scrollTop = 0; });   // focus must not scroll the area; the pan does that

  // keys: + and - zoom, arrow keys pan
  dlgEl.addEventListener('keydown', e => {
    if (e.key === 'Escape' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest('select')) return;
    const c = [aw() / 2, ah() / 2], step = 90;
    let used = true;
    if (e.key === '+' || e.key === '=') zoomAt(c[0], c[1], gk * 1.25, true);
    else if (e.key === '-' || e.key === '_') zoomAt(c[0], c[1], gk / 1.25, true);
    else if (e.key === 'ArrowLeft') setView(gk, gx + step, gy, true);
    else if (e.key === 'ArrowRight') setView(gk, gx - step, gy, true);
    else if (e.key === 'ArrowUp') setView(gk, gx, gy + step, true);
    else if (e.key === 'ArrowDown') setView(gk, gx, gy - step, true);
    else used = false;
    if (used) { e.preventDefault(); e.stopPropagation(); }
  });
  const refit = () => { if (dlg.isOpen() && cur) setView(k, tx, ty, false); };   // the area changes size: keep the tree in view
  if (window.ResizeObserver) new ResizeObserver(refit).observe(area); else window.addEventListener('resize', refit);

  /* ---------- actions inside the tree ---------- */
  layer.addEventListener('click', e => {
    const g = e.target.closest('.tl[data-goto]');
    if (g) { const b = g.closest('.tb')._b; show(g.dataset.goto, { id: b.p.id, name: b.p.name }, true); return; }
    const n = e.target.closest('.tn[data-id]');
    if (n && MOD.ITEMS[n.dataset.id]) { close(); document.body.classList.remove('menu'); MOD.select(n.dataset.id); }
  });

  function find(who) {   // the box of a person: same card id first, else the same name; a main box wins over a spouse box
    if (!who) return null;
    const pref = L => L.find(b => b.role === 'main') || L[0] || null;
    if (who.id) { const r = pref(boxes.filter(b => b.p.id === who.id)); if (r) return r; }
    return who.name ? pref(boxes.filter(b => b.p.name === who.name)) : null;
  }
  function highlight(b) {
    if (hiBox) hiBox.el.classList.remove('hi');
    hiBox = b; if (b) b.el.classList.add('hi');
  }
  function show(id, who, announce) {
    const t = byId.get(id) || byId.get('tree:' + id); if (!t) return false;
    render(t);
    const b = find(who);
    if (b) { highlight(b); centerOn(b, false, MOD.PHONE ? 0.9 : 1); } else startView();
    if (announce) MOD.say(`${t.title}. ${boxes.length} persons.${b ? ' ' + b.p.name + ' is marked.' : ''}`);
    if (b && dlg.isOpen()) {
      const f = b.el.querySelector('button');
      setTimeout(() => { if (dlg.isOpen() && f) f.focus({ preventScroll: true }); }, 30);
    }
    return true;
  }

  function open(treeId, personId) {
    const t = byId.get(treeId) || byId.get('tree:' + treeId); if (!t) return;
    foot.open = false;
    dlg.open();   // the layer must show before the boxes are measured
    show(t.id, personId ? { id: personId, name: MOD.ITEMS[personId] && MOD.ITEMS[personId].title } : null, true);
    MOD.syncUrl();
  }
  function close() { cancelAnimationFrame(anim); dlg.close(); }
  MOD.urlState.push(p => { if (dlg.isOpen() && cur) p.set('tree', String(cur.id).replace(/^tree:/, '')); else p.delete('tree'); });   // ?tree=<id> while a tree is open

  /* ---------- ?tree=finwe in the address ---------- */
  const want = MOD.params.get('tree');
  if (want) {
    let done = false;
    MOD.hooks.land.push(() => {
      if (done) return; done = true;
      const go = () => (MOD.booting ? setTimeout(go, 120) : open(want));
      setTimeout(go, 60);
    });
  }

  return { open, close };
}
