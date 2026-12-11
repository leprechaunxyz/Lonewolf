# Deployment and operator setup

## Current status — verified 11 December 2026

- Operator preview: [https://lonewolf-operator.leprechaunxyz.workers.dev](https://lonewolf-operator.leprechaunxyz.workers.dev)
- Repository: [leprechaunxyz/Lonewolf](https://github.com/leprechaunxyz/Lonewolf), branch main.
- The deployment pipeline is GitHub Actions CI → Cloudflare Worker. A successful CI completion on main triggers the source-deployment workflow. A manual observe-only dispatch remains available as a fallback.
- The deployment workflow checks out the exact commit that passed CI, rebuilds and re-tests it, then runs scripts/deploy-cloudflare.mjs. The script refuses deployment unless production is in observe mode, trading_paused=1, and live_trading_enabled=0. It also validates the existing D1/DO bindings, required schema, observability, and required secret names/types. It uploads source only; it does not change bindings, routes, secrets, or production trading configuration.
- Latest previously verified CI: [run 48257203159](https://github.com/leprechaunxyz/Lonewolf/actions/runs/48257203159), commit b16a1d247088fc34225915f34624c1bd5c22b3fe, successful. The new automatic deployment trigger must pass its own CI run and complete a deployment before the pipeline change is considered verified.
- Cloudflare's active deployment at the 11 December inspection was still version 9d4d031e-b3db-4b1a-ab97-00a485d5cd4a, created 9 December. It was not the latest GitHub source. Do not assume a source commit is deployed until the Cloudflare deployment version and deployed code are read back.
- Read-only D1 check on 11 December confirmed operating_mode=observe, trading_paused=1, and live_trading_enabled=0. Row counts were zero for wallet watchlist, discovery evidence, ingestion events, trader profiles, paper orders, paper fills, positions, and risk configuration. No discovery success/error diagnostic was present. Real provider discovery and paper execution are not verified.
- The Worker architecture card confirms the existing Worker, D1 database, Durable Object engine, and workers.dev route. Preview routing is disabled.
- No Inverso integration. No live signing, transaction broadcasting, wallet funding, or automated withdrawals.

## Paper-testing acceptance gate

1. Confirm the automated workflow deploys the exact passing main commit to the existing Worker.
2. Confirm /api/health and the authenticated dashboard API work; confirm unauthenticated protected routes reject requests.
3. Confirm the Durable Object is active and its status/alarms reflect real runs, not merely successful request completion.
4. Verify real Helius discovery returns valid Solana wallet evidence; confirm candidate auto-monitoring does not mark candidates as followed.
5. Verify Helius backfill and normalization produce source swap events with correct owner, token, side, amount, signature, slot, and block time. Cross-check sample transactions against Solana RPC independently.
6. Verify position reconstruction, valuation completeness, five-day performance, qualification/disqualification, and trader selection with real history. Incomplete history must not qualify a wallet.
7. Only after those gates pass, settle unresolved paper-only configuration (quote asset, virtual starting capital, numerical portfolio caps, fees/slippage/impact assumptions, and qualification thresholds) and obtain explicit operator approval to start a paper session.
8. Test entries, partial exits, full exits, disqualification liquidation, provider outages, duplicate/reordered events, restart/replay, stale quotes, and global-stop behavior. Confirm active P&L and audit history in the dashboard.
9. Keep live trading, signing, transaction broadcasting, and withdrawals disabled. Paper readiness is not authorization for live trading.

The user wants the pipeline to run through ChatGPT → GitHub → Cloudflare, with no Inverso integration. The dashboard link is the operator preview; it is not proof that the data pipeline is live.

---

# Deployment and operator setup

## Current deployed state — verified 9 December 2026

- Cloudflare D1 database: lonewolf-db (ID `4807a3f1-9a88-4a5b-90bd-b2f1f53c8c1c`).
- Worker script: `lonewolf-operator`; Durable Object namespace: `LoneWolfEngine`.
- The latest GitHub source was deployed successfully by GitHub Actions run [48245101568](https://github.com/leprechaunxyz/Lonewolf/actions/runs/48245101568), on `main` at commit `2efe08db2af8cab7d57493fbbe778b43ba10b605`. Cloudflare's deployment API confirms version `4150a13a-2e9a-4fd3-8b9a-910c8cec2eaa` is active at 100% traffic.
- The workflow passed dependency audit, TypeScript typecheck, deployment-script syntax check, Worker build, full unit tests, and Worker source upload.
- The deployment preflight verified observe-only mode, engaged global stop, live trading disabled, expected D1 and Durable Object bindings, required schema, Worker observability, and the four required Worker secret names/types. Secret values were never read or printed.
- The mobile-friendly dashboard is included in the deployed Worker at `/`. Its protected API uses bearer-token authentication. The operator successfully logged in after rotating `ADMIN_TOKEN`, which verifies the authenticated `/api/dashboard` request. A separate unauthenticated-API rejection check and broader runtime health/provider checks remain outstanding.
- The account-level workers.dev subdomain `leprechaunxyz` exists. After explicit operator approval, the per-Worker `workers.dev` route was enabled (`enabled=true`, `previews_enabled=false`). No custom Worker domain is attached. The dashboard is reachable at `https://lonewolf-operator.leprechaunxyz.workers.dev`.
- Production remains observe-only: `operating_mode=observe`, `trading_paused=1`, and `live_trading_enabled=0`. During post-login inspection, `trading_paused` was found at `0` following a dashboard control action (`GLOBAL_STOP_CLEARED` in the audit log). It was immediately restored to `1`, verified by D1 read-back, and recorded as `SAFETY_PAUSE_REASSERTED`. The background Durable Object engine was started in observe mode; it does not enable paper or live execution. Paper mode has not been enabled or validated end-to-end.
- Production D1 has no `d1_migrations` history table. Its schema was provisioned incrementally; do not run the full migration directory until the existing baseline is reconciled.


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

## Source-sync deployment procedure (successfully executed 9 December 2026)

A manually dispatched GitHub Actions workflow exists at .github/workflows/deploy-cloudflare.yml. It rebuilds and tests the Worker, then uses PUT /workers/scripts/{name}/content to replace code only. This endpoint does not replace Worker settings, bindings, secrets, or public routing. The deployment script verifies the existing D1 and Durable Object bindings, observability settings, required D1 tables, and required Worker secret names/types through Cloudflare's dedicated secrets endpoint before and after upload. It never reads or prints secret values.

The workflow has a mandatory observe-only preflight: it refuses to upload unless the D1 mode is observe (or absent, which defaults to observe) and trading_paused is 1. It never enables a workers.dev subdomain or custom route. To use it, the repository needs a CLOUDFLARE_API_TOKEN Actions secret with Workers Scripts Read/Write and D1 Read permissions. No token is stored in the repository or chat. The workflow is manual and requires its observe-only confirmation input.

## Required deployment work

1. Reconcile and document the incrementally provisioned D1 migration baseline before adopting Wrangler migration-history management. Do not run the complete migration directory against the existing database.
2. Complete runtime checks of `/api/health`, unauthenticated rejection for protected APIs, authenticated API access beyond the successful dashboard login, Durable Object status, provider connectivity, and paper readiness. All API routes except `/api/health` require the configured `ADMIN_TOKEN`.
3. The operator explicitly approved enabling the per-Worker `workers.dev` route for controlled authentication testing. It is enabled with preview routing disabled; do not enable preview routing or attach another public domain without separate review. The account-level subdomain already exists; no new account subdomain is needed.
4. Verify `/api/health`, D1, Durable Object binding, provider connectivity, engine health, and paper readiness. Starting the engine is a separate operational action and does not authorize paper trading.
5. Add source wallets to the active watchlist, backfill history, rebuild positions/P&L, and confirm complete history and position integrity.
6. Resolve all remaining product decisions and configure every required paper setting: base quote, initial capital, quote age, maximum source-signal age, simulated slippage, fees, price-impact limit, source-equity checkpoint age, portfolio limits, reserve, token-safety thresholds, scoring weights/targets, qualification thresholds, and the operator-selected trader cap.
7. Keep the global stop engaged during configuration and preflight. Do not treat readiness as authorization to trade.
8. Only after explicit operator approval for a paper session, disengage the global stop for that controlled session and run end-to-end tests covering buys, partial exits, full exits, provider failures, restart/replay, D1 persistence failure, and stop behavior. Re-engage the stop when the session ends.

## Not production-ready

The latest Worker source and dashboard are deployed and reachable through the enabled per-Worker workers.dev route. Dashboard login has been confirmed by the operator. Runtime health/provider verification and paper readiness remain incomplete. Paper mode has not been activated or validated end-to-end. Live execution, signing, and automated profit transfers remain unavailable. Do not fund a trading wallet or enable live trading.


## Not production-ready

The latest Worker source and dashboard are deployed and reachable through the enabled per-Worker workers.dev route. Dashboard login has been confirmed by the operator. Runtime health/provider verification and paper readiness remain incomplete. Paper mode has not been activated or validated end-to-end. Live execution, signing, and automated profit transfers remain unavailable. Do not fund a trading wallet or enable live trading.

## Dashboard load confirmation — 2026-12-09

- The operator confirmed the dashboard connection indicator reads `CONNECTED`. The dashboard sets this state only after all 15 API requests in its main data load resolve successfully, confirming the full dashboard API bundle loaded.
- A fresh read-only production D1 check reconfirmed `operating_mode=observe`, `trading_paused=1`, and `live_trading_enabled=0`.
- The same check found zero rows in the wallet watchlist, trader profiles, discovery evidence/state, ingestion events/checkpoints, positions, paper orders/fills, trader portfolio snapshots, and risk configuration. The dashboard's empty state is therefore consistent with an empty operational database, not a failed dashboard data load.
- The audit log still records the background ingestion start request, the earlier global-stop-cleared action, and the subsequent safety-pause reassertion. The global stop remains engaged.
- Source inspection confirms discovery is a bounded, read-only Helius scan that persists evidence for manual review and does not auto-promote wallets. It runs on the first incomplete scan and then when a prior scan is incomplete or at least six hours have elapsed; the general observe engine cycle is scheduled every 15 minutes. The Durable Object's live discovery result/error fields have not yet been independently read back, so a successful discovery cycle is not claimed.
- No provider API calls were made during this check; provider connectivity and actual discovery output remain unverified. No paper/live trading, signing, transaction submission, wallet funding, or withdrawals were enabled.
