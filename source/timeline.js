/* The War of the Ring, day by day: a day slider that moves all companies along their journeys at the same time.
   Dates follow Appendix B and use the Shire calendar: every month has 30 days, and 5 days stand outside the months.
   Day 1 is 2 Yule 3018. The data (D.timeline) holds day numbers: for each journey stage [arrive, leave, approx]. */
const TRACKS = [   // journey id, name, letter on the token, colour
  ['journey:gandalf', 'Gandalf', 'G', '#6e6a5e'],
  ['journey:nazgul', 'The Black Riders', 'N', '#1d1814'],
  ['journey:boromir', 'Boromir', 'B', '#8a6a2f'],
  ['journey:frodo', 'Frodo and the Ring', 'F', '#b3261a'],
  ['journey:hunters', 'Aragorn, Legolas, Gimli', 'A', '#3e6b3a'],
  ['journey:merry-pippin', 'Merry and Pippin', 'M', '#c0702a'],
  ['journey:rohirrim', 'The Rohirrim', 'R', '#2f6f73'],
  ['journey:return', 'The road home', 'H', '#6b3f6b'],
];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const LAST_FULL_DAY = 675;   // 6 November 3019: up to this day the slider has every day; after it, only days with an event
const EVE = 0.9;             // a whole day on the slider shows the evening of that day
export function dayText(n) {
  const y = 3018 + Math.floor((n - 1) / 365), d = (n - 1) % 365 + 1;
  if (d === 1) return `2 Yule ${y}`;
  if (d <= 181) return `${(d - 2) % 30 + 1} ${MONTHS[Math.floor((d - 2) / 30)]} ${y}`;
  if (d <= 184) return `${['1 Lithe', "Mid-year's Day", '2 Lithe'][d - 182]} ${y}`;
  if (d <= 364) return `${(d - 185) % 30 + 1} ${MONTHS[6 + Math.floor((d - 185) / 30)]} ${y}`;
  return `1 Yule ${y}`;
}
export function initTimeline(M) {
  const TL = M.D.timeline, { $, esc, ITEMS } = M; if (!TL || !TL.journeys) return null;
  const tracks = TRACKS.filter(([id]) => ITEMS[id] && TL.journeys[id] && TL.journeys[id].length === ITEMS[id].stages.length)
    .map(([id, name, letter, color]) => ({ id, name, letter, color, it: ITEMS[id], days: TL.journeys[id] }));
  if (!tracks.length) return null;
  // the moments of each stage inside its day: several stages of one day follow one another; a stay ends in the morning of the day of leaving
  for (const tr of tracks) {
    const n = tr.days.length; tr.arr = []; tr.dep = [];
    for (let k = 0; k < n; k++) {
      const [a, l] = tr.days[k]; let j = 0, m = 0; for (let q = 0; q < n; q++) if (tr.days[q][0] === a) { if (q < k) j++; m++; }
      tr.arr[k] = a + 0.25 + 0.6 * (j + 1) / (m + 1); tr.dep[k] = l > a ? l + 0.25 : tr.arr[k];
      if (k && tr.arr[k] < tr.dep[k - 1]) tr.arr[k] = tr.dep[k - 1]; if (tr.dep[k] < tr.arr[k]) tr.dep[k] = tr.arr[k];
    }
    tr.first = tr.days[0][0]; tr.last = tr.days[n - 1][1];
  }
  const events = TL.events || [], battles = (TL.battles || []).filter(b => ITEMS[b[0]]);
  // the slider: every day up to LAST_FULL_DAY, then the days that have an event or a stage
  const first = Math.min(...tracks.map(t => t.first), ...events.map(e => e.d)), ticks = [];
  for (let d = first; d <= LAST_FULL_DAY; d++) ticks.push(d);
  const late = new Set(); for (const e of events) if (e.d > LAST_FULL_DAY) late.add(e.d);
  for (const tr of tracks) for (const [a, l] of tr.days) { if (a > LAST_FULL_DAY) late.add(a); if (l > LAST_FULL_DAY) late.add(l); }
  ticks.push(...[...late].sort((a, b) => a - b));
  const evDays = new Set(events.map(e => e.d)); for (const b of battles) evDays.add(b[1]);
  const evTicks = ticks.map((d, i) => (evDays.has(d) ? i : -1)).filter(i => i >= 0);

  /* ----- the bar ----- */
  const part = document.createElement('div'); part.className = 'jb'; part.dataset.m = 'tl'; part.hidden = true;
  part.innerHTML = `<div class="row"><span class="tl-title"><span class="pre">The War of the Ring, </span>day by day</span><button id="tl-prev" title="One day back (←)" aria-label="One day back">◀</button><button id="tl-play" title="Play or pause (space)">Play</button><button id="tl-next" title="One day on (→)" aria-label="One day on">▶</button><button id="tl-speed" title="Change the speed" aria-label="Speed 1×">1×</button><button id="tl-close" title="Close the timeline (Esc)">Close</button></div>
<div class="tl-date"><b id="tl-day"></b><button id="tl-pe" title="Go to the event before this day (Shift ←)">◀ event</button><button id="tl-ne" title="Go to the next event (Shift →)">event ▶</button></div>
<input id="tl-range" type="range" min="0" max="${ticks.length - 1}" step="1" value="0" aria-label="Day of the War of the Ring">
<div id="tl-events" aria-live="off"></div><div id="tl-who" role="list" aria-label="Where each company is"></div>`;
  M.bar.append(part);
  const layer = document.createElement('div'); layer.id = 'tl-layer'; $('#stages').after(layer);
  const range = $('#tl-range', part), dayEl = $('#tl-day', part), evEl = $('#tl-events', part), whoEl = $('#tl-who', part), playBtn = $('#tl-play', part), speedBtn = $('#tl-speed', part);
  const SPEEDS = [1, 3, 8]; let speed = 0;
  const st = { on: false, idx: 0, playing: false, focus: null, shown: -1, acc: 0 };
  const mode = { name: 'tl', label: 'Timeline of the War of the Ring', stop: close, onCard: () => { if (st.playing) setPlaying(false); } };   // a card opens: stop, so the map stays at the place of the card
  // the list of companies below the slider: one button for each company, made one time (a rebuild on each update loses the keyboard focus)
  const whoNone = document.createElement('p'); whoNone.className = 'muted'; whoNone.textContent = 'No company is on the road on this day.'; whoEl.append(whoNone);
  for (const tr of tracks) {
    const li = document.createElement('div'); li.setAttribute('role', 'listitem'); li.hidden = true;
    li.innerHTML = `<button data-t="${tr.id}" style="--c:${tr.color}" aria-pressed="false"><i>${tr.letter}</i><b>${esc(tr.name)}</b><span></span></button>`;
    whoEl.append(li); tr.li = li; tr.btn = li.firstChild; tr.where = tr.btn.lastChild; tr.whereText = '';
  }

  function build() {   // lines and tokens; needs the Middle-earth sheet
    for (const tr of tracks) {
      const { pts, cum, sp } = M.journeyPath(tr.it); tr.pts = pts; tr.cum = cum; tr.sp = sp; const c = parseInt(tr.color.slice(1), 16);
      tr.ghost = M.makeLine(pts, c, 1.6, { dash: [1, 1], opacity: 0.38, order: 3, lift: 0.085 });
      tr.done = M.makeLine(pts, c, 3.4, { opacity: 0.95, order: 4, lift: 0.1 }); tr.done.geometry.instanceCount = 0;
      tr.el = document.createElement('button'); tr.el.className = 'tl-tok'; tr.el.style.setProperty('--c', tr.color); tr.el.dataset.t = tr.id;
      tr.el.innerHTML = `<b>${tr.letter}</b><span>${esc(tr.name)}</span>`; tr.el.setAttribute('aria-label', tr.name); layer.append(tr.el);
    }
    for (const b of battles) { const el = document.createElement('button'); el.className = 'tl-bat'; el.dataset.go = b[0]; el.innerHTML = '<b>⚔</b>'; el.title = ITEMS[b[0]].title; el.setAttribute('aria-label', 'Battle: ' + ITEMS[b[0]].title); el.hidden = true; layer.append(el); b.el = el; }
  }
  function drop() {
    for (const tr of tracks) { M.dropLine(tr.ghost); M.dropLine(tr.done); tr.ghost = tr.done = null; tr.pts = null; }
    layer.innerHTML = ''; for (const b of battles) b.el = null;
  }
  const dayAt = idx => { const i = Math.floor(idx), f = idx - i; return i >= ticks.length - 1 ? ticks[ticks.length - 1] : ticks[i] + (ticks[i + 1] - ticks[i]) * f; };
  function place(tr, t) {   // where a company is at the moment t: { i: index on its path, at: stage or -1, to: next stage }
    const n = tr.arr.length; if (t < tr.arr[0] - 0.6) return null; if (t > tr.dep[n - 1] + 1.6) return null;
    if (t <= tr.arr[0]) return { i: tr.sp[0], at: 0 };
    for (let k = 0; k < n; k++) {
      if (t <= tr.dep[k]) return { i: tr.sp[k], at: k };
      if (k === n - 1) return { i: tr.sp[k], at: k };
      if (t < tr.arr[k + 1]) {
        const f = (t - tr.dep[k]) / (tr.arr[k + 1] - tr.dep[k]), want = tr.cum[tr.sp[k]] + (tr.cum[tr.sp[k + 1]] - tr.cum[tr.sp[k]]) * f;
        let lo = tr.sp[k], hi = tr.sp[k + 1]; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (tr.cum[mid] <= want) lo = mid; else hi = mid; }
        const seg = tr.cum[hi] - tr.cum[lo]; return { i: lo + (seg > 0 ? (want - tr.cum[lo]) / seg : 0), at: -1, to: k + 1 };
      }
    }
    return null;
  }
  const xyAt = (tr, i) => { const a = Math.floor(i), b = Math.min(tr.pts.length - 1, a + 1), f = i - a, p = tr.pts[a], q = tr.pts[b]; return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]; };
  function update(announce) {
    const t = dayAt(st.idx) + EVE, day = Math.floor(dayAt(st.idx) + 1e-6);
    for (const tr of tracks) {
      const p = tr.pts ? place(tr, t) : null; tr.pos = p; tr.xy = p ? xyAt(tr, p.i) : null;
      if (tr.done) { tr.done.geometry.instanceCount = p ? Math.floor(p.i) : t > tr.last ? tr.pts.length - 1 : 0; tr.ghost.visible = tr.done.visible = !st.hide || !st.hide.has(tr.id); }
      if (tr.el) tr.el.hidden = !p || (st.hide && st.hide.has(tr.id));
    }
    for (const b of battles) if (b.el) b.el.hidden = !(day >= b[1] && day <= b[2]);
    if (day !== st.shown) {
      st.shown = day; dayEl.textContent = dayText(day); range.value = Math.round(st.idx); range.setAttribute('aria-valuetext', dayText(day));
      const ev = events.filter(e => e.d === day), chips = ids => ids.filter(i => ITEMS[i]).map(i => `<a class="chip" data-go="${esc(i)}">${esc(ITEMS[i].title)}</a>`).join('');
      evEl.innerHTML = ev.length ? ev.map(e => `<p>${e.a ? '<em>About this day.</em> ' : ''}${esc(e.t)} ${chips([...new Set([...e.at, ...e.cards])])}</p>`).join('') : '<p class="muted">The Tale of Years has no entry for this day.</p>';
      M.kbify(evEl); if (announce) M.say(`${dayText(day)}. ${ev.length ? ev.map(e => e.t).join(' ') : 'No entry for this day.'}`);
    }
    let any = false;
    for (const tr of tracks) {
      const p = tr.pos, s = tr.it.stages, on = st.focus === tr.id; tr.li.hidden = !p; if (!p) continue; any = true;
      const where = p.at >= 0 ? `at ${s[p.at].title}` : `on the way to ${s[p.to].title}`; if (where !== tr.whereText) tr.where.textContent = tr.whereText = where;
      if (tr.btn.classList.contains('act') !== on) { tr.btn.classList.toggle('act', on); tr.btn.setAttribute('aria-pressed', on); }
    }
    whoNone.hidden = any;
    M.dirty();
  }
  function setIdx(i, announce) { st.idx = M.clamp(i, 0, ticks.length - 1); update(announce); }
  function setPlaying(p) { const was = st.playing; st.playing = p && st.idx < ticks.length - 1; playBtn.textContent = st.playing ? 'Pause' : 'Play'; if (!st.playing) setIdx(Math.round(st.idx)); if (was && !st.playing) M.syncUrl(); M.dirty(); }
  function focus(id, fly) {
    st.focus = st.focus === id && !fly ? null : id; const tr = tracks.find(x => x.id === st.focus);
    if (tr && tr.xy) M.flyTo(tr.xy[0], tr.xy[1], Math.min(M.camera.position.distanceTo(M.controls.target), 520 * M.VF), 1000);
    update(false);
  }
  const stepTo = i => { setPlaying(false); setIdx(i, true); M.syncUrl(); };   // a step by the reader: the day goes into the address
  function jumpEvent(dir) { const cur = Math.round(st.idx); const nx = dir > 0 ? evTicks.find(i => i > cur) : [...evTicks].reverse().find(i => i < cur); if (nx !== undefined) stepTo(nx); }
  async function open(day, keepCard) {
    if (!M.LAND || M.LAND.id !== 'me') await M.setLand('me');
    if (!M.LAND || M.LAND.id !== 'me') return;   // the reader chose another sheet while Middle-earth loaded
    if (st.on) { if (day) { setIdx(ticks.findIndex(d => d >= day), true); M.syncUrl(); } return; }
    st.on = true; st.shown = -1; st.focus = null; build(); if (!keepCard) M.closeCard(); M.openMode(mode); document.body.classList.remove('menu');
    const i = day ? ticks.findIndex(d => d >= day) : ticks.indexOf(tracks.find(t => t.id === 'journey:frodo')?.first ?? first);
    setIdx(i < 0 ? 0 : i, true);
    if (!M.cardOpen && M.camera.position.distanceTo(M.controls.target) < 900 * M.VF) M.flyTo(1060, 1130, 2150 * M.VF, 1200);
    const b = $('#tl-open'); if (b) { b.classList.add('act'); b.setAttribute('aria-pressed', 'true'); }
    M.syncUrl();
  }
  function close() {
    if (!st.on) return; st.on = false; st.playing = false; playBtn.textContent = 'Play'; drop(); M.closeMode(mode);
    const b = $('#tl-open'); if (b) { b.classList.remove('act'); b.setAttribute('aria-pressed', 'false'); }
    M.syncUrl();
  }
  M.urlState.push(p => { if (st.on) p.set('tl', String(Math.floor(dayAt(Math.round(st.idx)) + 1e-6))); else p.delete('tl'); });   // ?tl=<day> while the timeline is open
  part.addEventListener('click', e => {
    const b = e.target.closest('button,[data-go]'); if (!b) return;
    if (b.id === 'tl-play') setPlaying(!st.playing); else if (b.id === 'tl-prev') stepTo(Math.round(st.idx) - 1); else if (b.id === 'tl-next') stepTo(Math.round(st.idx) + 1);
    else if (b.id === 'tl-pe') jumpEvent(-1); else if (b.id === 'tl-ne') jumpEvent(1); else if (b.id === 'tl-close') close();
    else if (b.id === 'tl-speed') { speed = (speed + 1) % SPEEDS.length; speedBtn.textContent = SPEEDS[speed] + '×'; speedBtn.setAttribute('aria-label', `Speed ${SPEEDS[speed]}×`); }
    else if (b.dataset.t) focus(b.dataset.t, false); else if (b.dataset.go) { setPlaying(false); M.select(b.dataset.go); }
  });
  range.addEventListener('input', () => { setPlaying(false); setIdx(+range.value, false); });
  range.addEventListener('change', () => { M.say(dayText(st.shown)); M.syncUrl(); });
  layer.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.t) focus(b.dataset.t, true); else if (b.dataset.go) { setPlaying(false); M.select(b.dataset.go); } });
  M.hooks.frame.push(dt => {
    if (!st.on || !st.playing) return false;
    if (mode.suspended || M.covered) { setPlaying(false); return false; }   // hidden below a card or a dialog: do not go on unseen
    if (M.RM) { st.acc += dt; if (st.acc < 1.1 / SPEEDS[speed]) return false; st.acc = 0; setIdx(Math.round(st.idx) + 1, false); }   // reduced motion: whole days, no glide
    else setIdx(st.idx + dt * 0.9 * SPEEDS[speed], false);
    if (st.idx >= ticks.length - 1) setPlaying(false);
    const tr = tracks.find(x => x.id === st.focus);   // the camera goes with the selected company
    if (tr && tr.xy && !M.tween && !M.RM) { const to = new M.THREE.Vector3(M.wx(tr.xy[0]), M.hAt(tr.xy[0], tr.xy[1]) * M.EX, M.wz(tr.xy[1])).sub(M.controls.target).multiplyScalar(Math.min(1, dt * 2)); M.controls.target.add(to); M.camera.position.add(to); }
    return true;
  });
  M.hooks.draw.push(() => {
    if (!st.on) return; const put = (el, x, y) => { const s = M.project(x, y, 0.12); el.style.transform = s ? `translate(${s[0].toFixed(1)}px,${s[1].toFixed(1)}px)` : 'translate(-99px,-99px)'; };
    const used = [];   // companies at the same place: move the later tokens to the side
    for (const tr of tracks) if (tr.el && !tr.el.hidden && tr.xy) { let k = 0; for (const u of used) if (Math.hypot(u[0] - tr.xy[0], u[1] - tr.xy[1]) < 4) k++; used.push(tr.xy); put(tr.el, tr.xy[0], tr.xy[1]); tr.el.style.setProperty('--k', k); tr.el.classList.toggle('act', st.focus === tr.id); }
    for (const b of battles) if (b.el && !b.el.hidden) put(b.el, ITEMS[b[0]].x, ITEMS[b[0]].y);
  });
  M.hooks.clear.push(() => { if (st.on) close(); });
  M.hooks.key.push(e => {
    if (!st.on || M.MODE !== mode || mode.suspended) return false;
    if (e.key === ' ') { setPlaying(!st.playing); return true; }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const d = e.key === 'ArrowRight' ? 1 : -1; if (e.shiftKey) jumpEvent(d); else stepTo(Math.round(st.idx) + d); return true; }
    return false;
  });
  M.hooks.land.push(L => {   // the entry in the menu, at the top of the journeys of the Middle-earth sheet
    if (L.id !== 'me') return; const j = $('#journeys'); if (!j || $('#tl-open')) return;
    const b = document.createElement('button'); b.id = 'tl-open'; b.setAttribute('aria-pressed', 'false'); b.innerHTML = '<b>The War of the Ring, day by day</b><span>All companies on one clock, 3018 to 3021</span>'; j.prepend(b);
    b.addEventListener('click', e => { e.stopPropagation(); document.body.classList.remove('menu'); st.on ? close() : open(); });
  });
  const urlDay = M.params.get('tl');   // ?tl=1 opens the timeline; ?tl=<day number> opens it on that day
  if (urlDay) { const iv = setInterval(() => { if (window.__ready) { clearInterval(iv); open(+urlDay > 1 ? +urlDay : 0, !!M.params.get('card')); } }, 200); }   // with ?card= too: the card stays open
  return { open, close, setDay: d => setIdx(ticks.findIndex(x => x >= d), false), setPlaying, focus, state: st, tracks, ticks, dayText };
}
