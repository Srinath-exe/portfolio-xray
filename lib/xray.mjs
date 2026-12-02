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
    const h = hold.get(t) || { ticker: t, name: nameOf(p), units: 0, value: 0, cost: 0, price, accounts: [] };
    h.units += units; h.value += units * price; h.cost += units * (avg || price); h.price = price;
    if (!h.accounts.includes(a.name)) h.accounts.push(a.name);
    hold.set(t, h);
  }
  const holdings = [...hold.values()].map((h) => ({ ...h, pnl: h.value - h.cost, ret: h.cost ? h.value / h.cost - 1 : 0 }))
    .sort((a, b) => b.value - a.value);
  const invested = holdings.reduce((s, h) => s + h.value, 0);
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
  const lots = new Map(), contrib = new Map(); let sells = 0, wins = 0, fees = 0, dividends = 0;
  const C = (t) => contrib.get(t) || contrib.set(t, { ticker: t, realised: 0, open: 0, dividends: 0, fees: 0 }).get(t);
  for (const x of acts) {
    if (x.fee) { fees += x.fee; if (x.ticker) C(x.ticker).fees += x.fee; }
    if (!x.ticker) { if (x.type === 'FEE') fees += Math.abs(x.amount); continue; }
    if (x.type === 'BUY') { (lots.get(x.ticker) || lots.set(x.ticker, []).get(x.ticker)).push({ units: x.units, price: x.price }); }
    else if (x.type === 'SELL') {
      let left = x.units, gain = 0; const q = lots.get(x.ticker) || [];
      while (left > 1e-9 && q.length) { const l = q[0], u = Math.min(left, l.units); gain += u * (x.price - l.price); l.units -= u; left -= u; if (l.units <= 1e-9) q.shift(); }
      if (left < x.units - 1e-9) { C(x.ticker).realised += gain; sells++; if (gain > 0) wins++; } // sells with no known buy are skipped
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
    sells, wins, asOf: new Date().toISOString() };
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

const mode = (xs) => { const c = {}; let best = null; for (const x of xs) { c[x] = (c[x] || 0) + 1; if (!best || c[x] > c[best]) best = x; } return best; };
const fmtPct = (x) => `${Math.round(x * 100)}%`;
