# LONE WOLF

LONE WOLF is a Solana trader-discovery and proportional copy-trading system. V1 is being built in safe stages: observe-only, paper trading, and only later a separately authorized live phase.

**Safety boundary:** Live signing, transaction submission, and automated withdrawals remain unavailable. The GitHub source contains a paper-only source-event-to-order path and paper-only forced liquidation after trader disqualification. The latest source is deployed only after the automated GitHub Actions deployment completes; the active Cloudflare version may lag behind main while CI/deployment is running. Production remains observe-only with the global stop engaged. Paper trading has not been enabled or validated end-to-end. Never commit seed phrases, private keys, API tokens, or production credentials.

## Current operator status — 2026-12-11

- Dashboard preview: [https://lonewolf-operator.leprechaunxyz.workers.dev](https://lonewolf-operator.leprechaunxyz.workers.dev)
- GitHub source of truth: [main branch](https://github.com/leprechaunxyz/Lonewolf)
- Automated path: a successful GitHub Actions CI run on main now triggers the Cloudflare source-deployment workflow. The deployment workflow also retains a manually dispatched fallback.
- Deployment remains source-only. The deployment script verifies the existing D1 and Durable Object bindings, required secret names/types, required D1 schema, observability, and production safety state before and after upload. It refuses to deploy unless the system is observe-only, the global stop is engaged, and live trading is disabled. It does not change routes, bindings, secrets, or trading settings.
- Latest CI: run [48888510622](https://github.com/leprechaunxyz/Lonewolf/actions/runs/48888510622), commit 08606ffde322115ed19b16ac09a5e83ebc0d4fde, successful (63 test files, 321 tests). Automatic Cloudflare deployment [48888583786](https://github.com/leprechaunxyz/Lonewolf/actions/runs/48888583786) also succeeded.
- Cloudflare deployment read-back confirms active version 6411a2c8-7cf0-4d45-8463-9e2374be4058 at 100% traffic, created 2026-12-11 22:24:26 UTC. The dashboard surfaces discovery, monitoring, backfill, rebuild, qualification, following, and pipeline-error diagnostics. D1 and Durable Object bindings, observability, secrets, and public routing were preserved; preview routing remains disabled.
- Read-only production D1 inspection on 11 December: operating_mode=observe, trading_paused=1, live_trading_enabled=0. A real discovery cycle at 21:56:58 UTC produced 453 evidence rows across 231 unique wallets; 100 are now active discovery candidates and 100 candidate profiles are unscored. The provider fetch receiver issue is fixed across all eight provider clients. The next backfill cycle has not yet been verified: ingestion_events/checkpoints remain zero, as do paper_orders, paper_fills, positions, and risk_configuration. Helius history request schema, five-day initial backfill window, historical quote-fee conversion, parsedData input/output swap normalization, rawTokenAmount handling, unknown-to-swap replay upserts, D1 batching, and 25-wallet candidate/backfill batches are deployed. The two affected wallets are queued for replay. Parsed Events history is a paid-plan feature; if the next run reports plan-related HTTP 403, add a standard-RPC backfill fallback rather than assume a paid Helius plan.
- Consequently, do not claim live Helius discovery, candidate ingestion, trader evaluation, or paper execution is working yet. The next acceptance gate is: verify a post-deployment discovery cycle → candidate monitoring and history ingestion → complete five-day evaluation → paper configuration and paper-only end-to-end test.
- No Inverso integration is part of this project pipeline. No live trading, signing, transaction broadcasting, wallet funding, or withdrawals are enabled.

## Current build

- Five-day closed-cycle trader performance metrics stored separately by quote asset, with configurable candidate scoring and qualification against an operator-selected base quote; the system does not mix SOL, USDC, and USDT PnL without historical conversion.
- Explainable weighted trader scoring with caller-supplied weights/targets; no arbitrary ranking defaults.
- Proportional copy entry sizing and proportional partial/full exit planning.
- Current wallet equity valuation via paginated Helius DAS inventory and Jupiter spot prices, with fail-closed handling for unsupported assets, missing prices, and incomplete pagination.
- Event-time source equity from Birdeye hourly wallet inventory, repriced with historical USD token prices at the source swap timestamp and converted to the configured quote. This is a bounded hourly-balance approximation, not exact intra-hour wallet reconstruction.
- Bounded Helius program-based wallet discovery across Jupiter, DFlow, and Pump.fun, with resumable scan cursors and idempotent evidence storage. Discovered wallets are auto-added to the active candidate-monitoring pool; candidate monitoring is not trader following, and qualification is still required.
- Trader disqualification after three consecutive losing trades or 50% giveback from the profit high-water mark. It blocks new buys; paper mode now force-closes remaining trader-attributed positions through a durable, idempotent, quote-only exit processor with capped retries and operator visibility.
- Portfolio risk evaluation, exposure caps, daily loss/drawdown checks, and global-stop logic.
- Jupiter and Birdeye token-safety screening; unknown required evidence blocks buys.
- Helius historical backfill, wallet-scoped normalized event IDs, average-cost position reconstruction, quote-specific performance, and explicit incomplete-history flags.
- Quote-only Jupiter paper execution with simulated slippage/fees, price-impact ceilings, persistent fills, deterministic replay, and idempotency.
- Source-event-to-paper-copy processor with proportional sizing, partial-exit mirroring, five-day signal freshness, durable retries/backoff, and fail-closed source-equity/risk/token checks.
- Paper-only forced liquidation of remaining trader-attributed positions after disqualification, with durable idempotency, quote-only pricing, retry/backoff, operator visibility, and deployment schema preflight.
- Paper mode is available only after explicit operator configuration and an active Durable Object engine. The global stop starts engaged and blocks new buys until explicitly resumed; risk-reducing sells remain permitted.
- Profit-sweep eligibility planner with realized-profit, reserve, allowlist, authorization, and duplicate-trigger guards; no transfer executor.
- Cloudflare D1 schema and repositories for watchlists, ingestion events/checkpoints, positions, paper orders/fills, source-equity valuation, paper signal retries, risk settings, audit log, and sweep records.
- Durable Object engine source uses a 15-minute observe interval and a 1-minute interval only in explicitly enabled paper mode; paper signals still expire at the configured maximum age.
- Mobile-friendly operator dashboard source with wallet discovery queue, trader/position views, risk settings, audit history, emergency controls, paper readiness blockers, and a read-only reconciled paper ledger.
- GitHub Actions dependency audit, typecheck, Worker compilation, unit tests, and a downloadable compiled Worker artifact.

The source code and unit tests are not proof of a fully operational trading product. The dashboard is reachable at the Cloudflare link below, but the active Worker version must be checked against the latest main commit after each deployment. As of the latest production D1 inspection on 11 December, the database contains no discovery evidence, monitored wallets, ingestion events, trader profiles, paper orders/fills, positions, or risk configuration. Provider discovery and the paper pipeline have therefore not been proven operational. Paper mode is not enabled. Do not fund a trading wallet or enable live trading.

## Deployment status

- Cloudflare Worker script: lonewolf-operator
- Cloudflare D1 database: lonewolf-db
- Production D1 has the additive paper_disqualification_exits table and retry index required by migration 0021. They were applied and verified directly through the D1 API on 9 December 2026.
- The D1 database does not have a d1_migrations history table. Do not run the complete migration directory against this existing database until its incrementally provisioned schema baseline is reconciled.
- Cloudflare confirms the Worker is active. The account-level workers.dev subdomain is leprechaunxyz; the lonewolf-operator script route is enabled and previews remain disabled. No Worker custom domain is attached.
- The Worker has the expected D1 and Durable Object bindings; observability, persisted logs, and query-string redaction are enabled.
- Production configuration was rechecked on 9 December: operating_mode=observe, trading_paused=1, and live_trading_enabled=0. A post-login inspection found trading_paused had been cleared by a dashboard control action; it was immediately re-engaged and the correction was recorded in audit_log. No watchlist wallets, trader profiles, risk settings, paper orders, or fills are configured.
- The successful 9 December source-sync deployment verified the four required Worker secret names/types (ADMIN_TOKEN, HELIUS_API_KEY, JUPITER_API_KEY, BIRDEYE_API_KEY) without reading their values. The GitHub Actions run passed audit, typecheck, Worker build, tests, and source upload.

See deployment status and operator setup in docs/DEPLOYMENT.md.

## Source of truth

Product requirements and approved decisions: LONE WOLF — Notion specification.

Notion governs product decisions. GitHub governs implementation, tests, technical documentation, and technical change history. Resolve discrepancies explicitly; do not silently change approved rules.

## Development

Requires Node.js 22+.

~~~sh
npm install
npm run typecheck
npm run build:worker
npm test
~~~

## Explicitly unresolved

- Complete historical source-wallet balance reconstruction beyond Birdeye's hourly inventory checkpoints and seven-day hourly-history window.
- Provider/indexer coverage for all Solana protocols and transaction patterns.
- Candidate qualification thresholds, scoring weights, and scoring targets.
- Portfolio risk limits and initial paper trading capital.
- Complete runtime checks of /api/health, unauthenticated protected-API rejection, authenticated API access, Durable Object status, provider connectivity, and paper readiness. Public dashboard routing is enabled with preview routing disabled.
- Production signing/key-management model and dedicated trading wallet.
- Live DEX execution, transaction simulation, slippage/price-impact policy for real orders, and execution reconciliation.
- Profit-sweep threshold, amount, operating reserve, verified main-wallet destination, and re-arm policy.

Do not fund a trading wallet or enable live trading based on the current build.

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
