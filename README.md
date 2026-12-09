# LONE WOLF

LONE WOLF is a Solana trader-discovery and proportional copy-trading system. V1 is being built in safe stages: observe-only, paper trading, and only later a separately authorized live phase.

**Safety boundary:** Live signing, transaction submission, and automated withdrawals remain unavailable. The GitHub source now contains a paper-only source-event-to-order path, but the currently deployed Cloudflare Worker is an older observe-only build and is not synchronized with the latest source. Do not treat the deployed Worker as running the paper engine. Never commit seed phrases, private keys, API tokens, or production credentials.

## Current build

- Five-day closed-cycle trader performance metrics stored separately by quote asset, with configurable candidate scoring and qualification against an operator-selected base quote; the system does not mix SOL, USDC, and USDT PnL without historical conversion.
- Explainable weighted trader scoring with caller-supplied weights/targets; no arbitrary ranking defaults.
- Proportional copy entry sizing and proportional partial/full exit planning.
- Current wallet equity valuation via paginated Helius DAS inventory and Jupiter spot prices, with fail-closed handling for unsupported assets, missing prices, and incomplete pagination.
- Event-time source equity from Birdeye hourly wallet inventory, repriced with historical USD token prices at the source swap timestamp and converted to the configured quote. This is a bounded hourly-balance approximation, not exact intra-hour wallet reconstruction.
- Bounded Helius program-based wallet discovery across Jupiter, DFlow, and Pump.fun, with resumable scan cursors, idempotent evidence storage, and operator review before watchlist promotion.
- Trader disqualification after three consecutive losing trades or 50% giveback from the profit high-water mark. It blocks new buys; paper sells continue to mirror source exits, while forced liquidation of remaining inventory on disqualification is an unresolved risk-policy decision.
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

The source code and unit tests are not proof of a fully deployed product. The current Cloudflare Worker is not synchronized with the latest GitHub source; its public route is not enabled, and the dashboard has not received production end-to-end validation. Paper mode is not enabled. Do not fund a trading wallet or enable live trading.

## Deployment status

- Cloudflare Worker script: `lonewolf-operator`
- Cloudflare D1 database: `lonewolf-db`
- The D1 schema includes the current paper signal and event-time source-equity tables.
- The Worker has no publicly configured workers.dev subdomain or custom domain route, so the operator dashboard is not currently reachable through a public URL.
- The D1 database does not have a `d1_migrations` history table. Do not run the complete migration directory against this existing database until its baseline is reconciled; the schema has been provisioned incrementally.
- Production D1 currently has no risk-configuration rows, watchlist wallets, trader profiles, paper orders/fills, or profit sweeps. The global stop is engaged and live trading is explicitly disabled.
- The manual source-sync workflow refuses deployment until all required D1 tables exist, observe mode is active, the global stop is engaged, live trading is disabled, observability is intact, and the `ADMIN_TOKEN`, `HELIUS_API_KEY`, `JUPITER_API_KEY`, and `BIRDEYE_API_KEY` Worker secrets are already configured.

See [deployment status and operator setup](docs/DEPLOYMENT.md).

## Source of truth

Product requirements and approved decisions: [LONE WOLF — Notion specification](https://app.notion.com/p/4300395a75c681aeb664d434f0b347c9).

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
- Production deployment access, Worker/source synchronization, domain routing, admin-token provisioning, and operational monitoring.
- Production signing/key-management model and dedicated trading wallet.
- Live DEX execution, transaction simulation, slippage/price-impact policy for real orders, and execution reconciliation.
- Profit-sweep threshold, amount, operating reserve, verified main-wallet destination, and re-arm policy.

Do not fund a trading wallet or enable live trading based on the current build.
