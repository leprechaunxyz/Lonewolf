# Engineering Progress — 2026-12-09

This is a dated implementation snapshot. It records source-level capabilities separately from deployment status; code and unit tests do not establish production readiness.

## Implemented in the GitHub source

- Five-day closed-cycle trader analytics, quote-asset separation, configurable qualification/scoring inputs, and explainable weighted scoring.
- Proportional entry sizing and proportional partial/full exit planning.
- Current wallet equity valuation using paginated Helius DAS inventory and Jupiter spot prices, with fail-closed behavior for unsupported assets, missing prices, and incomplete pagination.
- Event-time source-equity approximation using Birdeye hourly wallet inventory and historical USD token prices at source-swap timestamps. This remains an hourly-balance approximation, not exact intra-hour reconstruction.
- Bounded, resumable wallet discovery across Jupiter, DFlow, and Pump.fun, with idempotent evidence storage and automatic promotion of discovered signers into the monitored candidate pool; following remains gated by five-day qualification.
- Helius historical ingestion/backfill, normalized wallet events, average-cost position reconstruction, quote-specific performance, and incomplete-history flags.
- Trader disqualification rules: three consecutive losing trades or 50% giveback from the accumulated-profit high-water mark. New buys are blocked on disqualification; paper forced liquidation of remaining inventory is implemented with durable idempotency, quote-only pricing, retry/backoff, and operator visibility. Live liquidation remains unavailable.
- Portfolio risk evaluation, exposure caps, daily loss/drawdown checks, and global-stop logic.
- Jupiter/Birdeye token-safety screening; unknown required evidence blocks buys.
- Quote-only Jupiter paper execution with simulated slippage/fees, price-impact ceilings, persistent fills, deterministic replay, and idempotency.
- Source-event-to-paper-copy processing with proportional sizing, partial-exit mirroring, five-day signal freshness, durable retries/backoff, and fail-closed source-equity/risk/token checks.
- Paper mode requires explicit operator configuration and an active Durable Object engine. Global stop starts engaged; risk-reducing sells remain permitted.
- Profit-sweep eligibility planning with realized-profit, reserve, allowlist, authorization, and duplicate-trigger guards; no transfer executor.
- D1 repositories/schema for watchlists, ingestion/checkpoints, positions, paper orders/fills, source-equity valuation, retries, risk settings, audit logs, and sweep records.
- Durable Object engine source with 15-minute observe cadence and 1-minute cadence only in explicitly enabled paper mode.
- Mobile-friendly operator dashboard source with discovery queue, trader/position views, risk settings, audit history, emergency controls, readiness blockers, and read-only reconciled paper ledger.
- GitHub Actions dependency audit, typecheck, Worker compilation, unit tests, and downloadable compiled Worker artifact.

## Deployment and operational state — verified 9 December 2026

- Cloudflare Worker: `lonewolf-operator`; D1 database: `lonewolf-db`.
- Production D1 contains the required schema through migration 0021, including `paper_disqualification_exits` and `idx_paper_disqualification_exit_retry`.
- The D1 database still has no `d1_migrations` history table; do not run the complete migration directory until the incrementally provisioned schema baseline is reconciled.
- GitHub Actions deployment run [48245101568](https://github.com/leprechaunxyz/Lonewolf/actions/runs/48245101568) completed successfully on `main`, commit `2efe08db2af8cab7d57493fbbe778b43ba10b605`. Audit, typecheck, deployment-script syntax, Worker build, all unit tests, and Worker upload passed.
- Cloudflare confirms deployment version `4150a13a-2e9a-4fd3-8b9a-910c8cec2eaa` is active at 100% traffic.
- The deployment preflight verified production observe mode, engaged global stop, disabled live trading, expected D1/DO bindings, required schema, observability, and all four Worker secret names/types. Secret values were not read.
- The deployed Worker includes the mobile-friendly dashboard at `/`. The operator successfully logged in after rotating `ADMIN_TOKEN`, verifying the authenticated `/api/dashboard` request. A separate unauthenticated rejection check and full runtime health/provider checks remain outstanding.
- The account-level workers.dev subdomain is `leprechaunxyz`; the per-Worker route is enabled (`enabled=true`, `previews_enabled=false`) following explicit operator approval. No custom domain is attached. The dashboard is reachable.
- Production was rechecked as `operating_mode=observe`, `trading_paused=1`, `live_trading_enabled=0`. A dashboard control action had cleared `trading_paused`; the stop was immediately re-engaged, D1 read-back verified `1`, and `SAFETY_PAUSE_REASSERTED` was recorded in the audit log. The Durable Object background engine is active in observe mode only. Paper mode is not enabled or validated end-to-end.
- Production D1 currently has zero watchlist wallets, trader profiles, discovery evidence, risk-configuration rows, paper orders, and paper fills. The required tables are present.


## Explicit blockers / unresolved work

- Complete runtime checks of `/api/health`, unauthenticated protected-API rejection, authenticated API access beyond the successful dashboard login, Durable Object status, provider connectivity, and paper readiness. The route is enabled with preview routing disabled.
- Verify deployed `/api/health`, D1, Durable Object runtime status, Helius/Jupiter/Birdeye provider connectivity, engine health, and paper readiness. The Worker secrets are present by name/type; live provider calls have not yet been confirmed.
- Paper mode remains disabled. Before activation, configure a base quote, initial paper capital, quote/signal age limits, simulated slippage/fees, price-impact ceiling, source-equity freshness, portfolio limits, reserves, token-safety thresholds, scoring/qualification settings, and trader cap. No trader wallets are currently on the watchlist.
- Reconcile the incrementally provisioned D1 migration baseline before adopting a formal migration-history workflow.
- Complete source-wallet balance reconstruction beyond hourly inventory checkpoints and the available hourly-history window.
- Broader protocol/indexer coverage and validation of transaction-pattern classification.
- Final trader qualification thresholds, scoring weights/targets, numeric portfolio limits, initial paper capital, and trader replacement policy.
- Continuous ingestion/scheduling and operational monitoring.
- End-to-end validation of the deployed dashboard and paper engine.
- Production signing/key-management, live DEX execution, real-order simulation/reconciliation, and authorized profit-transfer execution.


## Safety status

Observe-only remains the production behavior. Paper mode is not enabled. Live signing, transaction submission, and automated withdrawals remain unavailable. Do not fund a trading wallet or enable live trading based on this snapshot.

## Source of truth

Product requirements and approved decisions remain in the LONE WOLF Notion specification. GitHub remains the technical record for implementation, tests, and engineering history.

## Engineering progress — 9 December 2026 (disqualification exits and production schema)

- Paper-only disqualification exits are implemented in source and covered by unit tests. Deferred exits remain visible as readiness blockers while retry backoff is pending.
- Applied migration 0021's two additive D1 objects directly to production: paper_disqualification_exits and idx_paper_disqualification_exit_retry. Both were read back from sqlite_master after the write.
- The migration was applied without running the full migration directory because production still lacks a reconciled d1_migrations baseline.
- This clears the migration-0021 schema prerequisite only. It does not enable paper mode or authorize deployment/live trading.

## Latest CI evidence

- Full GitHub Actions CI passed on commit 959861de586ab6736a0d372df965a0af45db329b: dependency audit, TypeScript typecheck, Worker compilation, and all unit tests.
- Verified Worker artifact 16251171574, SHA-256 4fb12039de439f1c576bbac028345a370c675d2c5096239ad680060be7e739. Build artifact only; not deployed.
- The later documentation-only commit 6c28d6812e10ca726a54d2437d290120703d38df did not run CI.

## Dashboard load confirmation — 2026-12-09

- The operator confirmed the dashboard connection indicator reads `CONNECTED`. The dashboard sets this state only after all 15 API requests in its main data load resolve successfully, confirming the full dashboard API bundle loaded.
- A fresh read-only production D1 check reconfirmed `operating_mode=observe`, `trading_paused=1`, and `live_trading_enabled=0`.
- The same check found zero rows in the wallet watchlist, trader profiles, discovery evidence/state, ingestion events/checkpoints, positions, paper orders/fills, trader portfolio snapshots, and risk configuration. The dashboard's empty state is therefore consistent with an empty operational database, not a failed dashboard data load.
- The audit log still records the background ingestion start request, the earlier global-stop-cleared action, and the subsequent safety-pause reassertion. The global stop remains engaged.
- Source inspection confirms discovery is a bounded, read-only Helius scan that persists evidence for manual review and does not auto-promote wallets. It runs on the first incomplete scan and then when a prior scan is incomplete or at least six hours have elapsed; the general observe engine cycle is scheduled every 15 minutes. The Durable Object's live discovery result/error fields have not yet been independently read back, so a successful discovery cycle is not claimed.
- No provider API calls were made during this check; provider connectivity and actual discovery output remain unverified. No paper/live trading, signing, transaction submission, wallet funding, or withdrawals were enabled.


## Observe engine status follow-up — 2026-12-09

- Operator reports the dashboard's Operation Control section displays `RUNNING`. This is user-reported UI status, not an independently verified discovery result.
- Read-only production D1 inspection reconfirmed `operating_mode=observe`, `trading_paused=1`, and `live_trading_enabled=0`.
- Discovery and ingestion remain empty at this inspection: zero watchlist wallets, discovery evidence/state rows, trader profiles, ingestion events/checkpoints, and risk-configuration rows. No successful discovery cycle is claimed.
- Cloudflare confirms the Worker has its `LoneWolfEngine` Durable Object namespace and one persisted object. Direct inspection of the Durable Object's internal SQLite metadata was denied by Cloudflare with `SQLITE_AUTH`; no state was changed.
- No provider API calls were made, and no provider quota was intentionally consumed.
- Continue observe-only operation. Keep the global stop engaged. Do not press Resume, enable paper/live mode, configure unapproved risk values, or fund a wallet.


## Runtime scheduler and observability check — 2026-12-09

- Cloudflare Workers Observability telemetry is active for `lonewolf-operator`; a read-only 24-hour query returned Worker and Durable Object events.
- A Durable Object alarm invocation for `LoneWolfEngine` was recorded at 2026-12-09 07:09:47 UTC with outcome `ok` (wall time 3,775 ms; CPU time 9 ms). This confirms an alarm handler ran successfully, but does not prove the discovery provider scan completed or persisted evidence.
- Cloudflare Observability reports zero active issues for service `lonewolf-operator` at the time of inspection.
- The authenticated dashboard discovery-wallet API returned HTTP 200 during the operator's dashboard load. Production D1 discovery/watchlist tables remain empty; no discovery success is claimed.
- No Helius/Jupiter/Birdeye provider request was made during this diagnostic. A controlled live discovery scan would consume provider quota; hold that step until the operator explicitly approves a bounded provider test.
- Two Cloudflare Studio Durable Object SQL-inspection errors in telemetry correspond to the attempted internal metadata inspection, which returned `SQLITE_AUTH`; they are not attributed to the LONE WOLF application. No application state was changed.
- Safety remains unchanged: observe mode, global stop engaged, live trading disabled, no paper execution, no signing, and no transfers.


## Discovery diagnostics and paper-readiness work — 2026-12-09

- The operator dashboard previously discarded JSON error bodies for non-2xx API responses and displayed only a generic HTTP status. Updated the dashboard API helper to parse the response body and surface the server's actionable error message.
- Wrapped the manual Helius program-discovery route with bounded, sanitized error reporting. Failures now emit a structured Worker log entry with error name, redacted/truncated message, and timestamp; the API returns a 502 diagnostic response rather than an opaque generic 500. API-key query parameters and bearer tokens are redacted before logging/returning.
- This is diagnostic instrumentation only. It does not make another Helius request, alter production configuration, promote wallets, enable paper mode, clear the global stop, or enable live execution.
- Full CI passed on commit `dbbc33d87dc4297313933bbabaffceda85464817` (GitHub Actions run [48251757275](https://github.com/leprechaunxyz/Lonewolf/actions/runs/48251757275)): dependency audit, TypeScript typecheck, Worker build, and full test suite. The compiled Worker artifact is [16259086106](https://github.com/leprechaunxyz/Lonewolf/actions/runs/48251757275). Deployment remains pending the manual deployment workflow and its observe-only/global-stop preflight.
- Paper activation remains blocked by the product's intentionally unconfigured quote/capital, execution-cost, token-safety, and portfolio-risk settings; there are also no source wallets, qualified traders, or complete five-day risk states. These values must not be silently invented. The next implementation milestone is to validate provider discovery and the autonomous candidate-ingestion path, then explicitly approve a paper-only test configuration before starting paper execution.
- Safety remains observe-only, global stop engaged, live trading disabled. No signing, transaction submission, wallet funding, or withdrawals are enabled.


- Follow-up hardening: the dashboard's engine-error summary now includes the background discovery error, and the paper-readiness API now treats a persisted discovery error as an unhealthy pipeline blocker. This prevents a green/ready presentation from overlooking a failed discovery stage.

- Provider-quota protection: background discovery now records failed-attempt timestamps and enforces a one-hour cooldown after a provider failure. Successful but incomplete paginated scans continue resuming on the normal engine cycle; completed scans remain throttled to six hours. Added a regression test proving a failed discovery request is not retried on the next 15-minute engine cycle.


## Real-data paper-trading direction — 2026-12-09

- Operator confirmed the target: real Solana trader discovery and source activity, real market quotes, virtual capital only; no synthetic trades or hand-picked demo trader list.
- Implemented automatic candidate monitoring: newly discovered signers are promoted into the active monitored watchlist in bounded batches of 100. Existing paused/rejected/operator watchlist entries are not overwritten. This does not bypass qualification or auto-follow an unqualified wallet.
- Integrated candidate promotion into every Durable Object engine cycle, independently of the slower discovery scan cadence. The ingestion queue now prioritizes wallets with no Helius history or incomplete history ahead of already-current wallets, preventing older monitored wallets from starving newly discovered candidates.
- Dashboard paper account equity now reads the latest durable portfolio mark; total net PnL, realized PnL, unrealized PnL, daily PnL, cash, fees, and mark timestamp are exposed through the dashboard API/ledger view. A missing/stale mark is not represented as a live value.
- Added regression coverage for automatic candidate promotion, idempotency, preserving rejected entries, fair ingestion prioritization, and paper unrealized/net PnL.
- Notion product specification and GitHub decisions log now record the operator-confirmed autonomous real-data/virtual-capital direction. Numeric paper capital, base quote, scoring thresholds, risk limits, and execution simulation assumptions remain unresolved and must not be fabricated.
- These source changes are not yet deployed. Production remains observe-only, global stop engaged, and live trading disabled. No provider retry was made as part of this code work.

- Verification: full CI passed on `b3cdc42794a624c3ffad870d3129c3f1dac653f8` (GitHub Actions run [48252794010](https://github.com/leprechaunxyz/Lonewolf/actions/runs/48252794010)); dependency audit, TypeScript typecheck, Worker build, and all unit tests passed. Worker artifact `16259361491` (SHA-256 `f99294eb6a2e0b5e6a9ed0da877a8bb8cab70ccda6a541ae144f8d26a7c38b40`). Source changes remain undeployed; production is still on the prior observe-only Worker.
