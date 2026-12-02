// Turns raw SnapTrade data (accounts, positions, transactions, value history) into everything the page draws.
// Pure functions, no network: the server and the demo both feed it the same shapes.

const num = (v) => (v == null || v === '' ? 0 : +v || 0);
const day = (s) => String(s || '').slice(0, 10);

// SnapTrade nests the ticker differently per endpoint; take the first one that exists.
export function tickerOf(x) {
  const s = x?.symbol ?? x?.instrument ?? x;
  return (s?.symbol?.symbol ?? s?.symbol?.raw_symbol ?? s?.symbol ?? s?.raw_symbol ?? s?.ticker ?? '').toString().toUpperCase() || null;
}
const nameOf = (x) => (x?.symbol?.symbol?.description ?? x?.symbol?.description ?? x?.instrument?.description ?? '').toString();

const FLOW_IN = new Set(['CONTRIBUTION', 'DEPOSIT', 'TRANSFER_IN']);
const FLOW_OUT = new Set(['WITHDRAWAL', 'TRANSFER_OUT']);

/**
 * raw = { accounts: [{ id, name, institution, total, currency }],
 *         positions: { [accountId]: [position] }, activities: { [accountId]: [activity] },
 *         history: { [accountId]: [{ date, total_value }] } | null }
 */
export function buildXray(raw) {
  const accounts = raw.accounts || [];
  const currency = mode(accounts.map((a) => a.currency).filter(Boolean)) || 'USD';

  // 1. what you hold now, merged across accounts
  const hold = new Map();
  for (const a of accounts) for (const p of raw.positions?.[a.id] || []) {
    if (p.cash_equivalent) continue;
    const t = tickerOf(p); if (!t) continue;
    const units = num(p.units ?? p.fractional_units), price = num(p.price), avg = num(p.average_purchase_price ?? p.cost_basis);
    if (!units) continue;
    const h = hold.get(t) || { ticker: t, name: nameOf(p), kind: kindOf(p), units: 0, value: 0, cost: 0, price, accounts: [], byAccount: {} };
    h.units += units; h.value += units * price; h.cost += units * (avg || price); h.price = price;
    h.byAccount[a.name] = (h.byAccount[a.name] || 0) + units * price;
    if (!h.accounts.includes(a.name)) h.accounts.push(a.name);
    hold.set(t, h);
  }
  const holdings0 = [...hold.values()].map((h) => ({ ...h, pnl: h.value - h.cost, ret: h.cost ? h.value / h.cost - 1 : 0 }))
    .sort((a, b) => b.value - a.value);
  const invested = holdings0.reduce((s, h) => s + h.value, 0);
  const holdings = holdings0.map((h) => ({ ...h, weight: invested ? h.value / invested : 0 }));
  const total = accounts.reduce((s, a) => s + num(a.total), 0) || invested;

  // 2. every transaction, oldest first
  const acts = accounts.flatMap((a) => (raw.activities?.[a.id] || []).map((x) => ({ ...x, _acct: a.name })))
    .map((x) => ({ type: String(x.type || '').toUpperCase(), date: day(x.trade_date || x.settlement_date), ticker: tickerOf(x),
      units: Math.abs(num(x.units)), price: num(x.price), amount: num(x.amount), fee: Math.abs(num(x.fee)), acct: x._acct }))
    .filter((x) => x.date).sort((a, b) => a.date.localeCompare(b.date));

  // 3. money you put in vs what it became
  let net = 0; const flows = [];
  for (const x of acts) {
    if (FLOW_IN.has(x.type)) net += Math.abs(x.amount); else if (FLOW_OUT.has(x.type)) net -= Math.abs(x.amount); else continue;
    flows.push({ date: x.date, net });
  }
  const deposits = flows.length ? net : null;

  // 4. who made you money: realised (FIFO) + still open + dividends - fees, per ticker
  const lots = new Map(), contrib = new Map(), closed = []; let sells = 0, wins = 0, fees = 0, dividends = 0;
  const C = (t) => contrib.get(t) || contrib.set(t, { ticker: t, realised: 0, open: 0, dividends: 0, fees: 0 }).get(t);
  for (const x of acts) {
    if (x.fee) { fees += x.fee; if (x.ticker) C(x.ticker).fees += x.fee; }
    if (!x.ticker) { if (x.type === 'FEE') fees += Math.abs(x.amount); continue; }
    if (x.type === 'BUY') { (lots.get(x.ticker) || lots.set(x.ticker, []).get(x.ticker)).push({ units: x.units, price: x.price, date: x.date }); }
    else if (x.type === 'SELL') {
      let left = x.units, gain = 0, cost = 0, first = null; const q = lots.get(x.ticker) || [];
      while (left > 1e-9 && q.length) { const l = q[0], u = Math.min(left, l.units); gain += u * (x.price - l.price); cost += u * l.price; first ||= l.date; l.units -= u; left -= u; if (l.units <= 1e-9) q.shift(); }
      const matched = x.units - left;
      if (matched > 1e-9) { C(x.ticker).realised += gain; sells++; if (gain > 0) wins++;   // sells with no known buy are skipped
        closed.push({ date: x.date, ticker: x.ticker, acct: x.acct, units: matched, buy: cost / matched, sell: x.price, gain, ret: cost ? gain / cost : 0, days: Math.round((new Date(x.date) - new Date(first)) / 864e5) }); }
    } else if (x.type === 'DIVIDEND' || x.type === 'INTEREST') { const d = Math.abs(x.amount); C(x.ticker).dividends += d; dividends += d; }
    else if (x.type === 'FEE') { C(x.ticker).fees += Math.abs(x.amount); fees += Math.abs(x.amount); }
  }
  for (const h of holdings) C(h.ticker).open = h.pnl;
  const movers = [...contrib.values()].map((c) => ({ ...c, total: c.realised + c.open + c.dividends - c.fees }))
    .filter((c) => Math.abs(c.total) > 0.005).sort((a, b) => b.total - a.total);

  // 5. value over time: SnapTrade's history if switched on, else the deposits line alone
  const byDate = new Map();
  for (const a of accounts) for (const r of raw.history?.[a.id] || []) byDate.set(day(r.date), (byDate.get(day(r.date)) || 0) + num(r.total_value));
  const equity = [...byDate].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date, value }));

  // 6. replay: units held on each month-end, rebuilt backwards from today, valued at the last price you traded at
  const replay = buildReplay(holdings, acts);

  // 6b. money in and out per month, and dividends by month / ticker
  const flowsByMonth = new Map(), divByMonth = new Map(), divByTicker = new Map();
  const F = (m) => flowsByMonth.get(m) || flowsByMonth.set(m, { month: m, deposits: 0, withdrawals: 0, buys: 0, sells: 0, dividends: 0, fees: 0 }).get(m);
  for (const x of acts) {
    const m = x.date.slice(0, 7), f = F(m), amt = Math.abs(x.amount) || x.units * x.price;
    if (FLOW_IN.has(x.type)) f.deposits += amt; else if (FLOW_OUT.has(x.type)) f.withdrawals += amt;
    else if (x.type === 'BUY') f.buys += amt; else if (x.type === 'SELL') f.sells += amt;
    else if (x.type === 'DIVIDEND' || x.type === 'INTEREST') { f.dividends += amt; divByMonth.set(m, (divByMonth.get(m) || 0) + amt); if (x.ticker) divByTicker.set(x.ticker, (divByTicker.get(x.ticker) || 0) + amt); }
    else if (x.type === 'FEE') f.fees += amt;
    if (x.fee) f.fees += x.fee;
  }
  const yearAgo = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 7);
  const income = { byMonth: [...divByMonth].sort().map(([month, amount]) => ({ month, amount })), byTicker: [...divByTicker].map(([ticker, amount]) => ({ ticker, amount })).sort((a, b) => b.amount - a.amount),
    last12: [...divByMonth].filter(([m]) => m > yearAgo).reduce((s, [, v]) => s + v, 0) };
  income.yield = invested ? income.last12 / invested : 0;

  // 6c. performance: flow-adjusted (time-weighted) returns, so deposits never count as gains
  const perf = performance(equity, flows);

  // 6d. trade stats
  const won = closed.filter((c) => c.gain > 0), lost = closed.filter((c) => c.gain <= 0);
  const tradeStats = { count: closed.length, wins: won.length, avgWin: won.length ? won.reduce((s, c) => s + c.gain, 0) / won.length : 0,
    avgLoss: lost.length ? lost.reduce((s, c) => s + c.gain, 0) / lost.length : 0, avgDays: closed.length ? Math.round(closed.reduce((s, c) => s + c.days, 0) / closed.length) : 0,
    realised: closed.reduce((s, c) => s + c.gain, 0) };

  // 7. honest notes
  const notes = [];
  if (sells < 20) notes.push(sells ? `Only ${sells} closed sells: too few to judge a win rate.` : 'No closed sells yet, so no win rate.');
  else notes.push(`Win rate ${Math.round(wins / sells * 100)}% over ${sells} closed sells.`);
  if (holdings[0] && invested && holdings[0].value / invested > 0.4) notes.push(`${holdings[0].ticker} is ${Math.round(holdings[0].value / invested * 100)}% of what you hold.`);
  const best = movers[0], gain = movers.reduce((s, m) => s + m.total, 0);
  if (best && gain > 0 && best.total / gain > 0.5) notes.push(`${best.ticker} alone made ${Math.round(best.total / gain * 100)}% of your gains.`);
  if (fees && gain > 0 && fees / (gain + fees) >= .01) notes.push(`Fees took ${fmtPct(fees / (gain + fees))} of your gross gains.`);
  if (!equity.length) notes.push('Value history is off for this account, so the chart shows your deposits only.');

  return { currency, total, invested, cash: Math.max(0, total - invested), deposits, gain: deposits == null ? null : total - deposits,
    fees, dividends, holdings, movers, equity, flows, replay, notes, accounts: accounts.map((a) => ({ name: a.name, institution: a.institution, total: num(a.total) })),
    sells, wins, closed: closed.reverse(), tradeStats, flowsByMonth: [...flowsByMonth.values()], income, perf,
    transactions: acts.slice(-3000).reverse(), asOf: new Date().toISOString() };
}

function buildReplay(holdings, acts) {
  const trades = acts.filter((x) => x.ticker && (x.type === 'BUY' || x.type === 'SELL'));
  if (!trades.length) return [];
  const units = new Map(holdings.map((h) => [h.ticker, h.units]));
  const last = new Map(holdings.map((h) => [h.ticker, h.price]));
  const months = []; let d = new Date(trades[0].date.slice(0, 7) + '-01T00:00:00Z'); const end = new Date();
  while (d <= end) { months.push(d.toISOString().slice(0, 7)); d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)); }
  // walk backwards: undo each trade after the month to know what was held then
  const out = []; let i = trades.length - 1; const priceAt = new Map(last);
  for (let m = months.length - 1; m >= 0; m--) {
    const cut = months[m] + '-31';
    while (i >= 0 && trades[i].date > cut) { const t = trades[i]; units.set(t.ticker, (units.get(t.ticker) || 0) + (t.type === 'BUY' ? -t.units : t.units)); priceAt.set(t.ticker, t.price || priceAt.get(t.ticker)); i--; }
    const lastBefore = new Map(); for (let k = 0; k <= i; k++) lastBefore.set(trades[k].ticker, trades[k].price);
    const snap = [...units].filter(([, u]) => u > 1e-6).map(([t, u]) => ({ ticker: t, units: u, value: u * (lastBefore.get(t) || priceAt.get(t) || 0) }))
      .filter((s) => s.value > 0).sort((a, b) => b.value - a.value);
    out.unshift({ month: months[m], holdings: snap, total: snap.reduce((s, x) => s + x.value, 0) });
  }
  return out;
}

function kindOf(p) {
  const t = (p?.symbol?.symbol?.type?.code ?? p?.symbol?.type?.code ?? p?.instrument?.kind ?? p?.instrument?.type ?? '').toString().toLowerCase();
  return /et|fund/.test(t) ? 'ETF / fund' : /crypto/.test(t) ? 'Crypto' : /opt/.test(t) ? 'Option' : t ? 'Stock' : 'Stock';
}

// Time-weighted performance from the value series: each period's return excludes that period's deposits/withdrawals.
function performance(equity, flows) {
  if (equity.length < 3) return null;
  const netAt = (d) => { let v = 0; for (const f of flows) if (f.date <= d) v = f.net; else break; return v; };
  let idx = 1, peak = 1; const curve = [{ date: equity[0].date, index: 1, dd: 0 }];
  const monthly = new Map(); let mStart = 1, mKey = equity[0].date.slice(0, 7);
  for (let i = 1; i < equity.length; i++) {
    const a = equity[i - 1], b = equity[i], flow = netAt(b.date) - netAt(a.date);
    const r = a.value > 0 ? (b.value - flow) / a.value - 1 : 0;
    idx *= 1 + (Number.isFinite(r) ? r : 0); peak = Math.max(peak, idx);
    curve.push({ date: b.date, index: idx, dd: idx / peak - 1 });
    const k = b.date.slice(0, 7); if (k !== mKey) { monthly.set(mKey, curve[i - 1].index / mStart - 1); mStart = curve[i - 1].index; mKey = k; }
  }
  monthly.set(mKey, idx / mStart - 1);
  const months = [...monthly].map(([month, ret]) => ({ month, ret }));
  const years = (new Date(equity.at(-1).date) - new Date(equity[0].date)) / (365.25 * 864e5);
  const mr = months.map((m) => m.ret), mean = mr.reduce((s, x) => s + x, 0) / (mr.length || 1);
  const vol = Math.sqrt(mr.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, mr.length - 1)) * Math.sqrt(12);
  const sorted = [...months].sort((a, b) => b.ret - a.ret);
  return { curve, months, twr: idx - 1, cagr: years > .9 ? idx ** (1 / years) - 1 : null, maxDD: Math.min(...curve.map((c) => c.dd)), vol,
    best: sorted[0], worst: sorted.at(-1), positiveMonths: mr.filter((x) => x > 0).length, years };
}

const mode = (xs) => { const c = {}; let best = null; for (const x of xs) { c[x] = (c[x] || 0) + 1; if (!best || c[x] > c[best]) best = x; } return best; };
const fmtPct = (x) => `${Math.round(x * 100)}%`;
