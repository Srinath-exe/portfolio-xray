# Portfolio X-Ray

See your whole portfolio at once. Sign in with SnapTrade and X-Ray shows:

- **Real gain after deposits.** Most apps show "your account is up 40%" when half of that was money you added. X-Ray separates what you put in from what it became.
- **What you hold:** a heatmap across all your brokerages. Size is value, colour is return.
- **Who made you money:** per stock, realised (FIFO) plus still-held gains, plus dividends, minus fees.
- **Replay:** drag through time and watch your holdings rebuild themselves from your trades.
- **Honest notes:** plain warnings, such as "only 4 closed sells: too few to judge a win rate" or "one stock made 57% of your gains".

There is a demo with made-up data at `/#demo`, so it can be tried without connecting a brokerage.

## Run it

```sh
npm install
SNAPTRADE_OAUTH_CLIENT_ID=... SNAPTRADE_OAUTH_CLIENT_SECRET=... BASE_URL=http://127.0.0.1:3030 npm start
```

The OAuth app's redirect URI must be `<BASE_URL>/oauth/snaptrade/callback`. The variables can also go in a `.env` file next to `server.mjs`. Without them the demo still works and sign-in is turned off.

## How it is built

- `server.mjs`: plain Node `http`, with no framework. It handles OAuth (authorization code + PKCE through the SnapTrade SDK helpers), sessions and the API.
- `lib/xray.mjs`: pure functions that turn SnapTrade's accounts, positions, transactions and value history into everything the page draws.
- `lib/demo.mjs`: a seeded fake portfolio in SnapTrade's own response shapes, run through the same code.
- `public/`: one page and hand-written SVG charts and treemaps, with no chart library.

## Decisions

- **Tokens never reach the browser.** The session cookie is a random ID. Access and refresh tokens live server-side, AES-GCM encrypted with a per-process key, so a restart signs everyone out instead of leaving tokens on disk. Sign-out revokes the grant.
- **OAuth state is one-use and short-lived** (10 minutes). Callback errors are checked only after the state matches.
- **Refresh is single-flight per session.** SnapTrade rotates refresh tokens, so two parallel refreshes would invalidate each other. A 401 triggers one refresh and one retry, never a loop.
- **Scope is `read` only.** X-Ray never asks for trading permission.
- **Real gain = current value − (deposits − withdrawals)**, from the `CONTRIBUTION` / `WITHDRAWAL` transactions. With no deposit history, it says so instead of guessing.
- **Value over time** uses SnapTrade's balance-history endpoint (beta, one-year lookback, an opt-in add-on). When it is off, the chart falls back to the deposits line and a note explains why.
- **The replay is rebuilt backwards from today's positions**, so it stays right even when the transaction history does not reach back to the first buy. SnapTrade does not provide past prices, so each month is valued at the last price you traded at. The page says so.
- **Sells with no known buy are left out of the win rate** rather than counted as 100% gains.

Not investment advice.
