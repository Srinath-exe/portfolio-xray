// Portfolio X-Ray, browser side: fetches the computed portfolio (/api/portfolio or /api/demo) and draws it. No libraries.
const $ = (s) => document.querySelector(s);
let X = null, cur = 'USD';
const money = (v, sign = false) => (sign && v > 0 ? '+' : v < 0 ? '−' : '') + new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 }).format(Math.abs(v));
const pct = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toFixed(Math.abs(v) < .1 ? 1 : 0) + '%';
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// --- tooltip ---
const tip = $('#tip');
const showTip = (e, html) => { tip.innerHTML = html; tip.hidden = false; const r = tip.getBoundingClientRect(); tip.style.left = Math.min(innerWidth - r.width - 8, e.clientX + 14) + 'px'; tip.style.top = Math.max(8, e.clientY - r.height - 12) + 'px'; };
const hideTip = () => { tip.hidden = true; };

// --- boot: signed in → your portfolio; #demo → demo; else the intro ---
async function boot() {
  const me = await fetch('/api/me').then((r) => r.json()).catch(() => ({}));
  const btn = $('#authBtn'); btn.hidden = false;
  if (me.signedIn) { btn.textContent = 'Sign out'; btn.onclick = async () => { await fetch('/logout', { method: 'POST' }); location.href = '/'; }; }
  else { btn.onclick = () => (location.href = '/login'); if (!me.signInAvailable) { $('#signin').removeAttribute('href'); $('#signin').classList.remove('pill--solid'); $('#signin').textContent = 'Sign-in coming soon'; btn.hidden = true; } }
  const err = new URLSearchParams(location.search).get('error');
  if (err) $('#introNote').textContent = { denied: 'Sign-in was cancelled.', expired: 'That sign-in link expired, please try again.', 'signin-off': 'Sign-in is not set up on this server yet; try the demo.' }[err] || 'Something went wrong.';
  const want = location.hash === '#demo' ? 'demo' : me.signedIn ? 'me' : null;
  if (!want) return show(null);
  const r = await fetch(want === 'me' ? '/api/portfolio' : '/api/demo');
  if (!r.ok) { if (r.status === 401) location.href = '/login'; else { $('#introNote').textContent = (await r.json().catch(() => ({}))).error || 'Could not load your portfolio.'; show(null); } return; }
  show(await r.json(), want);
}
addEventListener('hashchange', boot);

function show(x, kind) {
  $('#intro').hidden = !!x; $('#app').hidden = !x; if (!x) return;
  X = x; cur = x.currency || 'USD';
  $('#who').textContent = kind === 'demo' ? 'Demo portfolio · made-up numbers' : 'Your portfolio';
  $('#asof').textContent = 'as of ' + new Date(x.asOf).toLocaleString();
  stats(); equity(0); heat($('#heat'), x.holdings.map((h) => ({ key: h.ticker, value: h.value, ret: h.ret, h })), heatColor, heatTip); movers(); replay(); notes();
  $('#accounts').textContent = x.accounts.map((a) => `${a.name}${a.institution ? ' · ' + a.institution : ''}: ${money(a.total)}`).join('   ·   ');
  scrollTo({ top: 0 });
}

function stats() {
  const x = X, g = x.gain, cells = [
    ['Real gain', g == null ? '—' : money(g, true), g == null ? 'no deposit history' : `on ${money(x.deposits)} put in`, 'stat--hero'],
    ['Worth now', money(x.total), x.cash > 1 ? `${money(x.cash)} in cash` : 'all invested'],
    ['You put in', x.deposits == null ? '—' : money(x.deposits), 'deposits − withdrawals'],
    ['Dividends', money(x.dividends), 'received'],
    ['Fees', money(x.fees), x.sells ? `${x.sells} sells` : 'paid'],
  ];
  $('#stats').innerHTML = cells.map(([k, v, s, c]) => `<div class="stat ${c || ''}"><p>${k}</p><b class="${k === 'Real gain' && g != null ? (g >= 0 ? '' : 'down') : ''}">${v}</b><small>${s}</small></div>`).join('');
}

// --- value over time, with deposits as a shaded step area ---
function equity(rangeDays) {
  const el = $('#equity'), W = el.clientWidth || 800, H = el.clientHeight || 300, P = { l: 8, r: 64, t: 10, b: 24 };
  let pts = X.equity.map((p) => ({ t: +new Date(p.date), v: p.value }));
  const flows = X.flows.map((f) => ({ t: +new Date(f.date), v: f.net }));
  if (!pts.length && flows.length) pts = [...flows, { t: Date.now(), v: X.total }];   // no value history: show deposits and today
  if (!pts.length) { el.innerHTML = '<p class="fine">No history to draw yet.</p>'; return; }
  const t1 = pts.at(-1).t, t0 = rangeDays ? t1 - rangeDays * 864e5 : Math.min(pts[0].t, flows[0]?.t ?? Infinity);
  pts = pts.filter((p) => p.t >= t0);
  const depAt = (t) => { let v = 0; for (const f of flows) if (f.t <= t) v = f.v; else break; return v; };
  const dep = []; for (const p of pts) dep.push({ t: p.t, v: depAt(p.t) });
  const vmax = Math.max(...pts.map((p) => p.v), ...dep.map((d) => d.v)) * 1.06, vmin = 0;
  const X_ = (t) => P.l + (t - t0) / (t1 - t0 || 1) * (W - P.l - P.r), Y = (v) => P.t + (1 - (v - vmin) / (vmax - vmin || 1)) * (H - P.t - P.b);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${X_(p.t).toFixed(1)},${Y(p.v).toFixed(1)}`).join('');
  let area = `M${X_(dep[0].t)},${Y(0)}`; dep.forEach((d, i) => { if (i) area += `L${X_(d.t).toFixed(1)},${Y(dep[i - 1].v).toFixed(1)}`; area += `L${X_(d.t).toFixed(1)},${Y(d.v).toFixed(1)}`; }); area += `L${X_(dep.at(-1).t)},${Y(0)}Z`;
  const ticks = [0, .25, .5, .75, 1].map((f) => vmin + f * (vmax - vmin));
  const months = []; const d0 = new Date(t0); for (let d = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 1)); +d <= t1; d.setUTCMonth(d.getUTCMonth() + (t1 - t0 > 400 * 864e5 ? 3 : 1))) months.push(+d);
  { let last = -1e9; for (let i = months.length - 1; i >= 0; i--) { const x = X_(months[i]); if (Math.abs(last - x) < 64) months.splice(i, 1); else last = x; } }   // keep labels 64px apart
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Account value over time">
    ${ticks.map((v) => `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(v)}" y2="${Y(v)}" stroke="#262626"/><text x="${W - P.r + 8}" y="${Y(v) + 4}" fill="#8e8e8e" font-size="11" font-family="Geist Mono">${money(v).replace('.00', '')}</text>`).join('')}
    ${months.map((t) => `<text x="${X_(t)}" y="${H - 6}" fill="#8e8e8e" font-size="11" font-family="Geist Mono" text-anchor="middle">${new Date(t).toLocaleString('en', { month: 'short', year: '2-digit', timeZone: 'UTC' })}</text>`).join('')}
    <path d="${area}" fill="#9296ff" fill-opacity=".22" stroke="#9296ff" stroke-opacity=".5" stroke-width="1"/>
    <path d="${line}" fill="none" stroke="#8ddd8d" stroke-width="2" stroke-linejoin="round"/>
    <line id="xh" y1="${P.t}" y2="${H - P.b}" stroke="#fff" stroke-opacity=".35" visibility="hidden"/><circle id="xd" r="4" fill="#8ddd8d" stroke="#131313" stroke-width="2" visibility="hidden"/>
    <rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent" id="hit"/></svg>`;
  const svg = el.querySelector('svg'), xh = svg.querySelector('#xh'), xd = svg.querySelector('#xd');
  svg.querySelector('#hit').onpointermove = (e) => {
    const r = svg.getBoundingClientRect(), t = t0 + ((e.clientX - r.left) * W / r.width - P.l) / (W - P.l - P.r) * (t1 - t0);
    let i = 0; while (i < pts.length - 1 && pts[i + 1].t <= t) i++; const p = pts[i], d = depAt(p.t);
    xh.setAttribute('x1', X_(p.t)); xh.setAttribute('x2', X_(p.t)); xd.setAttribute('cx', X_(p.t)); xd.setAttribute('cy', Y(p.v)); xh.style.visibility = xd.style.visibility = 'visible';
    showTip(e, `${new Date(p.t).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}<br>Worth <b>${money(p.v)}</b><br>Put in ${money(d)}<br><span class="${p.v - d >= 0 ? 'up' : 'down'}">${money(p.v - d, true)}</span>`);
  };
  svg.querySelector('#hit').onpointerleave = () => { hideTip(); xh.style.visibility = xd.style.visibility = 'hidden'; };
}
$('#range').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; $('#range .on')?.classList.remove('on'); b.classList.add('on'); equity(+b.dataset.r); };
addEventListener('resize', () => X && (equity(+$('#range .on').dataset.r), heat($('#heat'), X.holdings.map((h) => ({ key: h.ticker, value: h.value, ret: h.ret, h })), heatColor, heatTip), drawReplay(+$('#month').value)));

// --- squarified treemap, tiles keyed so the replay can animate them ---
function squarify(items, x, y, w, h) {
  const out = [], total = items.reduce((s, i) => s + i.value, 0); if (!total) return out;
  let rest = items.map((i) => ({ ...i, a: i.value / total * w * h }));
  while (rest.length) {
    const short = Math.min(w, h); let row = [], best = Infinity;
    for (const it of rest) { const r = [...row, it], s = r.reduce((a, b) => a + b.a, 0), worst = Math.max(...r.map((q) => Math.max(short * short * q.a / (s * s), s * s / (short * short * q.a)))); if (worst > best) break; best = worst; row = r; }
    const s = row.reduce((a, b) => a + b.a, 0), thick = s / short; let off = 0;
    for (const q of row) { const len = q.a / thick; out.push(w >= h ? { ...q, x, y: y + off, w: thick, h: len } : { ...q, x: x + off, y, w: len, h: thick }); off += len; }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; }
    rest = rest.slice(row.length);
  }
  return out;
}
function heat(el, items, color, tipFn) {
  const W = el.clientWidth, H = el.clientHeight, tiles = squarify(items.filter((i) => i.value > 0), 0, 0, W, H), seen = new Set();
  for (const t of tiles) {
    let d = el.querySelector(`[data-k="${CSS.escape(t.key)}"]`); if (!d) { d = document.createElement('div'); d.className = 'tile'; d.dataset.k = t.key; el.append(d); }
    seen.add(t.key); const c = color(t);
    Object.assign(d.style, { left: t.x + 'px', top: t.y + 'px', width: t.w + 'px', height: t.h + 'px', background: c.bg, color: c.fg, opacity: 1 });
    d.className = 'tile' + (t.w < 70 || t.h < 44 ? ' small' : ''); d.innerHTML = `<b>${esc(t.key)}</b><span>${c.label}</span>`;
    d.onpointermove = (e) => showTip(e, tipFn(t)); d.onpointerleave = hideTip;
  }
  for (const d of el.querySelectorAll('.tile')) if (!seen.has(d.dataset.k)) { d.style.opacity = 0; d.style.width = d.style.height = '0px'; }
}
const mix = (a, b, f) => '#' + [0, 2, 4].map((i) => Math.round(parseInt(a.slice(1 + i, 3 + i), 16) * (1 - f) + parseInt(b.slice(1 + i, 3 + i), 16) * f).toString(16).padStart(2, '0')).join('');
const heatColor = (t) => { const f = Math.max(-1, Math.min(1, t.ret / .5)); const bg = f >= 0 ? mix('#2a2a2a', '#0b8f34', f) : mix('#2a2a2a', '#b3253f', -f); return { bg, fg: '#fff', label: pct(t.ret) }; };
const heatTip = (t) => { const h = t.h; return `<b>${esc(h.ticker)}</b>${h.name && h.name !== h.ticker ? ' · ' + esc(h.name) : ''}<br>${(+h.units.toFixed(4))} shares · ${money(h.price)}<br>Worth <b>${money(h.value)}</b> (${Math.round(h.value / X.invested * 100)}% of holdings)<br>Cost ${money(h.cost)} · <span class="${h.pnl >= 0 ? 'up' : 'down'}">${money(h.pnl, true)} (${pct(h.ret)})</span><br>${esc(h.accounts.join(', '))}`; };

function movers() {
  const m = X.movers.slice(0, 10), max = Math.max(...m.map((x) => Math.abs(x.total)), 1);
  $('#movers').innerHTML = m.length ? m.map((x) => { const w = Math.abs(x.total) / max * 50; return `<div class="mv" data-t="${esc(x.ticker)}"><b>${esc(x.ticker)}</b><div class="track"><i style="${x.total >= 0 ? `left:50%;width:${w}%;background:var(--good)` : `left:${50 - w}%;width:${w}%;background:var(--bad)`}"></i></div><em class="${x.total >= 0 ? 'up' : 'down'}">${money(x.total, true)}</em></div>`; }).join('') : '<p class="fine">No gains or losses yet.</p>';
  $('#movers').querySelectorAll('.mv').forEach((row, i) => { const x = m[i]; row.onpointermove = (e) => showTip(e, `<b>${esc(x.ticker)}</b><br>Sold: ${money(x.realised, true)}<br>Still held: ${money(x.open, true)}<br>Dividends: ${money(x.dividends, true)}<br>Fees: ${money(-x.fees)}`); row.onpointerleave = hideTip; });
}

// --- replay ---
let timer = 0;
function replay() {
  const r = X.replay, s = $('#month'); s.max = Math.max(0, r.length - 1); s.value = s.max; s.oninput = () => drawReplay(+s.value);
  $('#play').onclick = () => { if (timer) return stop(); if (+s.value >= +s.max) s.value = 0; $('#play').textContent = '❚❚'; timer = setInterval(() => { if (+s.value >= +s.max) return stop(); s.value = +s.value + 1; drawReplay(+s.value); }, 650); drawReplay(+s.value); };
  const stop = () => { clearInterval(timer); timer = 0; $('#play').textContent = '▶'; };
  $('#replayTree').closest('.card').hidden = !r.length; if (r.length) drawReplay(+s.value);
}
function drawReplay(i) {
  const r = X.replay; if (!r.length) return; const snap = r[i], prev = new Map((r[i - 1]?.holdings || []).map((h) => [h.ticker, h.units]));
  $('#monthLabel').textContent = new Date(snap.month + '-01T00:00:00Z').toLocaleString('en', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  heat($('#replayTree'), snap.holdings.map((h) => ({ key: h.ticker, value: h.value, h, d: h.units - (prev.get(h.ticker) ?? (i ? 0 : h.units)) })),
    (t) => ({ bg: t.d > 1e-6 ? '#1f5e2c' : t.d < -1e-6 ? '#6b2a4f' : '#262626', fg: '#fff', label: money(t.value) }),
    (t) => `<b>${esc(t.key)}</b> · ${snap.month}<br>${+t.h.units.toFixed(4)} shares ≈ ${money(t.value)}<br>${t.d > 1e-6 ? `<span class="up">bought ${+t.d.toFixed(4)}</span>` : t.d < -1e-6 ? `<span class="down">sold ${+(-t.d).toFixed(4)}</span>` : 'no change'}`);
}

function notes() { $('#notes').innerHTML = X.notes.map((n) => `<li>${esc(n)}</li>`).join('') || '<li>Nothing unusual.</li>'; }

boot();
