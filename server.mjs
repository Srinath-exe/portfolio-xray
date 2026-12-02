// Run Portfolio X-Ray locally: node server.mjs  (reads .env next to this file; real environment variables win)
//   SNAPTRADE_OAUTH_CLIENT_ID=... SNAPTRADE_OAUTH_CLIENT_SECRET=... BASE_URL=http://localhost:3030 [SESSION_SECRET=...]
// On Vercel, api/index.mjs serves the same handler.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';

for (const f of [new URL('.env', import.meta.url).pathname, process.env.ENV_FILE].filter(Boolean)) if (existsSync(f))
  for (const l of readFileSync(f, 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/); if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }

const { handle } = await import('./lib/app.mjs');
const PORT = +process.env.PORT || 3030;
createServer(handle).listen(PORT, process.env.HOST || '127.0.0.1', () =>
  console.log(`Portfolio X-Ray on ${process.env.BASE_URL || 'http://localhost:' + PORT} (sign-in ${process.env.SNAPTRADE_OAUTH_CLIENT_ID && process.env.SNAPTRADE_OAUTH_CLIENT_SECRET ? 'on' : 'off'})`));
