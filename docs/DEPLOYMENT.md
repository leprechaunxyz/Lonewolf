# Deployment and operator setup

## Current deployed state — verified 9 December 2026

- Cloudflare D1 database: lonewolf-db
- D1 database ID: 4807a3f1-9a88-4a5b-90bd-b2f1f53c8c1c
- Worker script: lonewolf-operator
- Durable Object namespace: LoneWolfEngine
- The Worker was deployed earlier with an observe-only implementation. It is not synchronized with the current GitHub source, which includes the paper signal processor and disqualification exit processor.
- The account-level workers.dev subdomain leprechaunxyz exists, but the lonewolf-operator script's workers.dev route is disabled (enabled=false, previews_enabled=false). No custom Worker domain is attached. The dashboard is not publicly reachable at present.
- The protected API requires an ADMIN_TOKEN. The required Worker secrets are currently absent: ADMIN_TOKEN, HELIUS_API_KEY, JUPITER_API_KEY, and BIRDEYE_API_KEY. The deployment preflight checks only secret names/types and never reads or prints secret values.
- The existing DB D1 binding and ENGINE Durable Object namespace binding are present and match the expected production resources. Worker observability, persisted logs, and query-string redaction are enabled.
- Production configuration is observe-only: operating_mode=observe, trading_paused=1, and live_trading_enabled=0. No watchlist wallets, trader profiles, risk configuration, paper orders/fills, or profit sweeps have been seeded.
- Production D1 has no d1_migrations history table. Its schema was provisioned incrementally; do not run the full migration directory until the existing baseline is reconciled.

## Engineering update — 9 December 2026

- Added paper-only forced liquidation for positions belonging to traders disqualified by the three-loss or 50% profit-peak giveback rules. Exits use quote-only Jupiter pricing, simulated execution, durable idempotency, and capped exponential retry when a valid quote/fill cannot be produced.
- Added migration 0021_paper_disqualification_exits.sql.
- Applied migration 0021's additive table and index directly through the D1 API on 9 December 2026. Read-back verification confirmed paper_disqualification_exits and idx_paper_disqualification_exit_retry exist.
- This targeted schema update did not create a migration-history baseline and did not apply any other migration. Do not run the full migration directory until the existing D1 baseline is reconciled.
- The exit processor runs only in explicitly configured paper mode. It does not add signing, transaction submission, live liquidation, or withdrawals.

## Current source-code capabilities

The GitHub source contains:
- Helius historical ingestion, normalized source events, position reconstruction, trader qualification, and discovery.
- Quote-only Jupiter paper pricing.
- Birdeye hourly wallet inventory and historical price adapters for event-time source-equity estimation.
- Jupiter + Birdeye token-safety checks.
- Persistent paper execution with replay, reconciliation, and idempotency.
- Portfolio-wide risk gating, a global stop, and a source-event-to-paper-order processor.
- A Durable Object code path that invokes paper processing only when the operator explicitly selects paper mode.
- Paper-only disqualification exits for remaining copied positions, with durable retry state and operator visibility.

GitHub Actions runs dependency audit, typecheck, Worker compilation, and unit tests. npm run build:worker emits the multi-module Worker bundle under dist/worker-build/; the main module is worker/index.js, with imported modules preserved in their relative directories. CI publishes this compiled bundle as the lonewolf-worker-build artifact. This does not prove that the latest source has been deployed or that production bindings, provider secrets, and alarms work end-to-end.

## Security behavior

- Live execution is hard-coded unavailable. There is no live signer or transaction-submission route.
- Paper execution has no wallet, signer, or transaction-broadcast capability.
- All API routes except /api/health require a bearer token.
- If ADMIN_TOKEN is missing, protected API routes must fail closed.
- The global stop is initialized as engaged. It blocks new paper buys while allowing risk-reducing sells.
- Never use the primary wallet as a bot signer. Never provide or store its seed phrase/private key.

## Prepared source-sync deployment

A manually dispatched GitHub Actions workflow exists at .github/workflows/deploy-cloudflare.yml. It rebuilds and tests the Worker, then uses PUT /workers/scripts/{name}/content to replace code only. This endpoint does not replace Worker settings, bindings, secrets, or public routing. The deployment script verifies the existing D1 and Durable Object bindings, observability settings, required D1 tables, and required Worker secret names/types through Cloudflare's dedicated secrets endpoint before and after upload. It never reads or prints secret values.

The workflow has a mandatory observe-only preflight: it refuses to upload unless the D1 mode is observe (or absent, which defaults to observe) and trading_paused is 1. It never enables a workers.dev subdomain or custom route. To use it, the repository needs a CLOUDFLARE_API_TOKEN Actions secret with Workers Scripts Read/Write and D1 Read permissions. No token is stored in the repository or chat. The workflow is manual and requires its observe-only confirmation input.

## Required deployment work

1. Migration 0021's required table and index are now applied and verified. Earlier migrations are present in the production schema, but the database still has no migration-history baseline; document/reconcile that baseline before using Wrangler migrations. Do not rerun the complete migration directory against the existing database.
2. Configure ADMIN_TOKEN, HELIUS_API_KEY, JUPITER_API_KEY, and BIRDEYE_API_KEY as Cloudflare Worker secrets. The source-sync workflow refuses deployment if any of these bindings are missing. Never put Worker secrets in repository source or chat; the separate CLOUDFLARE_API_TOKEN belongs only in GitHub Actions Secrets.

   From a trusted local terminal, run each command and enter its value at the prompt (do not append the value to the command):
   ~~~sh
   npx wrangler secret put ADMIN_TOKEN --name lonewolf-operator
   npx wrangler secret put HELIUS_API_KEY --name lonewolf-operator
   npx wrangler secret put JUPITER_API_KEY --name lonewolf-operator
   npx wrangler secret put BIRDEYE_API_KEY --name lonewolf-operator
   ~~~
   Add CLOUDFLARE_API_TOKEN separately as a GitHub Actions repository secret with the minimum Workers Scripts/D1 permissions needed by the deployment workflow.
3. Manually dispatch the source-sync workflow with its observe-only confirmation enabled. It rebuilds/tests the current source and deploys code only to lonewolf-operator; verify the deployed module bundle matches the repository commit. It does not change bindings, secrets, or public routes.
4. After deploying the current protected Worker and verifying bearer-token enforcement, enable the per-Worker workers.dev route. The account-level subdomain is already configured; no new account subdomain is needed. Do not enable public routing before the protected current source and operator authentication are verified.
5. Sign in, start the Durable Object engine, and verify /api/health, D1, Durable Object binding, provider connectivity, and paper readiness. Readiness remains blocked while the engine is inactive.
6. Add source wallets to the active watchlist, rebuild their history, and confirm complete history and position integrity.
7. Configure every required paper setting: base quote, initial capital, quote age, maximum source-signal age, simulated slippage, fees, price-impact limit, source-equity checkpoint age, all portfolio limits, reserve, token-safety thresholds, scoring weights and targets, qualification thresholds, and the operator-selected max_active_traders cap.
8. Confirm the paper readiness report has no blockers other than global_stop_engaged_new_buys_paused. Keep the global stop engaged during configuration and preflight; readiness must not be treated as authorization to trade.
9. Only after explicit operator approval for a paper session, disengage the global stop for that controlled session and run end-to-end tests covering buys, partial exits, full exits, provider failures, restart/replay, D1 persistence failure, and stop behavior. Re-engage the stop when the session ends.

## Not production-ready

The current Worker deployment is not synchronized with the current source, and the per-Worker public route is disabled. Paper mode has not been activated or validated end-to-end in the deployed Worker. Live execution, signing, and automated profit transfers remain unavailable. Do not fund a trading wallet or enable live trading.
