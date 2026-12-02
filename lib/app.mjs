// Portfolio X-Ray request handler: SnapTrade sign-in (OAuth 2.0 + PKCE), the portfolio API, and (locally) static files.
// Stateless, so it runs the same on a long-lived Node server and on serverless hosts (Vercel):
// the sign-in attempt and the tokens live in AES-256-GCM encrypted, HttpOnly cookies that only this server can open.
import { readFileSync, existsSync } from 'node:fs';
import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { extname, join, normalize } from 'node:path';
import { Snaptrade, SnaptradeAuth, SnaptradeOAuth } from 'snaptrade-typescript-sdk';
import { buildXray } from './xray.mjs';
import { demoRaw } from './demo.mjs';

const env = (k) => process.env[k];
const PUB = new URL('../public/', import.meta.url).pathname;
const TTL = 12 * 3600, ATTEMPT_TTL = 600;

// The cookie key comes from SESSION_SECRET. Without one (local dev) a random key is used, so a restart signs everyone out.
let KEY = null;
const key = () => KEY ||= env('SESSION_SECRET') ? createHash('sha256').update(env('SESSION_SECRET')).digest() : randomBytes(32);
const seal = (o) => { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(), iv); const b = Buffer.concat([c.update(JSON.stringify(o)), c.final()]); return Buffer.concat([iv, c.getAuthTag(), b]).toString('base64url'); };
const unseal = (s) => { try { const b = Buffer.from(s, 'base64url'), d = createDecipheriv('aes-256-gcm', key(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()])); } catch { return null; } };

const base = (req) => (env('BASE_URL') || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers['x-forwarded-host'] || req.headers.host}`).replace(/\/$/, '');
let oauthFor = null;
function oauth(req) {
  if (!env('SNAPTRADE_OAUTH_CLIENT_ID') || !env('SNAPTRADE_OAUTH_CLIENT_SECRET')) return null;
  const redirectUri = `${base(req)}/oauth/snaptrade/callback`;
  if (oauthFor?.redirectUri !== redirectUri) oauthFor = { redirectUri, o: new SnaptradeOAuth({ clientId: env('SNAPTRADE_OAUTH_CLIENT_ID'), clientSecret: env('SNAPTRADE_OAUTH_CLIENT_SECRET'), redirectUri }) };
  return oauthFor.o;
}

// --- cookies ---
const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
function setCookie(res, req, name, value, maxAge, readable = false) {
  const secure = base(req).startsWith('https://') ? '; Secure' : '';
  const prev = res.getHeader('Set-Cookie') || [];
  res.setHeader('Set-Cookie', [...[].concat(prev), `${name}=${value}; Path=/;${readable ? '' : ' HttpOnly;'} SameSite=Lax; Max-Age=${maxAge}${secure}`]);
}
const readTokens = (req) => unseal(cookies(req).xr_s || '') || null;
const saveTokens = (res, req, t, prev = {}) => { setCookie(res, req, 'xr_s', seal({ a: t.accessToken, r: t.refreshToken || prev.r, exp: Date.now() + (t.expiresIn || 3600) * 1000 - 60e3 }), TTL); setCookie(res, req, 'xr_in', '1', TTL, true); };
const signOut = (res, req) => { setCookie(res, req, 'xr_s', '', 0); setCookie(res, req, 'xr_in', '', 0, true); };

// --- reading the portfolio ---
async function loadRaw(req, res, tok) {
  let t = tok;
  const refresh = async () => {   // refresh tokens rotate: save the new pair before using it
    try { const n = await oauth(req).refreshToken({ refreshToken: t.r }); saveTokens(res, req, n, t); t = { a: n.accessToken, r: n.refreshToken || t.r }; }
    catch (e) { signOut(res, req); const err = new Error('please sign in again'); err.status = 401; throw err; }
  };
  if (t.exp < Date.now() && t.r) await refresh();
  const client = () => new Snaptrade({ auth: SnaptradeAuth.oauth({ accessToken: t.a }) });
  let retried = false;
  const call = async (fn) => {   // on a 401, refresh once and retry once
    try { return await fn(client()); }
    catch (e) { const st = e?.status ?? e?.response?.status; if (st !== 401 || retried || !t.r) throw e; retried = true; await refresh(); return fn(client()); }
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
const json = (res, code, o) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(o)); };
const go = (res, to) => { res.statusCode = 302; res.setHeader('location', to); res.setHeader('cache-control', 'no-store'); res.end(); };
let demoCache = null;

export async function handle(req, res) {
  const url = new URL(req.url, 'http://x'), p = url.pathname;
  res.setHeader('x-content-type-options', 'nosniff'); res.setHeader('referrer-policy', 'same-origin');
  try {
    if (p === '/api/demo') return json(res, 200, demoCache ||= buildXray(demoRaw()));
    if (p === '/healthz') return json(res, 200, { ok: true });
    const o = oauth(req), tok = readTokens(req);
    if (p === '/api/me') { if (!tok && cookies(req).xr_in) setCookie(res, req, 'xr_in', '', 0, true); return json(res, 200, { signedIn: !!tok, signInAvailable: !!o }); }
    if (p === '/api/portfolio') {
      if (!tok) return json(res, 401, { error: 'not signed in' });
      try { return json(res, 200, buildXray(await loadRaw(req, res, tok))); }
      catch (e) { const st = e?.status ?? e?.response?.status; console.error('portfolio', st || '', String(e?.message || e).slice(0, 200)); return json(res, st === 401 ? 401 : 502, { error: st === 401 ? 'please sign in again' : 'SnapTrade did not answer, try again' }); }
    }
    if (p === '/login') {
      if (!o) return go(res, '/?error=signin-off');
      const flow = await o.createAuthorizationUrl({ scope: 'read' });
      setCookie(res, req, 'xr_a', seal({ state: flow.state, verifier: flow.codeVerifier, at: Date.now() }), ATTEMPT_TTL);
      return go(res, flow.url);
    }
    if (p === '/oauth/snaptrade/callback') {
      const a = unseal(cookies(req).xr_a || ''); setCookie(res, req, 'xr_a', '', 0);   // one use only, valid 10 minutes
      if (!a || a.state !== url.searchParams.get('state') || Date.now() - a.at > ATTEMPT_TTL * 1000) return go(res, '/?error=expired');
      if (url.searchParams.has('error') || !url.searchParams.get('code')) return go(res, '/?error=denied');
      saveTokens(res, req, await o.exchangeCode({ code: url.searchParams.get('code'), codeVerifier: a.verifier }));
      return go(res, '/#me');
    }
    if (p === '/logout' && req.method === 'POST') {
      if (tok && o) await o.revokeToken({ token: tok.r || tok.a, tokenTypeHint: tok.r ? 'refresh_token' : 'access_token' }).catch(() => {});
      signOut(res, req); return json(res, 200, { ok: true });
    }
    // static files (Vercel serves public/ itself; this is for running locally)
    const file = normalize(join(PUB, p === '/' ? 'index.html' : decodeURIComponent(p)));
    if (file.startsWith(PUB) && existsSync(file) && !file.endsWith('/')) {
      res.statusCode = 200; res.setHeader('content-type', TYPES[extname(file)] || 'application/octet-stream');
      res.setHeader('cache-control', /fonts\//.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache'); return res.end(readFileSync(file));
    }
    res.statusCode = 404; res.setHeader('content-type', 'text/plain'); res.end('Not found');
  } catch (e) { console.error(p, String(e?.message || e).slice(0, 200)); if (!res.headersSent) json(res, 500, { error: 'something went wrong' }); }
}
