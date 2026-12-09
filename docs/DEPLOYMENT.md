# Deployment and operator setup

## Current deployed state — 8 December 2026

- Cloudflare D1 database: `lonewolf-db`
- D1 database ID: `4807a3f1-9a88-4a5b-90bd-b2f1f53c8c1c`
- Worker script: `lonewolf-operator`
- Durable Object namespace: `LoneWolfEngine`
- The Worker script was deployed earlier with an observe-only implementation. It is **not synchronized with the current GitHub source**, which now includes a paper signal processor. Do not assume the deployed Worker runs the paper engine.
- The account currently has no workers.dev subdomain enabled for this Worker and no custom Worker domain route. There is no verified public dashboard URL.
- The protected API requires an `ADMIN_TOKEN`; `HELIUS_API_KEY`, `JUPITER_API_KEY`, and `BIRDEYE_API_KEY` are also required for the full observe/paper data path. These Worker secrets are not present in the current deployed settings, so the updated deployment script refuses to deploy until all four secret bindings exist. It checks only binding names/types and never reads or prints secret values.
- Read-only Cloudflare verification on 8 December 2026 reconfirmed the existing `DB` D1 binding and `ENGINE` Durable Object namespace binding, with Worker observability/log persistence and query-string redaction enabled. The production D1 query showed no explicit mode row (observe default) and `trading_paused=1`. This was a read-only check; no Worker code, settings, secrets, routes, or database records were changed.
- The D1 database contains the current paper order/fill, risk, discovery, event-time equity, and paper signal retry tables. Migrations 0014–0017 were applied directly through the D1 API on 8 December 2026. Migration 0016 adds the immutable paper runtime baseline; migration 0017 scopes normalized event IDs to the source wallet to prevent transaction collisions.
- The database has no `d1_migrations` history table. Do not run `wrangler d1 migrations apply` against this existing database until the baseline and already-applied migrations have been reconciled. Blindly applying the full migration directory could fail or duplicate schema changes.
- Read-only production D1 counts on 8 December 2026: 0 risk-configuration rows, 0 watchlist wallets, 0 trader profiles, 0 paper orders/fills, and 0 profit sweeps; the three existing app settings remain present. The bot has not been seeded with trader wallets or operating parameters.
- Read-only schema inspection found that the source-required migration `0018_cross_quote_performance.sql` was not yet reflected in production. Applied its four additive `CREATE TABLE/INDEX IF NOT EXISTS` statements directly through the D1 API on 8 December 2026. Verified both new tables, all expected columns and indexes, and zero initial rows. No existing rows were modified. A follow-up migration `0019_unbounded_drawdown_fraction.sql` rebuilt `trader_base_quote_performance` to remove an incorrect 100% upper bound on drawdown fractions; the production table had zero rows, and the copied row count remained zero. The rebuilt schema was verified to allow any finite non-negative drawdown fraction. The database still has no migration-history table; do not run the full Wrangler migration directory until a complete baseline is reconciled.

## Engineering update — 9 December 2026\n\n- Added paper-only forced liquidation for positions belonging to traders disqualified by the three-loss or 50% profit-peak giveback rules. Exits use quote-only Jupiter pricing, simulated execution, durable idempotency, and capped exponential retry when a valid quote/fill cannot be produced.\n- Added migration `0021_paper_disqualification_exits.sql`. The deployment preflight now requires the `paper_disqualification_exits` table before source synchronization. This migration has **not** been applied to production; do not deploy the updated Worker until the additive schema change is applied and verified.\n- The new exit processor runs only in explicitly configured paper mode. It does not add signing, transaction submission, live liquidation, or withdrawals.\n\n## Current source-code capabilities

The GitHub source contains:
- Helius historical ingestion, normalized source events, position reconstruction, trader qualification, and discovery.
- Quote-only Jupiter paper pricing.
- Birdeye hourly wallet inventory and historical price adapters for event-time source-equity estimation.
- Jupiter + Birdeye token-safety checks.
- Persistent paper execution with replay, reconciliation, and idempotency.
- Portfolio-wide risk gating, a global stop, and a source-event-to-paper-order processor.
- A Durable Object code path that invokes paper processing only when the operator explicitly selects `paper` mode.

GitHub Actions now runs dependency audit, typecheck, Worker compilation, and unit tests. `npm run build:worker` emits the multi-module Worker bundle under `dist/worker-build/`; the main module is `worker/index.js`, with imported modules preserved in their relative directories. CI publishes this compiled bundle as the `lonewolf-worker-build` artifact. This does not prove that the latest source has been deployed or that production bindings, provider secrets, and alarms work end-to-end.

## Security behavior

- Live execution is hard-coded unavailable. There is no live signer or transaction-submission route.
- Paper execution has no wallet, signer, or transaction-broadcast capability.
- All API routes except `/api/health` require a bearer token.
- If `ADMIN_TOKEN` is missing, protected API routes must fail closed.
- The global stop is initialized as engaged. It blocks new paper buys while allowing risk-reducing sells.
- Never use the primary wallet as a bot signer. Never provide or store its seed phrase/private key.

## Prepared source-sync deployment

A manually dispatched GitHub Actions workflow now exists at `.github/workflows/deploy-cloudflare.yml`. It rebuilds and tests the Worker, then uses `PUT /workers/scripts/{name}/content` to replace code only. This endpoint does not replace Worker settings, bindings, secrets, or public routing. The deployment script verifies the existing D1 and Durable Object bindings, observability settings, required D1 tables, and required Worker secret names/types through Cloudflare's dedicated secrets endpoint before and after upload. It never reads or prints secret values.

The workflow has a mandatory observe-only preflight: it refuses to upload unless the D1 mode is `observe` (or absent, which defaults to observe) and `trading_paused` is `1`. It never enables a workers.dev subdomain or custom route. To use it, the repository needs a `CLOUDFLARE_API_TOKEN` Actions secret with Workers Scripts Read/Write and D1 Read permissions. No token is stored in the repository or chat. The workflow is manual and requires its observe-only confirmation input.

## Required deployment work

1. Verify the production D1 schema contains all required tables. Migrations 0018, 0019 and 0020 are applied, but the database still has no migration-history baseline; document/reconcile that baseline before using Wrangler migrations. Migration 0019 removes the 100% upper bound from `trader_base_quote_performance.max_drawdown_fraction` so valid drawdowns beyond a full giveback remain measurable.
2. Configure `ADMIN_TOKEN`, `HELIUS_API_KEY`, `JUPITER_API_KEY`, and `BIRDEYE_API_KEY` as Cloudflare Worker secrets. The source-sync workflow refuses deployment if any of these bindings are missing. Never put Worker secrets in repository source or chat; the separate `CLOUDFLARE_API_TOKEN` belongs only in GitHub Actions Secrets.

   From a trusted local terminal, run each command and enter its value at the prompt (do not append the value to the command):
   ```sh
   npx wrangler secret put ADMIN_TOKEN --name lonewolf-operator
   npx wrangler secret put HELIUS_API_KEY --name lonewolf-operator
   npx wrangler secret put JUPITER_API_KEY --name lonewolf-operator
   npx wrangler secret put BIRDEYE_API_KEY --name lonewolf-operator
   ```
   Add `CLOUDFLARE_API_TOKEN` separately as a GitHub Actions repository secret with the minimum Workers Scripts/D1 permissions needed by the deployment workflow.
3. Manually dispatch the source-sync workflow with its observe-only confirmation enabled. It rebuilds/tests the current source and deploys code only to `lonewolf-operator`; verify the deployed module bundle matches the repository commit. It does not change bindings, secrets, or public routes.
4. Configure a workers.dev subdomain or an explicitly selected custom domain. Do not expose the dashboard until the operator route is protected. Jupiter is required for paper quote pricing and token metadata; the keyless endpoint is rate-limited and is not accepted for unattended paper processing.
5. Sign in, start the Durable Object engine, and verify `/api/health`, D1, Durable Object binding, provider connectivity, and paper readiness. Readiness remains blocked while the engine is inactive.
6. Add source wallets to the active watchlist, rebuild their history, and confirm complete history and position integrity.
7. Configure every required paper setting: base quote, initial capital, quote age, maximum source-signal age, simulated slippage, fees, price-impact limit, source-equity checkpoint age, all portfolio limits, reserve, token-safety thresholds, scoring weights and targets, qualification thresholds, and the operator-selected `max_active_traders` cap.
8. Confirm the paper readiness report has no blockers other than `global_stop_engaged_new_buys_paused`. Keep the global stop engaged during configuration and preflight; readiness must not be treated as authorization to trade.
9. Only after explicit operator approval for a paper session, disengage the global stop for that controlled session and run end-to-end tests covering buys, partial exits, full exits, provider failures, restart/replay, D1 persistence failure, and stop behavior. Re-engage the stop when the session ends.

## Not production-ready

The current Worker deployment is not synchronized with the current source, and the public dashboard route is not enabled. Paper mode has not been activated or validated end-to-end in the deployed Worker. Live execution, signing, and automated profit transfers remain unavailable. Do not fund a trading wallet or enable live trading.
