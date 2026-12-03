# BOTNEXA Deriv trading workspace

BOTNEXA is an independent third-party Deriv trading automation platform. The public landing page is served at `/`; the trading workspace remains available at `/workspace`. The workspace includes live public market data, Deriv account tools, and an embedded React Bot Builder. The Bot Builder uses the existing VISION server-side Deriv session; the long-lived access token stays on the server, and the browser receives only short-lived WebSocket connection URLs.

## Run locally

```powershell
npm install
Copy-Item .env.example .env
npm run bot-builder:install
npm run bot-builder:build
npm run dev
```

Open `http://localhost:3005/` for the landing page or `http://localhost:3005/workspace` for the trading workspace. Without OAuth credentials, the workspace still offers public market data and API-token sign-in when a secure `SESSION_SECRET` is configured.
Log in and Sign Up open branded VISION pages before continuing to Deriv OAuth; Sign Up uses Deriv's registration prompt. After authorization, the callback returns the user to the VISION workspace. Identity verification is completed in the client's Deriv account: VISION does not collect KYC details or documents. The old KYC URL redirects to Deriv's account dashboard. VISION does not collect Deriv passwords. The workspace Log out control disconnects the Deriv session. The Light/Night toggle remembers the workspace theme in this browser.

## Configure Deriv OAuth

1. Register an OAuth application in the Deriv developer dashboard and use its **OAuth Client ID** (not the public WebSocket `DERIV_APP_ID`).
2. Register the VISION callback URL: `http://localhost:3005/api/deriv/oauth/callback`. It must match `DERIV_REDIRECT_URI` exactly. The Bot Builder uses this same login and does not need a separate OAuth callback.
3. In your local `.env`, set `DERIV_CLIENT_ID` to the registered client ID and `SESSION_SECRET` to a unique random value of at least 48 characters.
4. Restart the server and click **Log in**; after authorization, Deriv returns to the callback and VISION redirects to `http://localhost:3005/workspace?deriv=connected`.

Replace the example `DERIV_CLIENT_ID`; the server now rejects empty and template-placeholder IDs before redirecting to Deriv. The local `.env` file is git-ignored. Do not commit credentials or tokens. The VISION workspace PKCE flow uses `client_id` and does not send a `client_secret`; its OAuth tokens remain server-side in memory. The React Bot Builder reuses that session through the same-origin server bridge and receives only a short-lived WebSocket URL.

The workspace also accepts a Deriv Personal Access Token through **Use API token**. The server validates it with Deriv using the configured `DERIV_APP_ID`, requires access to a demo Options account, and keeps it only in server memory for up to eight hours. The embedded Bot Builder shares that server session and remains demo-only for API-token logins. Use read and trade permissions for the demo Options tools. Rejection messages distinguish invalid permissions/app configuration from a valid token without a demo Options account; only network or upstream-server failures show the retry message. The browser clears the form after submission; the token is not stored in browser storage, returned in API responses, or written to logs. `SESSION_SECRET` must be at least 48 characters for either login method. Never paste passwords or tokens into support messages or source code.

To deploy, use HTTPS and register the exact production callback URL. Set `NODE_ENV=production`, `COOKIE_SECURE=true`, and configure `DERIV_REDIRECT_URI`, `FRONTEND_URL`, and a strong `SESSION_SECRET`. The in-memory session store and process-local rate limiter are for local integration testing only; production requires persistent encrypted token storage, durable sessions, distributed rate limiting, CSRF protections, monitoring, and a security review.

## Build the React Bot Builder

The supplied React app is built separately and embedded in VISION's Bot Builder tab. Its same-origin server bridge reuses the VISION login; no separate Bot Builder OAuth callback or client-side Deriv token is used. Use Node 22.x or 24.x to build it:

```powershell
npm run bot-builder:install
npm run bot-builder:build
```

The build output is generated in `bot-builder/`; rebuild after changing source. On localhost, the Bot Builder uses Deriv's production API endpoints because the staging public WebSocket rejects local connections. Use demo accounts for testing; live accounts can place real trades.

## Safety and scope

The Bot Builder tab embeds the supplied Deriv React/Blockly application without leaving VISION, and its session stays open while switching between workspace tools. It supports demo and live accounts when signed in with Deriv OAuth. Selecting a live account allows bots to place real-money trades; use demo accounts for testing and review the strategy and risk parameters before running. The app’s account and product eligibility rules still apply. The Analysis Tool remains separate from the builder and does not configure bot rules.

The Analysis Tool streams Deriv public tick history and live updates for a selected market and 100, 500, or 1,000-tick sample. It displays last-digit frequency, Over/Under and Matches/Differs distributions, Even/Odd counts, and Rise/Fall movement. These measurements describe past data and are not trading signals.

The Dashboard, Bot Builder, and Charts workspace tabs now display their corresponding React Bot Builder views inside one persistent embedded app. Switching these tabs changes the builder's internal view without leaving VISION; its session and workspace state remain shared. The previous VISION dashboard and standalone chart panel have been removed. The embedded Bot Builder uses the server bridge and only receives a short-lived WebSocket URL. Do not collect Deriv passwords or expose personal access tokens to browser JavaScript.

Trading View displays public ticks for the Volatility 10–100 and 1-second Volatility 10–100 synthetic indices using Deriv's no-auth public WebSocket endpoint (`wss://api.derivws.com/trading/v1/options/ws/public`). The public feed sends a keepalive ping every 45 seconds and retries dropped connections with exponential backoff. Manual Trader loads recent tick history and streams new ticks from the same public endpoint, showing recent price movement and a live digit-frequency distribution. Only the four ranked digits are colored: green for most frequent, blue for second most frequent, yellow for second least frequent, and red for least frequent; all other digits remain neutral. Tied frequencies are resolved by digit order so exactly four digits are colored. Frequencies and movement are historical descriptions, not forecasts. These public feeds do not expose private account information. Manual Trader also supports user-confirmed Digit Over/Under contracts on the listed synthetic indices, with 1–10 tick durations and a 10,000 account-currency-unit stake cap per order. Authenticated account requests use Deriv's REST account and one-time WebSocket URL endpoints. Manual Trader remains demo-only. The replaced VISION demo bot engine is no longer loaded; the React Bot Builder uses the template's bot runtime and account rules. Live trades can lose real funds, including the full stake. The site does not accept deposits or withdrawals or provide account management. Review Deriv's current OAuth requirements and applicable regulatory requirements before onboarding users.

The Bot Builder dashboard provides its import, saved-strategy, and quick-start tools; the Risk Disclaimer remains available from the workspace toolbar. The Free Bot Store currently contains only `assets/bots/free-dbots/1% bot.xml`; its name is not a return claim, and the file is not loaded automatically. The Risk Calculator provides an editable expected-value illustration, not a forecast or financial advice. Trading View shows the ten public synthetic-index streams and movement/range over the latest 80 received ticks.

The VISION public market data feed does not use `DERIV_APP_ID`. The server uses it to validate API-token logins and broker the Bot Builder's authenticated account requests; Deriv access tokens remain server-side.
