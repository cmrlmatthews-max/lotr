/* Read-along: go through a book chapter by chapter, or through a film scene by scene. The map flies to each stop in story order.
   Book chapters are lore items with `stops` ([{at, note}]). Films are D.films: scenes with `places`, `chapters`, and a time `t` in seconds
   (`k` = 's': the scene starts there, 'i': a moment inside the scene). */
const BOOKS = ['The Hobbit', 'The Fellowship of the Ring', 'The Two Towers', 'The Return of the King', 'The Silmarillion'];
const hms = s => `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export function sceneTime(f, sc) {   // the words for where a scene is in its film
  const part = t => (f.part2_at && t >= f.part2_at ? ` (part 2 of the disc set: ${hms(t - f.part2_at)})` : '');
  if (sc.t != null) return (sc.k === 'i' ? 'at about ' : f.basis === 'lengths' ? 'starts at about ' : 'starts at ') + hms(sc.t) + part(sc.t);
  let a = null, b = null; for (const x of f.scenes) { if (x.t == null) continue; if (x.n < sc.n) a = x; else if (x.n > sc.n && !b) b = x; }
  // no time of its own: the two known times around the scene, and the same span on the second disc when the scene is there
  const p2 = f.part2_at && sc.n >= f.part2_from, d2 = t => hms(Math.max(0, t - f.part2_at));
  if (a && b) return `between ${hms(a.t)} and ${hms(b.t)}` + (p2 ? ` (part 2 of the disc set: between ${d2(a.t)} and ${d2(b.t)})` : '');
  if (a) return `after ${hms(a.t)}` + (p2 ? ` (part 2 of the disc set: after ${d2(a.t)})` : '');
  if (b) return `before ${hms(b.t)}`; return 'no time found';
}
export function initTour(M) {
  const { $, esc, ITEMS, D } = M, films = (D.films || []).filter(f => f && f.scenes && f.scenes.length);
  const seqs = [];
  for (const g of BOOKS) {
    const ch = Object.values(ITEMS).filter(i => i.type === 'lore' && i.group === g && i.stops && i.stops.length).sort((a, b) => a.ord - b.ord);
    if (ch.length) seqs.push({ kind: 'book', key: 'book:' + g, title: g, word: 'Chapter', units: ch.map(c => ({ title: c.title, id: c.id, kind: c.kind, stops: c.stops })) });
  }
  for (const f of films) seqs.push({ kind: 'film', key: 'film:' + f.key, title: f.title, film: f, word: 'Scene',
    units: f.scenes.map(sc => ({ title: sc.title, scene: sc, stops: (sc.places || []).filter(i => ITEMS[i]).map(i => ({ at: i, note: sc.note })) })) });
  if (!seqs.length) return null;
  const byChapter = {};   // chapter id -> the film scenes that tell it
  for (const f of films) for (const sc of f.scenes) for (const c of sc.chapters || []) (byChapter[c] = byChapter[c] || []).push([f, sc]);
  const filmLines = id => (byChapter[id] || []).map(([f, sc]) => `<li><b>${esc(f.title)}</b>, scene ${sc.n} <i>${esc(sc.title)}</i>: ${esc(sceneTime(f, sc))}${sc.ee === 'new' ? ' <span class="tag f">new in the extended edition</span>' : sc.ee === 'longer' ? ' <span class="tag f">longer in the extended edition</span>' : ''}</li>`).join('');
  const saved = M.tryRun(() => JSON.parse(localStorage.getItem('me-explorer.tour') || '{}')) || {};
  const save = () => M.tryRun(() => localStorage.setItem('me-explorer.tour', JSON.stringify(saved)));

  /* ----- the bar ----- */
  const part = document.createElement('div'); part.className = 'jb'; part.dataset.m = 'tour'; part.hidden = true;
  part.innerHTML = `<div class="row"><span class="tour-title" id="tour-title"></span><button id="tour-pc" title="One chapter or scene back (Shift ←)" aria-label="One chapter or scene back">◀◀</button><button id="tour-ps" title="One stop back (←)" aria-label="One stop back">◀</button><button id="tour-ns" title="Next stop (→)" aria-label="Next stop">▶</button><button id="tour-nc" title="Next chapter or scene (Shift →)" aria-label="Next chapter or scene">▶▶</button><button id="tour-close" title="Close the read-along (Esc)">Close</button></div>
<div id="tour-unit"></div><div id="tour-stop"></div><div id="tour-more"></div>`;
  M.bar.append(part);
  const layer = document.createElement('div'); layer.id = 'tour-layer'; $('#stages').after(layer);
  const st = { on: false, seq: null, u: 0, s: 0, line: null, els: [], pts: [], busy: false };
  const mode = { name: 'tour', label: 'Read-along', stop: close };
  const flyDist = it => (it.type === 'realm' ? M.clamp((it.radius || 200) * 4.2, 320, 2200) : it.type === 'battle' ? 200 : it.area ? M.clamp(Math.sqrt(it.area) * 5, 90, 1500) : /Rivers|Roads/.test(it.layer || '') ? 420 : it.tier === 1 ? 170 : 120) * (M.PHONE ? 1.5 : 1);

  function clearMarks() { M.dropLine(st.line); st.line = null; layer.innerHTML = ''; st.els = []; st.pts = []; M.setHighlight(null); }
  function marks() {   // numbered markers and a dashed line for the stops of this chapter or scene that are on the current sheet
    clearMarks(); const un = st.seq.units[st.u], pts = [];
    un.stops.forEach((sp, i) => {
      const it = ITEMS[sp.at]; if (!it || it.x == null || !M.LAND || it.land !== M.LAND.id) { st.els.push(null); st.pts.push(null); return; }
      const el = document.createElement('button'); el.className = 'stg tour-stg'; el.dataset.s = i; el.innerHTML = `<b>${i + 1}</b>`; el.title = it.title; el.setAttribute('aria-label', `Stop ${i + 1}: ${it.title}`);
      layer.append(el); st.els.push(el); st.pts.push([it.x, it.y]); pts.push([it.x, it.y]);
    });
    if (pts.length > 1) st.line = M.makeLine(M.densify(pts, 3), 0x8e2f1f, 2, { dash: [1, 1], opacity: 0.55, order: 3, lift: 0.09 });
    M.dirty();
  }
  function text() {
    const q = st.seq, un = q.units[st.u], sp = un.stops[st.s], it = sp ? ITEMS[sp.at] : null, sc = un.scene;
    $('#tour-title').innerHTML = `<span class="pre">${q.kind === 'film' ? 'Film, extended edition · ' : 'Read along · '}</span>${esc(q.title)}`;
    $('#tour-unit').innerHTML = `<b>${sc ? `Scene ${sc.n} of ${q.units.length}` : esc(un.kind || 'Chapter')} · ${esc(un.title)}</b>${sc ? '' : ` <span class="tour-n">${st.u + 1} of ${q.units.length}</span>`}` + (sc ? ` <span class="tour-time">${esc(sceneTime(q.film, sc))}</span>` : '') + (un.id ? ` <a class="chip" data-go="${esc(un.id)}">Open the chapter card</a>` : '');
    $('#tour-stop').innerHTML = it ? `<b>Stop ${st.s + 1} of ${un.stops.length} · <a class="chip" data-go="${esc(it.id)}">${esc(it.title)}</a></b><p>${esc(sp.note)}</p>` : `<p>${esc(sc ? sc.note : '')}</p><p class="muted">This scene has no place on the map.</p>`;
    let more = '';
    if (sc) { const ch = (sc.chapters || []).filter(i => ITEMS[i]); more = ch.length ? `<span class="lbl">In the book:</span> ${ch.map(i => `<a class="chip" data-go="${esc(i)}">${esc(ITEMS[i].title)}</a>`).join(' ')}` : sc.invented ? '<span class="lbl">The film makers invented this scene. It is not in the book.</span>' : ''; }
    else { const fl = filmLines(un.id); more = fl ? `<span class="lbl">In the films (extended editions):</span><ul>${fl}</ul>` : ''; }
    $('#tour-more').innerHTML = more; M.kbify(part);
    st.els.forEach((e, i) => { if (e) { e.classList.toggle('cur', i === st.s); e.classList.toggle('past', i < st.s); } });
    saved[q.key] = { u: st.u, s: st.s }; save();
    M.say(`${sc ? 'Scene ' + sc.n : un.kind || 'Chapter'}: ${un.title}.${it ? ` Stop ${st.s + 1} of ${un.stops.length}: ${it.title}. ${sp.note}` : ''}`);
  }
  async function go(u, s) {
    if (st.busy) return; const q = st.seq; u = M.clamp(u, 0, q.units.length - 1); const un = q.units[u]; s = M.clamp(s, 0, Math.max(0, un.stops.length - 1));
    const newUnit = u !== st.u || !st.els.length; st.u = u; st.s = s; const sp = un.stops[s], it = sp ? ITEMS[sp.at] : null;
    if (it && it.land && (!M.LAND || M.LAND.id !== it.land)) {
      st.busy = true; st.switching = true; try { await M.setLand(it.land); } finally { st.busy = false; st.switching = false; }
      if (!st.on || st.seq !== q) return;                    // the reader closed the read-along, or opened another one, while the sheet loaded
      if (!M.LAND || M.LAND.id !== it.land) { marks(); text(); return; }   // the reader chose another sheet meanwhile: stay on this stop, do not fly
      M.openMode(mode); marks();
    }
    else if (newUnit) marks();
    text();
    if (it && it.x != null) { M.setHighlight(it.type === 'place' ? it : null); M.flyTo(it.x, it.y, flyDist(it), 1300); }
    M.dirty();
  }
  const step = d => { const un = st.seq.units[st.u]; if (d > 0) { if (st.s < un.stops.length - 1) go(st.u, st.s + 1); else if (st.u < st.seq.units.length - 1) go(st.u + 1, 0); } else if (st.s > 0) go(st.u, st.s - 1); else if (st.u > 0) go(st.u - 1, Math.max(0, st.seq.units[st.u - 1].stops.length - 1)); };
  function open(key, u, s) {
    const q = seqs.find(x => x.key === key); if (!q) return;
    if (st.on && st.seq !== q) clearMarks();
    st.seq = q; st.on = true; st.u = -1; st.els = []; M.closeCard(); M.openMode(mode); document.body.classList.remove('menu');
    const r = saved[key] || {}; go(u ?? r.u ?? 0, s ?? r.s ?? 0); list();
  }
  function close() { const was = st.on; st.on = false; M.closeMode(mode); if (!was) return; clearMarks(); list(); }   // closeMode always: the bar can never stay open without a read-along
  part.addEventListener('click', e => {
    const b = e.target.closest('button,[data-go]'); if (!b) return;
    if (b.id === 'tour-ns') step(1); else if (b.id === 'tour-ps') step(-1); else if (b.id === 'tour-nc') go(st.u + 1, 0); else if (b.id === 'tour-pc') go(st.s > 0 ? st.u : st.u - 1, 0); else if (b.id === 'tour-close') close();
    else if (b.dataset.go) M.select(b.dataset.go);
  });
  layer.addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (b) go(st.u, +b.dataset.s); });
  M.hooks.draw.push(() => { if (!st.on) return; st.els.forEach((el, i) => { if (!el) return; const p = st.pts[i], q = M.project(p[0], p[1], 0.1); el.style.transform = q ? `translate(${q[0].toFixed(1)}px,${q[1].toFixed(1)}px)` : 'translate(-99px,-99px)'; }); });
  M.hooks.clear.push(() => { if (st.on) { M.dropLine(st.line); st.line = null; layer.innerHTML = ''; st.els = []; st.pts = []; } });   // the read-along stays open when the sheet changes
  M.hooks.land.push(() => { if (st.on && !st.busy) marks(); });
  M.hooks.key.push(e => {
    if (!st.on || M.MODE !== mode || mode.suspended) return false;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const d = e.key === 'ArrowRight' ? 1 : -1; if (e.shiftKey) go(d > 0 ? st.u + 1 : st.s > 0 ? st.u : st.u - 1, 0); else step(d); return true; }
    return false;
  });
  /* ----- the menu and the cards ----- */
  function list() {
    const el = $('#tourlist'); if (!el) return;
    el.innerHTML = seqs.map(q => { const r = saved[q.key], on = st.on && st.seq === q; return `<button data-tour="${esc(q.key)}" class="${on ? 'act' : ''}" aria-pressed="${on}"><b>${q.kind === 'film' ? 'Film: ' : ''}${esc(q.title)}</b><span>${q.units.length} ${q.kind === 'film' ? 'scenes, extended edition' : 'chapters'}${r && (r.u || r.s) ? ` · you are at ${q.kind === 'film' ? 'scene ' + q.units[r.u]?.scene.n : esc(q.units[r.u]?.title || '')}` : ''}</span></button>`; }).join('');
  }
  list();
  const tl = $('#tourlist'); if (tl) tl.addEventListener('click', e => { const b = e.target.closest('[data-tour]'); if (!b) return; e.stopPropagation(); if (st.on && st.seq.key === b.dataset.tour) close(); else open(b.dataset.tour); });
  M.hooks.card.push((it, extra) => {   // on a chapter card: the read-along button and the film scenes with their times
    if (it.type !== 'lore') return; const q = seqs.find(x => x.kind === 'book' && x.units.some(u => u.id === it.id)), fl = filmLines(it.id);
    if (q) extra.push(`<p class="tourgo"><a class="chip" data-kb tabindex="0" role="button" data-tourgo="${esc(q.key)}" data-u="${q.units.findIndex(u => u.id === it.id)}">Read along: go through the places of this chapter on the map</a></p>`);
    if (fl) extra.push(`<h4>In the films (extended editions)</h4><ul class="filmtimes">${fl}</ul>`);
  });
  M.card.addEventListener('click', e => { const a = e.target.closest('[data-tourgo]'); if (a) { e.stopPropagation(); open(a.dataset.tourgo, +a.dataset.u, 0); } });
  return { open, close, go, step, state: st, seqs, sceneTime };
}
