// Portfolio X-Ray: a small server that signs you in with SnapTrade (OAuth 2.0 + PKCE), reads your accounts,
// and serves one page that draws them. Tokens never reach the browser.
//   SNAPTRADE_OAUTH_CLIENT_ID=... SNAPTRADE_OAUTH_CLIENT_SECRET=... BASE_URL=http://127.0.0.1:3030 node server.mjs
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { extname, join, normalize } from 'node:path';
import { Snaptrade, SnaptradeAuth, SnaptradeOAuth } from 'snaptrade-typescript-sdk';
import { buildXray } from './lib/xray.mjs';
import { demoRaw } from './lib/demo.mjs';

// .env next to the app (optional); real environment variables win
for (const f of [new URL('.env', import.meta.url).pathname, process.env.ENV_FILE].filter(Boolean)) if (existsSync(f))
  for (const l of readFileSync(f, 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }

const PORT = +process.env.PORT || 3030;
const BASE = (process.env.BASE_URL || `http://127.0.0.1:${PORT}`).replace(/\/$/, '');
const SECURE = BASE.startsWith('https://');
const CLIENT_ID = process.env.SNAPTRADE_OAUTH_CLIENT_ID, SECRET = process.env.SNAPTRADE_OAUTH_CLIENT_SECRET;
const oauth = CLIENT_ID && SECRET ? new SnaptradeOAuth({ clientId: CLIENT_ID, clientSecret: SECRET, redirectUri: `${BASE}/oauth/snaptrade/callback` }) : null;
if (!oauth) console.warn('No SNAPTRADE_OAUTH_CLIENT_ID / SECRET: sign-in is off, the demo still works.');

// --- sessions: in memory, tokens encrypted with a per-process key (a restart signs everyone out, by design) ---
const KEY = randomBytes(32), sessions = new Map(), TTL = 12 * 3600e3;
const seal = (o) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', KEY, iv); const b = Buffer.concat([c.update(JSON.stringify(o)), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64'); };
const open = (s) => { const b = Buffer.from(s, 'base64'), d = createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()])); };
setInterval(() => { const now = Date.now(); for (const [k, s] of sessions) if (s.seen + TTL < now) sessions.delete(k); }, 600e3).unref();

function session(req, res) {
  const id = /(?:^|;\s*)xr=([\w-]{43})/.exec(req.headers.cookie || '')?.[1];
  if (id && sessions.has(id)) { const s = sessions.get(id); s.seen = Date.now(); return s; }
  const nid = randomBytes(32).toString('base64url'), s = { id: nid, seen: Date.now() }; sessions.set(nid, s);
  res.setHeader('Set-Cookie', `xr=${nid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${TTL / 1000}${SECURE ? '; Secure' : ''}`);
  return s;
}

async function saveTokens(s, t) { s.tokens = seal({ a: t.accessToken, r: t.refreshToken, exp: Date.now() + (t.expiresIn || 3600) * 1000 - 60e3 }); }
async function accessToken(s, force = false) {   // one refresh at a time per session; refresh tokens rotate
  if (!s.tokens) return null;
  const t = open(s.tokens); if (!force && t.exp > Date.now()) return t.a;
  s.refreshing ||= (async () => {
    try { const n = await oauth.refreshToken({ refreshToken: t.r }); await saveTokens(s, { ...n, refreshToken: n.refreshToken || t.r }); }
    catch (e) { if (/invalid_grant|40[01]/.test(String(e?.message || e?.status))) delete s.tokens; throw e; }
    finally { s.refreshing = null; }
  })();
  await s.refreshing; return s.tokens ? open(s.tokens).a : null;
}

// --- reading the portfolio ---
async function loadRaw(s) {
  const call = async (fn) => {               // on 401, refresh once and retry once
    try { return await fn(new Snaptrade({ auth: SnaptradeAuth.oauth({ accessToken: await accessToken(s) }) })); }
    catch (e) { if (e?.status !== 401 && e?.response?.status !== 401) throw e; return fn(new Snaptrade({ auth: SnaptradeAuth.oauth({ accessToken: await accessToken(s, true) }) })); }
  };
  const all = (await call((st) => st.accountInformation.listAllUserAccounts())).data;
  const list = (Array.isArray(all) ? all : all?.results || []).filter((a) => !a.kind || a.kind === 'investment');
  const accounts = list.map((a) => ({ id: a.id, name: a.name || a.number || 'Account', institution: a.institution_name, total: +(a.balance?.total?.amount ?? 0), currency: a.balance?.total?.currency || 'USD' }));
  const positions = {}, activities = {}, history = {};
  const since = new Date(Date.now() - 5 * 365 * 864e5).toISOString().slice(0, 10);
  await Promise.all(accounts.map(async (a) => {
    const [p, h] = await Promise.all([
      call((st) => st.accountInformation.getAllAccountPositions({ accountId: a.id })).then((r) => r.data).catch(() => []),
      call((st) => st.accountInformation.getAccountBalanceHistory({ accountId: a.id })).then((r) => r.data?.history || []).catch(() => []),  // beta add-on; may be off
    ]);
    positions[a.id] = Array.isArray(p) ? p : p?.results || [];
    history[a.id] = h;
    const acts = []; for (let offset = 0; offset < 20000; offset += 1000) {
      const r = (await call((st) => st.accountInformation.getAccountActivities({ accountId: a.id, startDate: since, offset, limit: 1000 }))).data;
      const rows = r?.data || (Array.isArray(r) ? r : []); acts.push(...rows);
      if (rows.length < 1000 || (r?.pagination?.total ?? 0) <= offset + rows.length) break;
    }
    activities[a.id] = acts;
  }));
  return { accounts, positions, activities, history };
}

// --- http ---
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const PUB = new URL('public/', import.meta.url).pathname;
const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
const go = (res, to) => { res.writeHead(302, { location: to, 'cache-control': 'no-store' }); res.end(); };
let demoCache = null;

createServer(async (req, res) => {
  const url = new URL(req.url, BASE), p = url.pathname;
  res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'same-origin');
  try {
    if (p === '/api/demo') return json(res, 200, demoCache ||= buildXray(demoRaw()));
    if (p === '/healthz') return json(res, 200, { ok: true });
    const s = session(req, res);
    if (p === '/api/me') return json(res, 200, { signedIn: !!s.tokens, signInAvailable: !!oauth });
    if (p === '/api/portfolio') {
      if (!s.tokens) return json(res, 401, { error: 'not signed in' });
      try { return json(res, 200, buildXray(await loadRaw(s))); }
      catch (e) { console.error('portfolio', e?.status || e?.response?.status || '', String(e?.message || e).slice(0, 200)); return json(res, s.tokens ? 502 : 401, { error: s.tokens ? 'SnapTrade did not answer, try again' : 'please sign in again' }); }
    }
    if (p === '/login') {
      if (!oauth) return go(res, '/?error=signin-off');
      const flow = await oauth.createAuthorizationUrl({ scope: 'read' });
      s.attempt = { state: flow.state, verifier: flow.codeVerifier, at: Date.now() }; return go(res, flow.url);
    }
    if (p === '/oauth/snaptrade/callback') {
      const a = s.attempt; delete s.attempt;   // one use only, valid 10 minutes
      if (!a || a.state !== url.searchParams.get('state') || Date.now() - a.at > 600e3) return go(res, '/?error=expired');
      if (url.searchParams.has('error') || !url.searchParams.get('code')) return go(res, '/?error=denied');
      await saveTokens(s, await oauth.exchangeCode({ code: url.searchParams.get('code'), codeVerifier: a.verifier }));
      return go(res, '/#me');
    }
    if (p === '/logout' && req.method === 'POST') {
      if (s.tokens) { const t = open(s.tokens); await oauth?.revokeToken({ token: t.r || t.a, tokenTypeHint: t.r ? 'refresh_token' : 'access_token' }).catch(() => {}); }
      sessions.delete(s.id); return json(res, 200, { ok: true });
    }
    const file = normalize(join(PUB, p === '/' ? 'index.html' : p));
    if (file.startsWith(PUB) && existsSync(file) && !file.endsWith('/')) {
      res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream', 'cache-control': /fonts\//.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache' });
      return res.end(readFileSync(file));
    }
    res.writeHead(404, { 'content-type': 'text/plain' }); res.end('Not found');
  } catch (e) { console.error(p, String(e?.message || e).slice(0, 200)); if (!res.headersSent) json(res, 500, { error: 'something went wrong' }); }
}).listen(PORT, process.env.HOST || '127.0.0.1', () => console.log(`Portfolio X-Ray on ${BASE} (sign-in ${oauth ? 'on' : 'off'})`));
