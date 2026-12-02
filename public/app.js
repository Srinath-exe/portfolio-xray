// Portfolio X-Ray, browser side. One computed portfolio (/api/portfolio or /api/demo), seven tabs, hand-drawn SVG. No libraries.
// URL: #demo/<tab> or #me/<tab>.
const $ = (s, el = document) => el.querySelector(s);
const TABS = ['overview', 'performance', 'holdings', 'trades', 'activity', 'income', 'replay'];
let X = null, cur = 'USD', mode = null, me = {};

// ---------- formatting ----------
const money = (v, sign = false, dec) => (sign && v > 0 ? '+' : v < 0 ? '−' : '') + new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: dec ?? (Math.abs(v) >= 1000 ? 0 : 2), minimumFractionDigits: dec ?? 0 }).format(Math.abs(v));
const kmoney = (v) => Math.abs(v) >= 1e6 ? (v < 0 ? '−' : '') + '$' + (Math.abs(v) / 1e6).toFixed(1) + 'M' : Math.abs(v) >= 1e4 ? (v < 0 ? '−' : '') + '$' + Math.round(Math.abs(v) / 1e3) + 'k' : money(v, false, 0);
const pct = (v, d) => v == null || !Number.isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toFixed(d ?? (Math.abs(v) < .1 ? 1 : 0)) + '%';
const share = (v, d) => v == null || !Number.isFinite(v) ? '—' : (v * 100).toFixed(d ?? (v < .1 ? 1 : 0)) + '%';
const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const mlabel = (m, short) => new Date(m + '-01T00:00:00Z').toLocaleString('en', { month: 'short', year: short ? '2-digit' : 'numeric', timeZone: 'UTC' });
const dlabel = (d) => new Date(d + (d.length === 10 ? 'T00:00:00Z' : '')).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// ---------- tooltip ----------
const tip = $('#tip');
const showTip = (e, html) => { tip.innerHTML = html; tip.hidden = false; const r = tip.getBoundingClientRect(); tip.style.left = Math.min(innerWidth - r.width - 8, e.clientX + 14) + 'px'; tip.style.top = Math.max(8, e.clientY - r.height - 12) + 'px'; };
const hideTip = () => { tip.hidden = true; };
const hover = (el, fn) => { el.onpointermove = (e) => showTip(e, fn(e)); el.onpointerleave = hideTip; };

// ---------- loading screen ----------
const STEPS = { me: ['Signed in with SnapTrade', 'Reading your accounts', 'Reading positions and balances', 'Reading every transaction', 'Building your X-Ray'], demo: ['Loading the demo portfolio', 'Building the X-Ray'] };
let stepTimer = 0;
function loading(kind) {
  const list = STEPS[kind] || STEPS.me; $('#loaderTitle').textContent = kind === 'demo' ? 'Opening the demo' : 'Building your X-Ray';
  $('#loaderSteps').innerHTML = list.map((t) => `<li>${esc(t)}</li>`).join(''); document.documentElement.classList.add('booting');
  let i = 0; const tick = () => { const li = [...$('#loaderSteps').children]; li.forEach((el, j) => { el.className = j < i ? 'done' : j === i ? 'on' : ''; }); if (i < li.length - 1) i++; };
  tick(); clearInterval(stepTimer); stepTimer = setInterval(tick, kind === 'demo' ? 350 : 700);
}
function loaded() { clearInterval(stepTimer); document.documentElement.classList.remove('booting'); }

// ---------- boot & routing ----------
async function boot() {
  me = await fetch('/api/me').then((r) => r.json()).catch(() => ({}));
  if (!me.signInAvailable) document.querySelectorAll('.signin').forEach((a) => { a.removeAttribute('href'); a.classList.remove('pill--solid'); a.textContent = 'Sign-in coming soon'; });
  const err = new URLSearchParams(location.search).get('error');
  if (err) $('#introNote').textContent = { denied: 'Sign-in was cancelled.', expired: 'That sign-in link expired, please try again.', 'signin-off': 'Sign-in is not set up on this server yet; try the demo.' }[err] || 'Something went wrong.';
  route();
}
async function route() {
  let [m, tab] = location.hash.slice(1).split('/');
  if (m !== 'demo' && m !== 'me') m = me.signedIn ? 'me' : null;
  if (!m) { loaded(); $('#intro').hidden = false; $('#app').hidden = true; return; }
  if (!TABS.includes(tab)) tab = 'overview';
  if (mode !== m || !X) {
    loading(m);
    const r = await fetch(m === 'me' ? '/api/portfolio' : '/api/demo').catch(() => null);
    if (!r || !r.ok) { loaded(); if (r?.status === 401) { location.href = '/login'; return; } $('#introNote').textContent = (r && (await r.json().catch(() => ({}))).error) || 'Could not load your portfolio.'; $('#intro').hidden = false; $('#app').hidden = true; return; }
    X = await r.json(); cur = X.currency || 'USD'; mode = m; chrome();
  }
  $('#intro').hidden = true; $('#app').hidden = false;
  document.querySelectorAll('#tabs button').forEach((b) => { b.setAttribute('aria-selected', b.dataset.tab === tab); b.tabIndex = b.dataset.tab === tab ? 0 : -1; });
  render(tab); loaded();
}
addEventListener('hashchange', route);
$('#tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) location.hash = `${mode}/${b.dataset.tab}`; };
$('#tabs').onkeydown = (e) => { if (!/Arrow(Left|Right)/.test(e.key)) return; const i = TABS.indexOf(location.hash.split('/')[1] || 'overview'); location.hash = `${mode}/${TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]}`; setTimeout(() => $('#tabs [aria-selected="true"]')?.focus()); };
let current = 'overview'; addEventListener('resize', () => { clearTimeout(window.__rz); window.__rz = setTimeout(() => X && !$('#app').hidden && render(current, true), 150); });

function chrome() {
  const who = $('#who'); who.textContent = mode === 'demo' ? 'Demo · made-up numbers' : 'Your portfolio'; who.classList.toggle('me', mode === 'me');
  const btn = $('#authBtn'); btn.hidden = false;
  if (me.signedIn) { btn.textContent = 'Sign out'; btn.onclick = async () => { await fetch('/logout', { method: 'POST' }); location.href = '/'; }; }
  else if (me.signInAvailable) { btn.textContent = 'Sign in with SnapTrade'; btn.classList.add('pill--solid'); btn.onclick = () => (location.href = '/login'); }
  else btn.hidden = true;
  const p = X.perf, t = X.tradeStats;
  const cells = [
    ['Worth now', money(X.total), X.accounts.length + ' account' + (X.accounts.length > 1 ? 's' : '')],
    ['Real gain', X.gain == null ? '—' : money(X.gain, true), X.deposits ? pct(X.gain / X.deposits) + ' on deposits' : 'no deposit history', cls(X.gain)],
    ['You put in', X.deposits == null ? '—' : money(X.deposits), 'deposits − withdrawals'],
    ['Time-weighted', p ? pct(p.twr) : '—', p?.cagr != null ? pct(p.cagr) + ' a year' : 'needs value history', cls(p?.twr)],
    ['Max drawdown', p ? pct(p.maxDD) : '—', 'worst fall from a peak', p ? 'down' : ''],
    ['Invested', money(X.invested), share(X.invested / X.total) + ' of total'],
    ['Cash', money(X.cash), share(X.cash / X.total) + ' of total'],
    ['Holdings', X.holdings.length, X.holdings[0] ? 'top: ' + X.holdings[0].ticker + ' ' + share(X.holdings[0].weight) : ''],
    ['Win rate', t.count ? share(t.wins / t.count) : '—', t.count + ' closed trades'],
    ['Dividends', money(X.dividends), money(X.income.last12) + ' last 12m'],
    ['Fees', money(X.fees), X.gain > 0 ? share(X.fees / (X.gain + X.fees), 1) + ' of gains' : ''],
  ];
  $('#strip').innerHTML = cells.map(([k, v, s, c]) => `<div><p>${k}</p><b class="${c || ''}">${v}</b><small>${esc(s)}</small></div>`).join('');
  $('#accounts').textContent = X.accounts.map((a) => `${a.name}${a.institution ? ' · ' + a.institution : ''} ${money(a.total)}`).join('  ·  ');
  $('#asof').textContent = 'as of ' + new Date(X.asOf).toLocaleString();
}

const card = (span, title, body, extra = '') => `<section class="card ${span}"><div class="card__head"><h2>${title}</h2>${extra}</div>${body}</section>`;
function headline(tab) {
  const t = X.tradeStats, p = X.perf, n = X.holdings.length, E = (v) => `<em>${esc(v)}</em>`;
  return {
    overview: [`${esc(money(X.total))}${X.gain != null ? `, and ${E(money(Math.max(0, X.gain)))} of it is growth.` : '.'}`, X.deposits != null ? `You put in ${money(X.deposits)}. Everything above that line is what the market and your choices added.` : 'Deposit history is missing, so growth cannot be split from money added.'],
    performance: [p ? `$1 became ${E('$' + (1 + p.twr).toFixed(2))}.` : 'Performance needs history.', 'Time-weighted: each period is measured without the money you added or took out, so timing your deposits cannot flatter the result.'],
    holdings: [`${n} holding${n === 1 ? '' : 's'}, ${E(money(X.invested))}.`, 'Bigger tile, more money in it; deeper colour, bigger gain or loss. Click any stock to turn the map over.'],
    trades: [`${t.count} trade${t.count === 1 ? '' : 's'} closed, ${E(t.wins)} won.`, 'Every sell matched to your oldest buys (FIFO). Sells with no buy in your history are left out rather than guessed.'],
    activity: [`${E(X.transactions.length)} transactions.`, 'Every deposit, buy, sell, dividend and fee SnapTrade returned, month by month and line by line.'],
    income: [`${E(money(X.income.last12))} paid to you in the last year.`, 'Dividends and interest, by month and by the stocks that paid them.'],
    replay: [X.replay.length ? `${E(X.replay.length)} months, one at a time.` : 'Nothing to replay yet.', 'What you held at the end of each month, rebuilt backwards from today’s positions and your trades.'],
  }[tab];
}
function render(tab, keepScroll) {
  current = tab; hideTip(); clearInterval(rp.timer); rp.timer = 0; closeDetail(true);
  const [h, sub] = headline(tab);
  const pg = $('#page'); pg.innerHTML = `<header class="pagehead"><p class="kicker">${esc(tab)} · ${mode === 'demo' ? 'demo data' : 'live from SnapTrade'}</p><h1>${h}</h1><p class="sub">${esc(sub)}</p></header>` + VIEWS[tab].html(); VIEWS[tab].draw?.(); if (!keepScroll) scrollTo({ top: 0 });
}

// ---------- views ----------
const RANGES = `<div class="seg" data-range><button data-r="182">6M</button><button data-r="365">1Y</button><button data-r="0" class="on">All</button></div>`;
const rangeOf = (el) => +($('.on', el)?.dataset.r || 0);
const wireRange = (sel, fn) => { const s = $(sel); s.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; $('.on', s)?.classList.remove('on'); b.classList.add('on'); fn(+b.dataset.r); }; };

const VIEWS = {
  overview: {
    html: () => card('c8', 'Value <small>candles of what it is worth · shaded = what you put in</small>', `<div class="chart" id="eq"></div>`, `<div class="legend"><span><i class="sw" style="background:var(--good)"></i>Up</span><span><i class="sw" style="background:var(--bad)"></i>Down</span><span><i class="sw" style="background:#9296ff66"></i>Put in</span></div>${RANGES}`)
      + card('c4', 'Honest notes', `<ul class="notes">${X.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul><div style="height:12px"></div><div class="kv">${kvs([['Best month', X.perf?.best ? pct(X.perf.best.ret) : '—', X.perf?.best ? mlabel(X.perf.best.month) : ''], ['Worst month', X.perf?.worst ? pct(X.perf.worst.ret) : '—', X.perf?.worst ? mlabel(X.perf.worst.month) : ''], ['Avg win', money(X.tradeStats.avgWin), 'per closed trade'], ['Avg loss', money(X.tradeStats.avgLoss), 'per closed trade']])}</div>`)
      + card('c5', 'What you hold <small>size = value · colour = return</small>', `<div class="tree tree--mini" id="heat"></div>`, `<a class="fine" href="#${mode}/holdings">all holdings →</a>`)
      + card('c4', 'Who made you money', `<div class="movers" id="movers"></div>`, `<a class="fine" href="#${mode}/trades">trades →</a>`)
      + card('c3', 'Allocation', `<div class="chart chart--mini" id="alloc"></div>`),
    draw: () => { equity($('#eq'), 0); wireRange('#page [data-range]', (r) => equity($('#eq'), r)); treemap($('#heat'), holdTiles(), heatColor, heatTip); movers($('#movers'), 8); allocation($('#alloc')); },
  },
  performance: {
    html: () => X.perf ? card('c12', 'Growth of $1 <small>time-weighted candles · deposits and withdrawals do not count as returns</small>', `<div class="chart chart--tall" id="twr"></div>`, RANGES)
      + card('c12', 'Drawdown <small>deepest point below the last peak, per period</small>', `<div class="chart chart--short" id="dd"></div>`)
      + card('c8', 'Monthly returns', `<div class="tbl-wrap"><table class="mgrid" id="mgrid"></table></div>`)
      + card('c4', 'Return stats', `<div class="kv">${kvs(perfStats())}</div>`)
      : card('c12', 'Performance', `<p class="empty">Value history is off for this account, so time-weighted returns cannot be worked out.<br>Turn on "Balance history" in the SnapTrade dashboard (Add-ons) and sign in again.</p>`),
    draw: () => { if (!X.perf) return; const draw = (r) => { indexChart($('#twr'), r); ddChart($('#dd'), r); }; draw(0); wireRange('#page [data-range]', draw); monthGrid($('#mgrid')); },
  },
  holdings: {
    html: () => card('c7', 'Heatmap <small>size = value · colour = return since you bought</small>', `<div class="tree tree--tall" id="heat"></div><div class="scale"><span>−50%</span><i></i><span>+50%</span></div>`)
      + card('c5', `All holdings <small>${X.holdings.length} positions · ${money(X.invested)}</small>`, `<div class="tbl-wrap" id="htbl"></div>`),
    draw: () => {
      treemap($('#heat'), holdTiles(), heatColor, heatTip);
      $('#heat').onclick = (e) => { const t = e.target.closest('.tile'); if (t && !$('#heat').classList.contains('flipped')) openDetail($('#heat'), t.dataset.k, t); };
      $('#htbl').onclick = (e) => { const b = e.target.closest('tr')?.querySelector('b'); if (b) openDetail($('#heat'), b.textContent, $(`#heat [data-k="${CSS.escape(b.textContent)}"]`)); };
      table($('#htbl'), [
        { k: 'ticker', l: 'Ticker', f: (h) => `<b>${esc(h.ticker)}</b>`, cls: 'l' }, { k: 'weight', l: 'Weight', f: (h) => `<i class="bar" style="width:${Math.max(2, h.weight * 60)}px"></i>${share(h.weight, 1)}` },
        { k: 'value', l: 'Value', f: (h) => money(h.value) }, { k: 'units', l: 'Shares', f: (h) => +h.units.toFixed(4) }, { k: 'price', l: 'Price', f: (h) => money(h.price, false, 2) },
        { k: 'cost', l: 'Cost', f: (h) => money(h.cost) }, { k: 'pnl', l: 'P&L', f: (h) => `<span class="${cls(h.pnl)}">${money(h.pnl, true)}</span>` }, { k: 'ret', l: 'Return', f: (h) => `<span class="${cls(h.ret)}">${pct(h.ret, 1)}</span>` },
        { k: 'kind', l: 'Type', f: (h) => esc(h.kind), cls: 'l' }, { k: 'accounts', l: 'Accounts', f: (h) => esc(h.accounts.join(', ')), cls: 'l' },
      ], X.holdings, 'value');
    },
  },
  trades: {
    html: () => { const t = X.tradeStats; return card('c12', 'Closed trades <small>FIFO: each sell is matched against your oldest buys</small>', `<div class="kv">${kvs([
      ['Closed trades', t.count, `${t.wins} won · ${t.count - t.wins} lost`], ['Win rate', t.count ? share(t.wins / t.count) : '—', t.count < 20 ? 'too few to judge' : ''], ['Realised P&L', money(t.realised, true), 'from selling'],
      ['Avg win', money(t.avgWin, true), ''], ['Avg loss', money(t.avgLoss, true), ''], ['Win / loss size', t.avgLoss ? (t.avgWin / -t.avgLoss).toFixed(2) + '×' : '—', 'avg win ÷ avg loss'], ['Avg holding', t.avgDays + ' days', 'buy to sell']])}</div>`)
      + card('c4', 'P&L by stock <small>sold + held + dividends − fees</small>', `<div class="movers" id="movers"></div>`)
      + card('c8', 'Every closed trade', `<div class="tbl-wrap tbl-wrap--short" id="ctbl"></div>`)
      + card('c12', 'Gain per trade <small>each bar is one sell, in date order</small>', `<div class="chart chart--short" id="tbars"></div>`); },
    draw: () => {
      movers($('#movers'), 20);
      table($('#ctbl'), [
        { k: 'date', l: 'Sold', f: (c) => dlabel(c.date), cls: 'l' }, { k: 'ticker', l: 'Ticker', f: (c) => `<b>${esc(c.ticker)}</b>`, cls: 'l' }, { k: 'units', l: 'Shares', f: (c) => +c.units.toFixed(4) },
        { k: 'buy', l: 'Avg buy', f: (c) => money(c.buy, false, 2) }, { k: 'sell', l: 'Sell', f: (c) => money(c.sell, false, 2) },
        { k: 'gain', l: 'Gain', f: (c) => `<span class="${cls(c.gain)}">${money(c.gain, true)}</span>` }, { k: 'ret', l: 'Return', f: (c) => `<span class="${cls(c.ret)}">${pct(c.ret, 1)}</span>` },
        { k: 'days', l: 'Held', f: (c) => c.days + 'd' }, { k: 'acct', l: 'Account', f: (c) => esc(c.acct), cls: 'l' },
      ], X.closed, 'date');
      bars($('#tbars'), [...X.closed].reverse().map((c) => ({ label: c.ticker, v: c.gain, tip: `<b>${esc(c.ticker)}</b> · ${dlabel(c.date)}<br>${money(c.gain, true)} (${pct(c.ret, 1)})<br>held ${c.days} days` })));
    },
  },
  activity: {
    html: () => card('c12', 'Money in and out, by month', `<div class="chart" id="flows"></div>`, `<div class="legend">${FLOWK.map(([k, c, l]) => `<span><i class="sw" style="background:${c}"></i>${l}</span>`).join('')}</div>`)
      + card('c12', `Transactions <small>${X.transactions.length} shown</small>`, `<div class="tbl-wrap" id="ttbl"></div>`, `<div class="filters"><select id="fType"><option value="">All types</option>${[...new Set(X.transactions.map((t) => t.type))].sort().map((t) => `<option>${esc(t)}</option>`).join('')}</select><select id="fAcct"><option value="">All accounts</option>${X.accounts.map((a) => `<option>${esc(a.name)}</option>`).join('')}</select><input id="fQ" placeholder="Ticker" size="8"></div>`),
    draw: () => {
      flowChart($('#flows'));
      const draw = () => { const ty = $('#fType').value, ac = $('#fAcct').value, q = $('#fQ').value.trim().toUpperCase();
        table($('#ttbl'), [
          { k: 'date', l: 'Date', f: (t) => dlabel(t.date), cls: 'l' }, { k: 'type', l: 'Type', f: (t) => `<span class="tag tag--${esc(t.type)}">${esc(t.type)}</span>`, cls: 'l' }, { k: 'ticker', l: 'Ticker', f: (t) => t.ticker ? `<b>${esc(t.ticker)}</b>` : '', cls: 'l' },
          { k: 'units', l: 'Shares', f: (t) => t.units ? +t.units.toFixed(4) : '' }, { k: 'price', l: 'Price', f: (t) => t.price ? money(t.price, false, 2) : '' },
          { k: 'amount', l: 'Amount', f: (t) => t.amount ? `<span class="${cls(t.amount)}">${money(t.amount, true, 2)}</span>` : '' }, { k: 'fee', l: 'Fee', f: (t) => t.fee ? money(t.fee, false, 2) : '' }, { k: 'acct', l: 'Account', f: (t) => esc(t.acct), cls: 'l' },
        ], X.transactions.filter((t) => (!ty || t.type === ty) && (!ac || t.acct === ac) && (!q || (t.ticker || '').includes(q))), 'date'); };
      ['#fType', '#fAcct', '#fQ'].forEach((s) => ($(s).oninput = draw)); draw();
    },
  },
  income: {
    html: () => card('c12', 'Dividends and interest', `<div class="kv">${kvs([['Last 12 months', money(X.income.last12), ''], ['All time', money(X.dividends), ''], ['Yield on holdings', share(X.income.yield, 2), 'last 12m ÷ invested'], ['Per month', money(X.income.last12 / 12), 'last 12m average'], ['Payers', X.income.byTicker.length, 'stocks that paid']])}</div>`)
      + card('c8', 'By month', `<div class="chart" id="divm"></div>`) + card('c4', 'By stock', `<div class="tbl-wrap tbl-wrap--short" id="divt"></div>`),
    draw: () => {
      bars($('#divm'), X.income.byMonth.map((m) => ({ label: mlabel(m.month, true), v: m.amount, tip: `${mlabel(m.month)}<br><b>${money(m.amount, false, 2)}</b>` })), { color: '#e0e055' });
      const tot = X.dividends || 1;
      table($('#divt'), [{ k: 'ticker', l: 'Ticker', f: (d) => `<b>${esc(d.ticker)}</b>`, cls: 'l' }, { k: 'amount', l: 'Paid', f: (d) => money(d.amount, false, 2) }, { k: 'share', l: 'Share', f: (d) => `<i class="bar" style="width:${d.amount / tot * 60}px;background:var(--yellow)"></i>${share(d.amount / tot)}` }],
        X.income.byTicker.map((d) => ({ ...d, share: d.amount / tot })), 'amount');
    },
  },
  replay: {
    html: () => X.replay.length ? card('c8', 'Replay <small>what you held each month, rebuilt backwards from today</small>', `<div class="replay"><button class="play" id="play" aria-label="Play">▶</button><input type="range" id="month" min="0" max="${X.replay.length - 1}" value="0" aria-label="Month"><output id="mlab" class="kicker"></output></div><div style="height:10px"></div><div class="tree tree--tall" id="rtree"></div><p class="fine" style="margin-top:8px">Valued at the last price you traded each stock at (SnapTrade has no past prices). Green = you added that month, pink = you cut it.</p>`)
      + card('c4', 'That month', `<div class="kv" id="rkv"></div><div style="height:10px"></div><div class="tbl-wrap tbl-wrap--short" id="rtx"></div>`)
      : card('c12', 'Replay', '<p class="empty">No trades to replay yet.</p>'),
    draw: () => { if (!X.replay.length) return; const s = $('#month'); s.oninput = () => drawReplay(+s.value);
      $('#play').onclick = () => { if (rp.timer) return stopRp(); if (+s.value >= +s.max) s.value = 0; $('#play').textContent = '❚❚'; rp.timer = setInterval(() => { if (+s.value >= +s.max) return stopRp(); s.value = +s.value + 1; drawReplay(+s.value); }, 700); drawReplay(+s.value); };
      drawReplay(0); },
  },
};
const rp = { timer: 0 }; const stopRp = () => { clearInterval(rp.timer); rp.timer = 0; const b = $('#play'); if (b) b.textContent = '▶'; };
const kvs = (rows) => rows.map(([k, v, s]) => `<div><p>${k}</p><b>${v}</b>${s ? `<small>${esc(s)}</small>` : ''}</div>`).join('');
const FLOWK = [['deposits', '#9296ff', 'Deposits'], ['withdrawals', '#faaafa', 'Withdrawals'], ['buys', '#8ddd8d', 'Buys'], ['sells', '#ff5470', 'Sells'], ['dividends', '#e0e055', 'Dividends'], ['fees', '#8e8e8e', 'Fees']];

function perfStats() {
  const p = X.perf, mo = p.months.length;
  return [['Time-weighted', pct(p.twr, 1), 'whole period'], ['Per year', p.cagr != null ? pct(p.cagr, 1) : '—', p.cagr != null ? 'compound' : 'under a year of data'], ['Max drawdown', pct(p.maxDD, 1), 'peak to trough'],
    ['Volatility', pct(p.vol, 1), 'yearly, from months'], ['Best month', pct(p.best.ret, 1), mlabel(p.best.month)], ['Worst month', pct(p.worst.ret, 1), mlabel(p.worst.month)],
    ['Up months', `${p.positiveMonths} / ${mo}`, share(p.positiveMonths / mo)], ['Return / risk', p.vol ? ((p.cagr ?? p.twr) / p.vol).toFixed(2) : '—', 'per year ÷ volatility'], ['History', p.years.toFixed(1) + ' years', `${p.curve.length} points`]];
}

// ---------- generic SVG plumbing ----------
function frame(el, P = { l: 6, r: 62, t: 8, b: 22 }) { const W = el.clientWidth || 600, H = el.clientHeight || 260; return { W, H, P, iw: W - P.l - P.r, ih: H - P.t - P.b }; }
const axisY = (f, ticks, fmt) => ticks.map((v) => `<line x1="${f.P.l}" x2="${f.W - f.P.r}" y1="${f.y(v)}" y2="${f.y(v)}" stroke="#262626"/><text x="${f.W - f.P.r + 7}" y="${f.y(v) + 4}" fill="#8e8e8e" font-size="11" font-family="Geist Mono">${fmt(v)}</text>`).join('');
const niceTicks = (lo, hi, n = 4) => { const step = (hi - lo) / n; return Array.from({ length: n + 1 }, (_, i) => lo + i * step); };
function timeAxis(f, t0, t1) {
  const out = []; const d0 = new Date(t0), span = t1 - t0, every = span > 700 * 864e5 ? 6 : span > 400 * 864e5 ? 3 : span > 150 * 864e5 ? 2 : 1;
  for (let d = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 1)); +d <= t1; d.setUTCMonth(d.getUTCMonth() + every)) out.push(+d);
  let last = -1e9; return out.filter((t) => { const x = f.x(t); if (x - last < 58) return false; last = x; return true; })
    .map((t) => `<text x="${f.x(t)}" y="${f.H - 5}" fill="#8e8e8e" font-size="11" font-family="Geist Mono" text-anchor="middle">${new Date(t).toLocaleString('en', { month: 'short', year: '2-digit', timeZone: 'UTC' })}</text>`).join('');
}
function crosshair(el, f, pts, html) {
  const svg = $('svg', el); svg.insertAdjacentHTML('beforeend', `<line class="xh" y1="${f.P.t}" y2="${f.H - f.P.b}" stroke="#fff" stroke-opacity=".3" visibility="hidden"/><circle class="xd" r="3.5" fill="#8ddd8d" stroke="#131313" stroke-width="2" visibility="hidden"/><rect x="${f.P.l}" y="0" width="${f.iw}" height="${f.H}" fill="transparent" class="hit"/>`);
  const xh = $('.xh', svg), xd = $('.xd', svg);
  $('.hit', svg).onpointermove = (e) => { const r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * f.W / r.width; let i = 0, best = 1e9; pts.forEach((p, j) => { const d = Math.abs(f.x(p.t) - px); if (d < best) { best = d; i = j; } });
    const p = pts[i]; xh.setAttribute('x1', f.x(p.t)); xh.setAttribute('x2', f.x(p.t)); xd.setAttribute('cx', f.x(p.t)); xd.setAttribute('cy', f.y(p.v)); xh.style.visibility = xd.style.visibility = 'visible'; showTip(e, html(p, i)); };
  $('.hit', svg).onpointerleave = () => { hideTip(); xh.style.visibility = xd.style.visibility = 'hidden'; };
}

// ---------- OHLC candles: a value series bucketed into periods (open, high, low, close) ----------
function toCandles(pts, f) {
  const span = pts.at(-1).t - pts[0].t, want = Math.max(12, Math.min(140, Math.floor(f.iw / 9)));
  const day = 864e5, size = [1, 2, 3, 5, 7, 14, 30.44, 61, 91.3].map((d) => d * day).find((s) => span / s <= want) || 182 * day;
  const out = []; let cur = null;
  for (const p of pts) { const k = Math.floor(p.t / size);
    if (!cur || cur.k !== k) { const o = cur ? cur.c : p.v; cur = { k, t: k * size, t1: k * size + size, o, h: Math.max(o, p.v), l: Math.min(o, p.v), c: p.v, n: 1 }; out.push(cur); }
    else { cur.h = Math.max(cur.h, p.v); cur.l = Math.min(cur.l, p.v); cur.c = p.v; cur.n++; } }
  return { candles: out, size };
}
const periodName = (size) => { const d = Math.round(size / 864e5); return d === 1 ? 'daily' : d === 7 ? 'weekly' : d >= 28 && d <= 31 ? 'monthly' : d >= 90 && d <= 92 ? 'quarterly' : d + '-day'; };
function candles(el, pts, opt) {
  if (pts.length < 2) { el.innerHTML = '<p class="empty">Not enough history for candles yet.</p>'; return; }
  const f = frame(el), { candles: cs, size } = toCandles(pts, f), t0 = cs[0].t, t1 = cs.at(-1).t1;
  const under = opt.under ? cs.map((c) => ({ t: c.t, t1: c.t1, v: opt.under(c.t1 - 1) })) : null;
  const vals = [...cs.flatMap((c) => [c.h, c.l]), ...(under || []).map((u) => u.v), ...(opt.base != null ? [opt.base] : [])];
  let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * .06 || Math.abs(hi) * .05 || 1; lo = opt.zero ? 0 : lo - pad; hi += pad;
  f.x = (t) => f.P.l + (t - t0) / (t1 - t0 || 1) * f.iw; f.y = (v) => f.P.t + (1 - (v - lo) / (hi - lo)) * f.ih;
  const bw = Math.max(1.5, f.x(t0 + size) - f.x(t0)), body = Math.max(1, bw * .62);
  let area = ''; if (under) { area = `M${f.x(t0)},${f.y(Math.max(lo, 0))}`; for (const u of under) area += `L${f.x(u.t).toFixed(1)},${f.y(u.v).toFixed(1)}L${f.x(u.t1).toFixed(1)},${f.y(u.v).toFixed(1)}`; area += `L${f.x(t1)},${f.y(Math.max(lo, 0))}Z`; }
  el.innerHTML = `<svg viewBox="0 0 ${f.W} ${f.H}" role="img" aria-label="${esc(opt.label || 'Candles')}">${axisY(f, niceTicks(lo, hi), opt.fmt)}${timeAxis(f, t0, t1)}
    ${under ? `<path d="${area}" fill="#9296ff" fill-opacity=".14" stroke="#9296ff" stroke-opacity=".45"/>` : ''}
    ${opt.base != null ? `<line x1="${f.P.l}" x2="${f.W - f.P.r}" y1="${f.y(opt.base)}" y2="${f.y(opt.base)}" stroke="#8e8e8e" stroke-dasharray="3 4"/>` : ''}
    ${cs.map((c, i) => { const x = f.x(c.t) + bw / 2, up = c.c >= c.o, col = up ? '#0ae448' : '#ff5470', yt = f.y(Math.max(c.o, c.c)), yb = f.y(Math.min(c.o, c.c));
      return `<g data-i="${i}"><line x1="${x}" x2="${x}" y1="${f.y(c.h)}" y2="${f.y(c.l)}" stroke="${col}" stroke-width="1"/><rect x="${x - body / 2}" y="${yt}" width="${body}" height="${Math.max(1, yb - yt)}" fill="${up ? col : col}" fill-opacity="${up ? .9 : .9}" rx="${body > 5 ? 1 : 0}"/><rect x="${f.x(c.t)}" y="${f.P.t}" width="${bw}" height="${f.ih}" fill="transparent"/></g>`; }).join('')}
    <text x="${f.P.l + 4}" y="${f.P.t + 12}" fill="#8e8e8e" font-size="11" font-family="Geist Mono" letter-spacing="1.5">${periodName(size).toUpperCase()} CANDLES</text></svg>`;
  el.querySelectorAll('g[data-i]').forEach((g) => hover(g, () => { const i = +g.dataset.i, c = cs[i], ch = c.c / c.o - 1;
    return `<b>${dlabel(new Date(c.t).toISOString().slice(0, 10))}</b> → ${dlabel(new Date(Math.min(c.t1, Date.now()) - 1).toISOString().slice(0, 10))}<br>O ${opt.fmtTip(c.o)} · H ${opt.fmtTip(c.h)}<br>L ${opt.fmtTip(c.l)} · C ${opt.fmtTip(c.c)}<br><span class="${cls(ch)}">${pct(ch, 2)}</span> this ${periodName(size).replace('ly', '').replace('dai', 'day')}${opt.extra ? '<br>' + opt.extra(c) : ''}`; }));
}

// value vs deposits: candles of what it is worth over a step area of what you put in
function equity(el, days) {
  let pts = X.equity.map((p) => ({ t: +new Date(p.date), v: p.value })); const flows = X.flows.map((f) => ({ t: +new Date(f.date), v: f.net }));
  if (!pts.length) { el.innerHTML = '<p class="empty">Value history is off for this account (SnapTrade add-on), so there is nothing to draw candles from.</p>'; return; }
  if (days) { const t0 = pts.at(-1).t - days * 864e5; pts = pts.filter((p) => p.t >= t0); }
  const depAt = (t) => { let v = 0; for (const f of flows) if (f.t <= t) v = f.v; else break; return v; };
  candles(el, pts, { label: 'Account value candles over deposits', zero: true, fmt: kmoney, fmtTip: (v) => money(v), under: flows.length ? depAt : null, extra: (c) => flows.length ? `Put in by then ${money(depAt(c.t1 - 1))}` : '' });
}
function series(days, key) { let c = X.perf.curve.map((p) => ({ t: +new Date(p.date), v: p[key] })); if (days) { const t0 = c.at(-1).t - days * 864e5; c = c.filter((p) => p.t >= t0); } return c; }
function indexChart(el, days) {
  let pts = series(days, 'index'); const base = pts[0].v; pts = pts.map((p) => ({ ...p, v: p.v / base }));
  candles(el, pts, { label: 'Growth of one dollar, candles', base: 1, fmt: (v) => '$' + v.toFixed(2), fmtTip: (v) => '$' + v.toFixed(3) });
}
function ddChart(el, days) {   // underwater bars: the deepest point of each period, hanging from zero
  const pts = series(days, 'dd'), f = frame(el); if (pts.length < 2) { el.innerHTML = ''; return; }
  const { candles: cs, size } = toCandles(pts, f), t0 = cs[0].t, t1 = cs.at(-1).t1, lo = Math.min(-.01, ...cs.map((c) => c.l)) * 1.12;
  f.x = (t) => f.P.l + (t - t0) / (t1 - t0 || 1) * f.iw; f.y = (v) => f.P.t + (v / lo) * f.ih; const bw = Math.max(1.5, f.x(t0 + size) - f.x(t0));
  el.innerHTML = `<svg viewBox="0 0 ${f.W} ${f.H}" role="img" aria-label="Drawdown bars">${axisY(f, niceTicks(lo, 0, 2), (v) => pct(v))}${timeAxis(f, t0, t1)}
    ${cs.map((c, i) => `<rect data-i="${i}" x="${f.x(c.t) + bw * .19}" width="${Math.max(1, bw * .62)}" y="${f.y(0)}" height="${Math.max(.5, f.y(c.l) - f.y(0))}" fill="#ff5470" fill-opacity="${(.35 + .6 * c.l / lo).toFixed(2)}" rx="1"/>`).join('')}</svg>`;
  el.querySelectorAll('rect[data-i]').forEach((r) => hover(r, () => { const c = cs[+r.dataset.i]; return `${dlabel(new Date(c.t).toISOString().slice(0, 10))}<br>deepest <span class="down">${pct(c.l, 1)}</span> below peak`; }));
}
function monthGrid(el) {
  const by = new Map(X.perf.months.map((m) => [m.month, m.ret])), years = [...new Set(X.perf.months.map((m) => m.month.slice(0, 4)))].sort().reverse();
  const col = (r) => r == null ? 'transparent' : r >= 0 ? `rgba(10,228,72,${Math.min(.85, .12 + r / .08 * .7)})` : `rgba(255,84,112,${Math.min(.85, .12 + -r / .08 * .7)})`;
  el.innerHTML = `<thead><tr><th>Year</th>${Array.from({ length: 12 }, (_, i) => `<th>${new Date(Date.UTC(2020, i, 1)).toLocaleString('en', { month: 'short', timeZone: 'UTC' })}</th>`).join('')}<th>Year</th></tr></thead><tbody>${years.map((y) => {
    let acc = 1, any = false; const cells = Array.from({ length: 12 }, (_, i) => { const r = by.get(`${y}-${String(i + 1).padStart(2, '0')}`); if (r != null) { acc *= 1 + r; any = true; } return `<td style="background:${col(r)}">${r == null ? '' : pct(r, 1)}</td>`; }).join('');
    return `<tr><td><b>${y}</b></td>${cells}<td class="${cls(acc - 1)}"><b>${any ? pct(acc - 1, 1) : ''}</b></td></tr>`; }).join('')}</tbody>`;
}
function bars(el, rows, opt = {}) {
  if (!rows.length) { el.innerHTML = '<p class="empty">Nothing yet.</p>'; return; }
  const f = frame(el, { l: 6, r: 62, t: 8, b: 22 }), hi = Math.max(0, ...rows.map((r) => r.v)), lo = Math.min(0, ...rows.map((r) => r.v)), bw = f.iw / rows.length;
  f.y = (v) => f.P.t + (1 - (v - lo) / (hi - lo || 1)) * f.ih; const step = Math.ceil(rows.length / Math.floor(f.iw / 46));
  el.innerHTML = `<svg viewBox="0 0 ${f.W} ${f.H}" role="img">${axisY(f, niceTicks(lo, hi, lo < 0 && hi > 0 ? 4 : 3), kmoney)}
    ${rows.map((r, i) => `<rect data-i="${i}" x="${f.P.l + i * bw + Math.min(2, bw * .15)}" width="${Math.max(1, bw - Math.min(4, bw * .3))}" y="${Math.min(f.y(r.v), f.y(0))}" height="${Math.max(1, Math.abs(f.y(r.v) - f.y(0)))}" rx="2" fill="${opt.color || (r.v >= 0 ? '#0ae448' : '#ff5470')}" fill-opacity=".85"/>`).join('')}
    ${rows.map((r, i) => i % step ? '' : `<text x="${f.P.l + i * bw + bw / 2}" y="${f.H - 5}" fill="#8e8e8e" font-size="11" font-family="Geist Mono" text-anchor="middle">${esc(r.label)}</text>`).join('')}</svg>`;
  el.querySelectorAll('rect[data-i]').forEach((b) => hover(b, () => rows[+b.dataset.i].tip));
}
function flowChart(el) {
  const rows = X.flowsByMonth; if (!rows.length) { el.innerHTML = '<p class="empty">No transactions yet.</p>'; return; }
  const f = frame(el), up = (r) => r.deposits + r.sells + r.dividends, dn = (r) => r.withdrawals + r.buys + r.fees;
  const hi = Math.max(...rows.map(up)) * 1.05, lo = -Math.max(...rows.map(dn)) * 1.05, bw = f.iw / rows.length; f.y = (v) => f.P.t + (1 - (v - lo) / (hi - lo || 1)) * f.ih;
  let svg = ''; rows.forEach((r, i) => { const x = f.P.l + i * bw + 2, w = Math.max(1, bw - 4); let yu = 0, yd = 0;
    for (const [k, c] of FLOWK) { const v = r[k]; if (!v) continue; const isUp = k === 'deposits' || k === 'sells' || k === 'dividends';
      const a = isUp ? yu : yd, b = isUp ? (yu += v) : (yd -= v); svg += `<rect data-i="${i}" x="${x}" width="${w}" y="${f.y(Math.max(a, b))}" height="${Math.max(.5, Math.abs(f.y(a) - f.y(b)))}" fill="${c}" fill-opacity=".85"/>`; } });
  const step = Math.ceil(rows.length / Math.floor(f.iw / 50));
  el.innerHTML = `<svg viewBox="0 0 ${f.W} ${f.H}" role="img" aria-label="Monthly cash flows">${axisY(f, niceTicks(lo, hi), kmoney)}<line x1="${f.P.l}" x2="${f.W - f.P.r}" y1="${f.y(0)}" y2="${f.y(0)}" stroke="#555"/>${svg}
    ${rows.map((r, i) => i % step ? '' : `<text x="${f.P.l + i * bw + bw / 2}" y="${f.H - 5}" fill="#8e8e8e" font-size="11" font-family="Geist Mono" text-anchor="middle">${mlabel(r.month, true)}</text>`).join('')}</svg>`;
  el.querySelectorAll('rect[data-i]').forEach((b) => hover(b, () => { const r = rows[+b.dataset.i]; return `<b>${mlabel(r.month)}</b><br>${FLOWK.filter(([k]) => r[k]).map(([k, c, l]) => `<span style="color:${c}">■</span> ${l} ${money(r[k])}`).join('<br>')}`; }));
}
function allocation(el) {
  const groups = {}; for (const h of X.holdings) groups[h.kind] = (groups[h.kind] || 0) + h.value; if (X.cash > 1) groups.Cash = X.cash;
  const byAcct = X.accounts.map((a) => [a.name, a.total]); const tot = X.total || 1, colors = ['#8ddd8d', '#9296ff', '#e0e055', '#faaafa', '#8e8e8e'];
  const row = (title, list) => `<p class="fine" style="margin:6px 0 4px">${title}</p><div style="display:flex;height:12px;border-radius:4px;overflow:hidden">${list.map(([k, v], i) => `<i data-t="${esc(k)}: ${money(v)} (${share(v / tot)})" style="width:${v / tot * 100}%;background:${colors[i % 5]}"></i>`).join('')}</div><div class="legend" style="margin-top:5px">${list.map(([k, v], i) => `<span><i class="sw" style="background:${colors[i % 5]}"></i>${esc(k)} ${share(v / tot)}</span>`).join('')}</div>`;
  el.style.height = 'auto'; el.innerHTML = row('By type', Object.entries(groups).sort((a, b) => b[1] - a[1])) + row('By account', byAcct) + `<p class="fine" style="margin-top:10px">Top 3 holdings = ${share(X.holdings.slice(0, 3).reduce((s, h) => s + h.weight, 0))} of invested</p>`;
  el.querySelectorAll('i[data-t]').forEach((b) => hover(b, () => esc(b.dataset.t)));
}
function movers(el, n) {
  const m = X.movers.slice(0, n), max = Math.max(...m.map((x) => Math.abs(x.total)), 1);
  el.innerHTML = m.length ? m.map((x) => { const w = Math.abs(x.total) / max * 50; return `<div class="mv"><b>${esc(x.ticker)}</b><div class="track"><i style="${x.total >= 0 ? `left:50%;width:${w}%;background:var(--good)` : `left:${50 - w}%;width:${w}%;background:var(--bad)`}"></i></div><em class="${cls(x.total)}">${money(x.total, true)}</em></div>`; }).join('') : '<p class="empty">No gains or losses yet.</p>';
  el.querySelectorAll('.mv').forEach((r, i) => hover(r, () => { const x = m[i]; return `<b>${esc(x.ticker)}</b><br>Sold: ${money(x.realised, true)}<br>Still held: ${money(x.open, true)}<br>Dividends: ${money(x.dividends, true)}<br>Fees: ${money(-x.fees)}`; }));
}

// sortable table
function table(el, cols, rows, sortKey, dir = -1) {
  const st = el.__sort || (el.__sort = { k: sortKey, d: dir });
  const sorted = [...rows].sort((a, b) => { const x = a[st.k], y = b[st.k]; return (typeof x === 'string' ? String(x).localeCompare(y) : (x ?? -Infinity) - (y ?? -Infinity)) * st.d; });
  el.innerHTML = rows.length ? `<table><thead><tr>${cols.map((c) => `<th class="${c.cls || ''}" data-k="${c.k}" ${st.k === c.k ? `data-dir="${st.d > 0 ? '↑' : '↓'}"` : ''}>${c.l}</th>`).join('')}</tr></thead><tbody>${sorted.map((r) => `<tr>${cols.map((c) => `<td class="${c.cls || ''}">${c.f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="empty">Nothing matches.</p>';
  el.querySelectorAll('th').forEach((th) => (th.onclick = () => { st.d = st.k === th.dataset.k ? -st.d : -1; st.k = th.dataset.k; table(el, cols, rows, sortKey, dir); }));
}

// squarified treemap, tiles keyed so the replay can animate
function squarify(items, x, y, w, h) {
  const out = [], total = items.reduce((s, i) => s + i.value, 0); if (!total) return out;
  let rest = items.map((i) => ({ ...i, a: i.value / total * w * h }));
  while (rest.length) {
    const short = Math.min(w, h); let row = [], best = Infinity;
    for (const it of rest) { const r = [...row, it], s = r.reduce((a, b) => a + b.a, 0), worst = Math.max(...r.map((q) => Math.max(short * short * q.a / (s * s), s * s / (short * short * q.a)))); if (worst > best) break; best = worst; row = r; }
    const s = row.reduce((a, b) => a + b.a, 0), thick = s / short; let off = 0;
    for (const q of row) { const len = q.a / thick; out.push(w >= h ? { ...q, x, y: y + off, w: thick, h: len } : { ...q, x: x + off, y, w: len, h: thick }); off += len; }
    if (w >= h) { x += thick; w -= thick; } else { y += thick; h -= thick; } rest = rest.slice(row.length);
  }
  return out;
}
function treemap(el, items, color, tipFn) {
  const tiles = squarify(items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value), 0, 0, el.clientWidth, el.clientHeight), seen = new Set();
  for (const t of tiles) {
    let d = el.querySelector(`[data-k="${CSS.escape(t.key)}"]`); if (!d) { d = document.createElement('div'); d.dataset.k = t.key; el.append(d); }
    seen.add(t.key); const c = color(t);
    Object.assign(d.style, { left: t.x + 'px', top: t.y + 'px', width: t.w + 'px', height: t.h + 'px', background: c.bg, opacity: 1 });
    d.className = 'tile' + (t.w < 64 || t.h < 40 ? ' small' : ''); d.innerHTML = `<b>${esc(t.key)}</b><span>${c.label}</span>${c.sub && t.h > 58 ? `<span>${c.sub}</span>` : ''}`; hover(d, () => tipFn(t));
  }
  for (const d of el.querySelectorAll('.tile')) if (!seen.has(d.dataset.k)) { d.style.opacity = 0; d.style.width = d.style.height = '0px'; }
}
const mix = (a, b, f) => '#' + [0, 2, 4].map((i) => Math.round(parseInt(a.slice(1 + i, 3 + i), 16) * (1 - f) + parseInt(b.slice(1 + i, 3 + i), 16) * f).toString(16).padStart(2, '0')).join('');
const holdTiles = () => X.holdings.map((h) => ({ key: h.ticker, value: h.value, ret: h.ret, o: h }));
const heatColor = (t) => { const f = Math.max(-1, Math.min(1, t.ret / .5)); return { bg: f >= 0 ? mix('#2a2a2a', '#0b8f34', f) : mix('#2a2a2a', '#b3253f', -f), label: pct(t.ret), sub: kmoney(t.value) + ' · ' + share(t.o.weight) }; };
const heatTip = (t) => { const h = t.o; return `<b>${esc(h.ticker)}</b>${h.name && h.name !== h.ticker ? ' · ' + esc(h.name) : ''}<br>${+h.units.toFixed(4)} shares × ${money(h.price, false, 2)}<br>Worth <b>${money(h.value)}</b> · ${share(h.weight, 1)} of holdings<br>Cost ${money(h.cost)} · <span class="${cls(h.pnl)}">${money(h.pnl, true)} (${pct(h.ret, 1)})</span><br>${Object.entries(h.byAccount || {}).map(([a, v]) => `${esc(a)} ${money(v)}`).join(' · ')}`; };

function drawReplay(i) {
  const r = X.replay, snap = r[i], prev = new Map((r[i - 1]?.holdings || []).map((h) => [h.ticker, h.units]));
  $('#mlab').textContent = mlabel(snap.month);
  treemap($('#rtree'), snap.holdings.map((h) => ({ key: h.ticker, value: h.value, o: h, d: h.units - (prev.get(h.ticker) ?? (i ? 0 : h.units)) })),
    (t) => ({ bg: t.d > 1e-6 ? '#1f5e2c' : t.d < -1e-6 ? '#6b2a4f' : '#262626', label: kmoney(t.value), sub: share(t.value / snap.total) }),
    (t) => `<b>${esc(t.key)}</b> · ${mlabel(snap.month)}<br>${+t.o.units.toFixed(4)} shares ≈ ${money(t.value)}<br>${t.d > 1e-6 ? `<span class="up">bought ${+t.d.toFixed(4)}</span>` : t.d < -1e-6 ? `<span class="down">sold ${+(-t.d).toFixed(4)}</span>` : 'no change'}`);
  const tx = X.transactions.filter((t) => t.date.startsWith(snap.month));
  const prevTot = r[i - 1]?.total; const buys = tx.filter((t) => t.type === 'BUY').reduce((s, t) => s + t.units * t.price, 0), sells = tx.filter((t) => t.type === 'SELL').reduce((s, t) => s + t.units * t.price, 0);
  $('#rkv').innerHTML = kvs([['Held', kmoney(snap.total), snap.holdings.length + ' stocks'], ['Change', prevTot ? pct(snap.total / prevTot - 1) : '—', 'vs last month'], ['Bought', kmoney(buys), ''], ['Sold', kmoney(sells), '']]);
  table($('#rtx'), [{ k: 'date', l: 'Date', f: (t) => t.date.slice(5), cls: 'l' }, { k: 'type', l: 'Type', f: (t) => `<span class="tag tag--${esc(t.type)}">${esc(t.type)}</span>`, cls: 'l' }, { k: 'ticker', l: 'Ticker', f: (t) => esc(t.ticker || ''), cls: 'l' }, { k: 'amount', l: 'Amount', f: (t) => money(Math.abs(t.amount) || t.units * t.price) }], tx, 'date', 1);
}

// ---------- turn the map over: the clicked holding's whole story, in place ----------
let detailEl = null;
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDetail(); });
function openDetail(tree, ticker, from) {
  const h = X.holdings.find((x) => x.ticker === ticker); if (!h) return; hideTip();
  const R = tree.getBoundingClientRect(), o = from ? from.getBoundingClientRect() : { left: R.left + R.width / 2, top: R.top + R.height / 2, width: 0, height: 0 };
  const cx = o.left + o.width / 2 - R.left, cy = o.top + o.height / 2 - R.top, far = Math.hypot(R.width, R.height);
  tree.classList.add('flipped');
  tree.querySelectorAll('.tile').forEach((t) => { const d = Math.hypot(t.offsetLeft + t.offsetWidth / 2 - cx, t.offsetTop + t.offsetHeight / 2 - cy); t.style.transitionDelay = (d / far * 380).toFixed(0) + 'ms'; });
  detailEl?.remove(); detailEl = document.createElement('div'); detailEl.className = 'detail'; tree.append(detailEl);
  detailEl.innerHTML = detailHtml(h); requestAnimationFrame(() => requestAnimationFrame(() => { detailEl.classList.add('in'); drawDetail(h); }));
  $('.detail__back', detailEl).onclick = () => closeDetail();
}
function closeDetail(now) {
  const tree = detailEl?.parentElement; if (!tree) return;
  const el = detailEl; detailEl = null; el.classList.remove('in'); tree.classList.remove('flipped');
  tree.querySelectorAll('.tile').forEach((t) => { t.style.transitionDelay = (Math.random() * 220).toFixed(0) + 'ms'; });
  setTimeout(() => el.remove(), now ? 0 : 450); hideTip();
}
const txOf = (t) => X.transactions.filter((x) => x.ticker === t).slice().reverse();
function detailHtml(h) {
  const tx = txOf(h.ticker), mv = X.movers.find((m) => m.ticker === h.ticker) || {}, closed = X.closed.filter((c) => c.ticker === h.ticker);
  return `<div class="detail__top"><button class="detail__back">← All holdings</button><p class="kicker">${esc(h.kind)} · ${esc(h.accounts.join(' · '))}</p></div>
    <h3>${esc(h.ticker)}${h.name && h.name !== h.ticker ? ` <small>${esc(h.name)}</small>` : ''}</h3>
    <div class="kv">${kvs([['Worth', money(h.value), share(h.weight, 1) + ' of holdings'], ['Shares', +h.units.toFixed(4), `× ${money(h.price, false, 2)}`], ['Avg cost', money(h.cost / h.units, false, 2), money(h.cost) + ' in'],
      ['Open P&L', `<span class="${cls(h.pnl)}">${money(h.pnl, true)}</span>`, pct(h.ret, 1)], ['Realised', `<span class="${cls(mv.realised)}">${money(mv.realised || 0, true)}</span>`, closed.length + ' sells'],
      ['Dividends', money(mv.dividends || 0), ''], ['All-in', `<span class="${cls(mv.total)}">${money(mv.total || 0, true)}</span>`, 'sold + held + dividends − fees']])}</div>
    <div class="detail__charts"><div><p class="fine">Prices you traded at · dashed = your average cost · line = today</p><div class="chart" id="dPrice"></div></div>
    <div><p class="fine">Shares held</p><div class="chart chart--short" id="dUnits"></div></div></div>
    <div class="tbl-wrap tbl-wrap--short" id="dTx"></div>`;
}
function drawDetail(h) {
  const tx = txOf(h.ticker), trades = tx.filter((t) => t.type === 'BUY' || t.type === 'SELL'); if (!trades.length) { $('#dPrice').innerHTML = '<p class="empty">No trades for this stock in your history.</p>'; return; }
  const t0 = +new Date(trades[0].date), t1 = Date.now(), avg = h.cost / h.units;
  // price panel
  { const el = $('#dPrice'), f = frame(el), ps = [...trades.map((t) => t.price), h.price, avg], lo = Math.min(...ps) * .94, hi = Math.max(...ps) * 1.06;
    f.x = (t) => f.P.l + (t - t0) / (t1 - t0 || 1) * f.iw; f.y = (v) => f.P.t + (1 - (v - lo) / (hi - lo)) * f.ih;
    el.innerHTML = `<svg viewBox="0 0 ${f.W} ${f.H}" role="img" aria-label="Trade prices">${axisY(f, niceTicks(lo, hi), (v) => money(v, false, 0))}${timeAxis(f, t0, t1)}
      <line x1="${f.P.l}" x2="${f.W - f.P.r}" y1="${f.y(avg)}" y2="${f.y(avg)}" stroke="#9296ff" stroke-dasharray="4 4"/><line x1="${f.P.l}" x2="${f.W - f.P.r}" y1="${f.y(h.price)}" y2="${f.y(h.price)}" stroke="#fff" stroke-opacity=".6"/>
      ${trades.map((t, i) => { const x = f.x(+new Date(t.date)), y = f.y(t.price); return t.type === 'BUY' ? `<path data-i="${i}" d="M${x},${y - 7}l6,10h-12z" fill="#0ae448"/>` : `<path data-i="${i}" d="M${x},${y + 7}l6,-10h-12z" fill="#ff5470"/>`; }).join('')}</svg>`;
    el.querySelectorAll('path[data-i]').forEach((m) => hover(m, () => { const t = trades[+m.dataset.i]; return `<b>${t.type === 'BUY' ? 'Bought' : 'Sold'}</b> ${+t.units.toFixed(4)} × ${money(t.price, false, 2)}<br>${dlabel(t.date)} · ${esc(t.acct)}<br>${money(t.units * t.price)}`; })); }
  // shares-held step
  { const el = $('#dUnits'), f = frame(el); let u = h.units; const steps = []; for (let i = trades.length - 1; i >= 0; i--) { steps.unshift({ t: +new Date(trades[i].date), after: u }); u += trades[i].type === 'BUY' ? -trades[i].units : trades[i].units; }
    const startU = Math.max(0, u), pts = [{ t: t0 - 1, v: startU }, ...steps.map((s) => ({ t: s.t, v: s.after })), { t: t1, v: h.units }], hi = Math.max(...pts.map((p) => p.v)) * 1.1 || 1;
    f.x = (t) => f.P.l + (Math.max(t, t0) - t0) / (t1 - t0 || 1) * f.iw; f.y = (v) => f.P.t + (1 - v / hi) * f.ih;
    let d = `M${f.x(pts[0].t)},${f.y(0)}L${f.x(pts[0].t)},${f.y(pts[0].v)}`; for (let i = 1; i < pts.length; i++) d += `L${f.x(pts[i].t).toFixed(1)},${f.y(pts[i - 1].v).toFixed(1)}L${f.x(pts[i].t).toFixed(1)},${f.y(pts[i].v).toFixed(1)}`; d += `L${f.x(t1)},${f.y(0)}Z`;
    el.innerHTML = `<svg viewBox="0 0 ${f.W} ${f.H}" role="img" aria-label="Shares held">${axisY(f, niceTicks(0, hi, 2), (v) => (+v.toFixed(1)).toString())}${timeAxis(f, t0, t1)}<path d="${d}" fill="#9296ff" fill-opacity=".3" stroke="#9296ff" stroke-width="1.4"/></svg>`; }
  table($('#dTx'), [{ k: 'date', l: 'Date', f: (t) => dlabel(t.date), cls: 'l' }, { k: 'type', l: 'Type', f: (t) => `<span class="tag tag--${esc(t.type)}">${esc(t.type)}</span>`, cls: 'l' }, { k: 'units', l: 'Shares', f: (t) => t.units ? +t.units.toFixed(4) : '' },
    { k: 'price', l: 'Price', f: (t) => t.price ? money(t.price, false, 2) : '' }, { k: 'amount', l: 'Amount', f: (t) => money(Math.abs(t.amount) || t.units * t.price, false, 2) }, { k: 'acct', l: 'Account', f: (t) => esc(t.acct), cls: 'l' }], tx, 'date');
}

boot();
