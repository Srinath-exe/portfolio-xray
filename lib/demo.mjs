// A made-up but realistic portfolio in SnapTrade's own shapes, so reviewers can try the app without a brokerage.
// Seeded, so the demo looks the same on every load.

export function demoRaw() {
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const start = new Date(Date.UTC(2024, 11, 2)), today = new Date(), days = Math.floor((today - start) / 864e5);
  const tickers = { NVDA: [118, .0012, .03], AAPL: [239, .0004, .015], MSFT: [423, .0003, .014], SPY: [603, .0004, .009],
    TSLA: [352, -.0003, .036], AMZN: [213, .0005, .02], KO: [62, .0002, .009], PLTR: [66, .0018, .04] };
  const px = {}; for (const [t, [p0, drift, vol]] of Object.entries(tickers)) {   // daily price paths
    const path = [p0]; for (let d = 1; d <= days; d++) path.push(Math.max(1, path[d - 1] * (1 + drift + vol * (rnd() * 2 - 1) * 0.9))); px[t] = path;
  }
  const date = (d) => new Date(start.getTime() + d * 864e5).toISOString().slice(0, 10);
  const acts = { brk: [], ira: [] }, units = { brk: {}, ira: {} }, cash = { brk: 0, ira: 0 }, cost = { brk: {}, ira: {} };
  const add = (a, x) => acts[a].push({ id: `${a}-${acts[a].length}`, currency: { code: 'USD' }, ...x });
  const buy = (a, t, d, dollars) => { const p = px[t][d], u = Math.floor(dollars / p * 100) / 100; if (u <= 0 || cash[a] < u * p) return;
    cash[a] -= u * p + 1; units[a][t] = (units[a][t] || 0) + u; cost[a][t] = (cost[a][t] || 0) + u * p;
    add(a, { type: 'BUY', trade_date: date(d), symbol: { symbol: t, description: t }, units: u, price: +p.toFixed(2), amount: -(u * p).toFixed(2), fee: 1 }); };
  const sell = (a, t, d, frac) => { const p = px[t][d], u = Math.floor((units[a][t] || 0) * frac * 100) / 100; if (u <= 0) return;
    cash[a] += u * p - 1; cost[a][t] *= 1 - u / units[a][t]; units[a][t] -= u;
    add(a, { type: 'SELL', trade_date: date(d), symbol: { symbol: t, description: t }, units: -u, price: +p.toFixed(2), amount: +(u * p).toFixed(2), fee: 1 }); };
  const dep = (a, d, amt) => { cash[a] += amt; add(a, { type: 'CONTRIBUTION', trade_date: date(d), amount: amt }); };

  dep('brk', 0, 15000); dep('ira', 3, 7000);
  for (let d = 0; d <= days; d++) {
    if (d % 30 === 14) dep('brk', d, 1000);
    if (d === 5) { buy('brk', 'NVDA', d, 4000); buy('brk', 'AAPL', d, 3000); buy('brk', 'TSLA', d, 2500); buy('brk', 'PLTR', d, 1500); }
    if (d === 8) { buy('ira', 'SPY', d, 4000); buy('ira', 'MSFT', d, 2000); buy('ira', 'KO', d, 900); }
    if (d > 20 && d % 30 === 16) buy('brk', ['NVDA', 'AMZN', 'AAPL', 'SPY'][Math.floor(d / 30) % 4], d, 900);
    if (d > 50 && d % 37 === 20) { const t = ['NVDA', 'AAPL', 'AMZN', 'PLTR', 'SPY', 'MSFT'][Math.floor(d / 37) % 6]; sell(t === 'SPY' || t === 'MSFT' ? 'ira' : 'brk', t, d, .15 + rnd() * .2); }
    if (d > 50 && d % 37 === 27) buy(rnd() > .5 ? 'brk' : 'ira', ['MSFT', 'KO', 'PLTR', 'AMZN', 'SPY'][Math.floor(d / 37) % 5], d, 700 + rnd() * 900);
    if (d === 140) sell('brk', 'TSLA', d, .5);
    if (d === 210) sell('brk', 'PLTR', d, .3);
    if (d === 260) sell('brk', 'AAPL', d, .25);
    if (d === 300) { sell('brk', 'TSLA', d, 1); buy('brk', 'AMZN', d, 2000); }
    if (d % 91 === 45) for (const [a, t, y] of [['ira', 'KO', .03], ['ira', 'SPY', .013], ['brk', 'AAPL', .005], ['ira', 'MSFT', .008]])
      if (units[a][t]) { const amt = +(units[a][t] * px[t][d] * y / 4).toFixed(2); cash[a] += amt; add(a, { type: 'DIVIDEND', trade_date: date(d), symbol: { symbol: t }, amount: amt }); }
  }
  const value = (a, d) => cash[a] + Object.entries(units[a]).reduce((s, [t, u]) => s + u * px[t][d], 0);
  // value history: replay the account day by day (cheap: recompute from acts)
  const hist = { brk: [], ira: [] };
  for (const a of ['brk', 'ira']) {
    const u = {}; let c = 0, k = 0; const list = acts[a];
    for (let d = 0; d <= days; d++) {
      while (k < list.length && list[k].trade_date <= date(d)) { const x = list[k++]; const t = x.symbol?.symbol;
        if (x.type === 'BUY') { u[t] = (u[t] || 0) + x.units; c += x.amount - x.fee; } else if (x.type === 'SELL') { u[t] -= -x.units; c += x.amount - x.fee; } else c += x.amount; }
      if (d % 2 === 0 || d === days) hist[a].push({ date: date(d), total_value: (c + Object.entries(u).reduce((s, [t, n]) => s + n * px[t][d], 0)).toFixed(2) });
    }
  }
  const positions = (a) => Object.entries(units[a]).filter(([, u]) => u > .001).map(([t, u]) => ({ symbol: { symbol: { symbol: t, description: t } },
    units: +u.toFixed(4), price: +px[t][days].toFixed(2), average_purchase_price: +(cost[a][t] / u).toFixed(2), currency: { code: 'USD' } }));
  return {
    accounts: [{ id: 'brk', name: 'Brokerage', institution: 'Demo Broker', total: value('brk', days), currency: 'USD' },
               { id: 'ira', name: 'Roth IRA', institution: 'Demo Broker', total: value('ira', days), currency: 'USD' }],
    positions: { brk: positions('brk'), ira: positions('ira') }, activities: acts, history: hist,
  };
}
