# Engineering Progress — 2026-12-09

This is a dated implementation snapshot. It records source-level capabilities separately from deployment status; code and unit tests do not establish production readiness.

## Implemented in the GitHub source

- Five-day closed-cycle trader analytics, quote-asset separation, configurable qualification/scoring inputs, and explainable weighted scoring.
- Proportional entry sizing and proportional partial/full exit planning.
- Current wallet equity valuation using paginated Helius DAS inventory and Jupiter spot prices, with fail-closed behavior for unsupported assets, missing prices, and incomplete pagination.
- Event-time source-equity approximation using Birdeye hourly wallet inventory and historical USD token prices at source-swap timestamps. This remains an hourly-balance approximation, not exact intra-hour reconstruction.
- Bounded, resumable wallet discovery across Jupiter, DFlow, and Pump.fun, with idempotent evidence storage and manual operator review before watchlist promotion.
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

- Cloudflare Worker: lonewolf-operator; D1 database: lonewolf-db.
- Production D1 contains the source-required schema through migration 0021. The additive paper_disqualification_exits table and idx_paper_disqualification_exit_retry index were applied directly through the D1 API and read back successfully on 9 December 2026.
- This was a targeted, idempotent schema update only. The database still has no d1_migrations history table; do not run the complete migration directory until the existing incrementally provisioned schema baseline is reconciled.
- The existing account-level workers.dev subdomain is leprechaunxyz, but the lonewolf-operator script's workers.dev route is disabled (enabled=false, previews_enabled=false). No Worker custom domain is attached.
- The Worker still runs an older version than the latest GitHub source. The source-sync preflight cannot pass because none of the required Worker secrets are currently configured: ADMIN_TOKEN, HELIUS_API_KEY, JUPITER_API_KEY, and BIRDEYE_API_KEY. Only secret names/types were inspected; no secret values were read.
- Production configuration remains observe-only: operating_mode=observe, trading_paused=1, live_trading_enabled=0. No watchlist wallets, trader profiles, risk configuration, paper orders/fills, or profit sweeps have been seeded.
- Worker D1 and Durable Object bindings are present and match the expected production resources. Observability, persisted logs, and query-string redaction are enabled.

## Explicit blockers / unresolved work

- Configure the four required Worker secrets securely. Do not place their values in GitHub source, chat, or logs.
- Deploy the current Worker source only after the deployment preflight verifies the D1 schema, observe-only state, bindings, observability, and secret bindings.
- Enable the per-Worker workers.dev route only after the current protected Worker is deployed and operator authentication is verified; no public route was enabled during this check.
- Configure and validate the operator admin token, then verify dashboard/API authentication and the deployed health/readiness endpoints.
- Paper mode remains disabled. Before activation, configure a base quote, initial paper capital, quote/signal age limits, simulated slippage/fees, price-impact ceiling, source-equity freshness, portfolio limits, reserves, token-safety thresholds, scoring/qualification settings, and trader cap. No trader wallets are currently on the watchlist.
- Reconcile the incrementally provisioned D1 migration baseline before adopting a formal migration-history workflow.
- Complete source-wallet balance reconstruction beyond hourly inventory checkpoints and the available hourly-history window.
- Broader protocol/indexer coverage and validation of transaction-pattern classification.
- Final trader qualification thresholds, scoring weights/targets, numeric portfolio limits, initial paper capital, and trader replacement policy.
- Continuous ingestion/scheduling, production source synchronization, and operational monitoring.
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
- Verified Worker artifact 16251171574, SHA-256 4fb12039de439f1c576bbac028345a370c675d2c5096239ad6800600604be7e739. Build artifact only; not deployed.
- The later documentation-only commit 6c28d6812e10ca726a54d2437d290120703d38df did not run CI.
