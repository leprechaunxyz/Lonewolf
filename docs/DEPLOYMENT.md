# Deployment and operator setup

## Target topology
- Cloudflare Worker: dashboard and authenticated API.
- Cloudflare D1: trader, position, event, audit, and sweep records.
- Helius: historical parsed wallet activity; API key stored only as a Worker secret.
- Later: Helius webhook/stream ingestion, paper execution service, and an independently reviewed signing provider.

## Current security behavior
- Dashboard is served by the Worker.
- All API routes except `/api/health` require a bearer token.
- If `ADMIN_TOKEN` is missing, protected API routes fail closed with HTTP 503.
- The dashboard stores the token in sessionStorage only and provides a lock button.
- Live execution is hard-coded unavailable. There is no signer or transaction submission route.
- The emergency stop and resume actions are auditable; resume does not enable live trading.

## Provisioned Cloudflare resources (2026-12-08)
- D1 database: `lonewolf-db`
- D1 database ID: `4807a3f1-9a88-4a5b-90bd-b2f1f53c8c1c`
- Worker: `lonewolf-operator`
- Worker URL: https://lonewolf-operator.leprechaunxyz.workers.dev
- Migrations `0001_initial.sql` and `0002_ingestion_and_paper.sql` have been applied to this D1 database.
- Worker is deployed with D1 binding `DB` and SQLite-backed Durable Object namespace `LoneWolfEngine` bound as `ENGINE`.
- The Durable Object runs bounded observe-mode wallet ingestion on a 15-minute alarm after the operator starts it from the dashboard.
- Worker has no `ADMIN_TOKEN` secret yet. All protected API routes fail closed with HTTP 503 until you set one.

## One required operator action
In Cloudflare Dashboard:
1. Open Workers & Pages → `lonewolf-operator` → Settings → Variables and Secrets.
2. Add a secret named `ADMIN_TOKEN`.
3. Generate a long random value (at least 32 random bytes), save it in your password manager, and never put it in GitHub or browser source.
4. Redeploy if Cloudflare asks you to.

Then open the Worker URL and sign in with that token. The dashboard stores it only in the current browser session.

## Remaining provider configuration
Set `HELIUS_API_KEY` as a Worker secret after creating a Helius account/API key. Optionally set `JUPITER_API_KEY` as a Worker secret for higher Jupiter Price API rate limits; keyless price access is only suitable for low-rate prototyping. The backfill uses Jupiter prices to convert SOL network fees into USDC/USDT quote assets when both prices are available. Do not add the Helius key to GitHub or chat.

## Security
Keep the Worker protected by its operator token and preferably Cloudflare Access before sharing the URL. Do not enable live execution; no live signer or transaction submission exists.

## Not production-ready
This dashboard/API is an operator shell and persistence foundation. It does not yet ingest real wallet activity, value positions, run a paper portfolio, or place trades. Do not fund a trading wallet or enable live trading on the basis of this release.


## First operator setup
1. Open the Worker URL. The public login screen calls `GET /api/health` and shows whether `ADMIN_TOKEN`, `HELIUS_API_KEY`, D1, and the Durable Object binding are present. It never reveals secret values.
2. In Cloudflare Worker Settings → Variables and Secrets, add `ADMIN_TOKEN` as a long random secret and `HELIUS_API_KEY` from the Helius dashboard.
3. Reload the Worker URL and sign in with the admin token.
4. Add source wallet addresses to the watchlist. The ingestion engine only processes addresses explicitly added to this list.
5. Start historical backfill and wait for a complete wallet-history window before trusting reconstructed positions or quote-specific performance. Parser errors mark the wallet history incomplete and block its PnL.
6. Configure the base quote, candidate qualification, scoring weights, exposure limits, and loss limits in the dashboard. All settings are unset until explicitly entered; five scoring weights must total 1.

The console remains observe-only. Paper mode is blocked until paper execution is integrated; live trading and profit withdrawals are not available yet. The 15-minute Durable Object alarm is an ingestion/reconstruction cadence, not a low-latency copy-trading execution guarantee.
