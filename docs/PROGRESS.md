# Engineering Progress — 2026-12-09

This is a dated implementation snapshot. It records source-level capabilities separately from deployment status; code and unit tests do not establish production readiness.

## Implemented in the GitHub source

- Five-day closed-cycle trader analytics, quote-asset separation, configurable qualification/scoring inputs, and explainable weighted scoring.
- Proportional entry sizing and proportional partial/full exit planning.
- Current wallet equity valuation using paginated Helius DAS inventory and Jupiter spot prices, with fail-closed behavior for unsupported assets, missing prices, and incomplete pagination.
- Event-time source-equity approximation using Birdeye hourly wallet inventory and historical USD token prices at source-swap timestamps. This remains an hourly-balance approximation, not exact intra-hour reconstruction.
- Bounded, resumable wallet discovery across Jupiter, DFlow, and Pump.fun, with idempotent evidence storage and manual operator review before watchlist promotion.
- Helius historical ingestion/backfill, normalized wallet events, average-cost position reconstruction, quote-specific performance, and incomplete-history flags.
- Trader disqualification rules: three consecutive losing trades or 50% giveback from the accumulated-profit high-water mark. New buys are blocked on disqualification; paper sells continue to mirror source exits. Forced liquidation of remaining inventory on disqualification remains unresolved.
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

## Deployment and operational state

- Cloudflare Worker: `lonewolf-operator`; D1 database: `lonewolf-db`.
- The deployed Worker is older than the latest GitHub source and is not synchronized with the paper engine.
- No public workers.dev subdomain or custom domain route is configured; the dashboard is not publicly reachable.
- Paper mode is not enabled. Production D1 currently has no risk-configuration rows, watchlist wallets, trader profiles, paper orders/fills, or profit sweeps. Global stop is engaged and live trading is disabled.
- The D1 database has no `d1_migrations` history table. Reconcile its incrementally provisioned schema baseline before running the full migration directory.
- Manual source sync is guarded by checks for required tables, observe mode, engaged global stop, disabled live trading, observability, and configured Worker secrets.

## Explicit blockers / unresolved work

- Complete source-wallet balance reconstruction beyond hourly inventory checkpoints and the available hourly-history window.
- Broader protocol/indexer coverage and validation of transaction-pattern classification.
- Final trader qualification thresholds, scoring weights/targets, numeric portfolio limits, initial paper capital, and trader replacement policy.
- Continuous ingestion/scheduling, production source synchronization, public routing, admin-token provisioning, and operational monitoring.
- End-to-end validation of the deployed dashboard and paper engine.
- Production signing/key-management, live DEX execution, real-order simulation/reconciliation, and authorized profit-transfer execution.

## Safety status

Observe-only remains the deployed behavior. Paper mode is not enabled. Live signing, transaction submission, and automated withdrawals remain unavailable. Do not fund a trading wallet or enable live trading based on this snapshot.

## Source of truth

Product requirements and approved decisions remain in the [LONE WOLF Notion specification](https://app.notion.com/p/4300395a75c681aeb664d434f0b347c9). GitHub remains the technical record for implementation, tests, and engineering history.\n\n## Engineering progress — 2026-12-09 (disqualification exits)\n\n- Implemented a paper-only disqualification exit processor that closes all remaining trader-attributed positions for risk-state-disqualified traders in the configured base quote.\n- Added durable per-position exit state and migration `0021_paper_disqualification_exits.sql`; exits use deterministic idempotency keys and quote-only Jupiter pricing.\n- Failed, stale, or unacceptable quotes remain unfilled and retry with capped exponential backoff (30 seconds to one hour). Already-closed positions are reconciled without creating another order.\n- Integrated the processor into the Durable Object paper cycle and included unresolved exit failures in paper readiness health.\n- Updated deployment preflight to require the new table. Migration 0021 is not yet applied to production, so source deployment remains blocked until the additive schema change is safely applied and verified.\n- Live execution remains unavailable; no production deployment, paper-mode activation, live transaction signing, or transfer execution was performed.\n

## Engineering progress — 2026-12-09 (operator visibility)

- Added an authenticated read-only API endpoint for durable disqualification exit history.
- Added a dashboard table showing each disqualified trader/token exit, completion or retry status, attempt count, next retry time, and last reason.
- The engine's disqualification-exit errors are included in the operator engine health summary.
- CI passed on commit `99959fa618d480599e4fc14a940ebe52cbdd3084` (dependency audit, typecheck, Worker build, and all tests).


## Final verification — 9 December 2026

- Full GitHub Actions CI passed on `c0c94037358a4936b8cd15bd746bb51f02d23f17`: dependency audit, TypeScript typecheck, Worker compilation, and all unit tests.
- CI published `lonewolf-worker-build` artifact `16251231289` (SHA-256 `64478a47bb5b5a11375165b439e572acffaa81256877c4a16c0a8673c7eb6875`). It is a build artifact, not a production deployment.
- Production Worker and D1 remain unchanged. Migration 0021 must be applied and verified before the new source can pass deployment preflight; existing production secrets and public routing blockers remain unresolved.


## Readiness retry correction — 9 December 2026

- Corrected engine health tracking so deferred disqualification exits remain a readiness blocker for the entire time any durable exit row is pending, including while exponential backoff delays the next attempt. A retry is no longer briefly reported as healthy between attempts.
- CI passed on commit `959861de586ab6736a0d372df965a0af45db329b`: dependency audit, TypeScript typecheck, Worker compilation, and all tests.
- Verified Worker artifact `16251171574`, SHA-256 `4fb12039de439f1c576bbac028345a370c675d2c5096239ad6800604be7e739e`. Build artifact only; not deployed.
