# LONE WOLF

LONE WOLF is a Solana trader-discovery and proportional copy-trading system. V1 is being built in safe stages: observe-only, paper trading, and only later a separately authorized live phase.

**Safety boundary:** The deployed product is observe-only. It has no live signer, no transaction-broadcast capability, and no automated withdrawal executor. Never commit seed phrases, private keys, API tokens, or production credentials.

## Current build

- Five-day closed-cycle trader performance metrics stored separately by quote asset, plus configurable candidate scoring and qualification against an operator-selected base quote; the system does not mix SOL, USDC, and USDT PnL without a historical conversion source.
- Explainable weighted trader scoring with caller-supplied weights/targets; no arbitrary ranking defaults.
- Proportional copy entry sizing and proportional partial/full exit planning.
- Current wallet equity valuation via paginated Helius DAS inventory and Jupiter spot prices, with fail-closed handling for unsupported assets, missing prices, and incomplete pagination; authenticated `POST /api/portfolio/equity` endpoint.
- Birdeye historical USD price and hourly wallet-net-worth adapters for research; hourly wallet equity is approximate and is not used for copy-order sizing.
- Bounded Helius program-based wallet discovery across Jupiter, DFlow, and Pump.fun, with resumable scan cursors, idempotent evidence storage, and operator review before watchlist promotion.
- Trader disqualification after three consecutive losing trades or 50% giveback from the profit high-water mark.
- Portfolio risk evaluation and emergency-stop logic.
- Canonical wallet activity event contract and conservative Helius transaction normalizer.
- Helius historical backfill client with pagination and resumable checkpoints; stablecoin-quoted swaps remain unknown until historical network-fee conversion is available.
- Average-cost position ledger with fee-aware realized PnL, duplicate-event handling, and oversell/order validation; token histories affected by transfers, liquidity, or ambiguous events are flagged incomplete.
- Deterministic paper execution simulator with stale-quote checks, slippage, fee accounting, and idempotency.
- Profit-sweep eligibility planner with realized-profit, reserve, allowlist, authorization, and duplicate-trigger guards.
- Cloudflare D1 schema and repositories for watchlists, ingestion events/checkpoints, positions, paper orders/fills, risk settings, audit log, and sweep records.
- SQLite-backed Cloudflare Durable Object engine for recurring 15-minute observe-mode ingestion after operator activation.
- Mobile-friendly operator dashboard with wallet discovery queue, trader/position views, audit history, and emergency controls.
- GitHub Actions typecheck and unit-test workflow.

These are substantial product foundations, not yet a fully autonomous or live trading system. The current equity endpoint is a point-in-time valuation primitive, not historical pricing and not yet wired into the copy-order orchestration. Real data ingestion, valuation, persistent paper execution, and protocol coverage still require end-to-end validation.

## Live operator shell

Cloudflare Worker: https://lonewolf-operator.leprechaunxyz.workers.dev

The Worker is deployed and bound to the provisioned D1 database. Protected API routes intentionally fail closed until an operator configures the `ADMIN_TOKEN` Worker secret. See [deployment instructions](docs/DEPLOYMENT.md).

## Source of truth

Product requirements and approved decisions: [LONE WOLF — Notion specification](https://app.notion.com/p/4300395a75c681aeb664d434f0b347c9).

Notion governs product decisions. GitHub governs implementation, tests, technical documentation, and technical change history. Resolve discrepancies explicitly; do not silently change approved rules.

## Development

Requires Node.js 22+.

~~~sh
npm install
npm run typecheck
npm test
~~~

## Explicitly unresolved

- Helius account/API key and full historical transaction reconciliation.
- Supported protocol matrix and provider/indexer coverage.
- Candidate qualification thresholds, scoring weights, and scoring targets.
- Portfolio risk limits and initial trading capital.
- Production signing/key-management model and dedicated trading wallet.
- Market price provider, slippage/price-impact controls, and transaction simulation.
- Profit-sweep threshold, amount, operating reserve, verified main-wallet destination, and re-arm policy.
- Production deployment access hardening and operational monitoring.

Do not fund a trading wallet or enable live trading based on the current build.
