# Deployment and operator setup

## Current status — verified 11 December 2026

- Operator preview: [https://lonewolf-operator.leprechaunxyz.workers.dev](https://lonewolf-operator.leprechaunxyz.workers.dev)
- Repository: [leprechaunxyz/Lonewolf](https://github.com/leprechaunxyz/Lonewolf), branch main.
- Automatic GitHub Actions CI → Cloudflare pipeline is verified. Latest CI [48888510622](https://github.com/leprechaunxyz/Lonewolf/actions/runs/48888510622) passed for commit 08606ffde322115ed19b16ac09a5e83ebc0d4fde (63 test files, 321 tests); deployment [48888583786](https://github.com/leprechaunxyz/Lonewolf/actions/runs/48888583786) succeeded.
- Cloudflare active version 6411a2c8-7cf0-4d45-8463-9e2374be4058 at 100% traffic, created 22:24:26 UTC. Existing D1/DO bindings, secrets, observability, and workers.dev routing were preserved.
- Production discovery verified: 453 evidence rows, 231 unique wallet addresses, 100 active discovery candidates, and 100 unscored candidate profiles. No wallets are followed.
- Wallet history backfill has started: 226 real events across two wallets (90 transfer, 136 unknown, zero accepted swaps) and two incomplete five-day checkpoints. The first cycle hit Cloudflare's per-invocation API request ceiling; the mitigation is deployed.
- Helius Parsed Events swap normalization now reads summary.parsedData input/output mints and rawTokenAmount, and checks wallet balance deltas to resolve multi-hop swaps. Existing unknown/transfer rows can be upgraded to swap_trade on replay.
- D1 discovery evidence and ingestion events are batch-written; candidate promotion, candidate refresh, and backfill are capped at 25 per cycle. Historical network fees are converted to the trade quote asset with cached hourly historical prices; fee-conversion failure prevents checkpoint advancement.
- The two incomplete wallet checkpoints have been reset to replay their first five-day page. Verify that the next engine cycle upgrades true swaps, records backfill success, and stays below the API request ceiling.
- Production remains observe-only, trading_paused=1, live_trading_enabled=0. Paper orders, fills, positions, and risk_configuration remain zero.
- No Inverso integration. No live signing, transaction broadcasting, wallet funding, or withdrawals.

## Paper-testing acceptance gate

1. Verify the next backfill cycle replays the two reset wallets, classifies real swap trades, and records backfill_last_success_at without backfill_last_error.
2. Confirm ingestion_events and ingestion_checkpoints populate across the 25-wallet batches with correct mints, amounts, signatures, timestamps, and quote-denominated fees.
3. Verify candidate scoring and qualification; incomplete history or fee conversion errors must keep a wallet unqualified.
4. Continue discovery cursor pages and candidate promotion in bounded batches.
5. Resolve paper-only configuration values and obtain explicit approval for a paper session. Keep live trading, signing, transaction broadcasting, and withdrawals disabled.

---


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


## D1 workload incident — 2026-12-13

- Cloudflare Worker telemetry for 13 December shows 59 successful `LoneWolfEngine` Durable Object alarm executions, approximately every 15 minutes. The activity is alarm-driven; no evidence in the sampled telemetry points to an external request loop or live trading.
- Cloudflare returned both D1 free-tier daily row-write and daily row-read limit errors. The first observed write-limit error was at 14:40 UTC. Subsequent reads also returned the daily read-limit error.
- `wallet_discovery_evidence` grew from 453 rows in the earlier 11 December inspection to 50,394 rows on 13 December.
- Code inspection identified the workload pattern: while discovery was incomplete it could run on every 15-minute alarm (up to 2,000 scanned transactions per program across three programs); each backfill cycle selected up to 25 wallets and fetched up to two pages of 100 transactions per wallet; and candidate promotion repeatedly grouped the full discovery-evidence table.
- Mitigation committed on 13 December: discovery is throttled to one attempt per six hours even when incomplete, with a 250-transaction per-program scan budget; candidate promotion runs at most once per six hours; backfill is bounded to two wallets and one page per wallet per cycle; and a D1 daily-quota circuit breaker defers the Durable Object until 00:01 UTC after detecting a daily read/write quota error.
- GitHub CI passed for commit `f4290193130207cc5ef3c0aeac0005eab934a679`: 63 test files and 323 tests passed, including quota-backoff and bounded-backfill tests.
- Cloudflare deployment did not complete because the deployment script's mandatory safety preflight could not read the D1 operating-mode/global-stop settings while the daily read quota was exhausted. Do not bypass this preflight. The currently deployed Worker has not yet received this mitigation.
- The Worker was not paused. No production mode, global-stop, live-trading, or account settings were changed. Existing safety posture remains observe-only, global stop engaged, live disabled. Retry source deployment after the D1 daily quota resets at midnight UTC and the safety preflight can read the settings again.
