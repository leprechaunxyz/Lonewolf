# LONE WOLF

Automated Solana trader discovery and copy trading. V1 is being built in safe stages: observe-only, paper trading, then a separately authorized live phase.

**Safety:** This repository contains no live transaction execution or wallet signing. Never commit seed phrases, private keys, API tokens, or production credentials.

## Current foundation
- Tested trader disqualification rules: three consecutive losing trades and 50% giveback from the accumulated-profit high-water mark.
- Proportional copy sizing constrained by explicitly supplied risk caps.
- Observe-only is the default operating mode.
- Architecture, security, and decision records.

This is an early domain foundation, not a deployable trading bot.

## Source of truth
Product requirements: [LONE WOLF — Notion specification](https://app.notion.com/p/4300395a75c681aeb664d434f0b347c9).

Notion governs product decisions. GitHub governs implementation, tests, technical documentation, and change history. Resolve discrepancies explicitly; do not silently change approved rules.

## Layout
- src/domain: pure domain logic and shared types
- tests: unit tests
- docs: architecture, decisions, and security baseline

## Development
Requires Node.js 22+.

~~~sh
npm install
npm test
npm run typecheck
~~~

## Boundaries
- No RPC provider, indexer, DEX execution, signer, or hosted worker is configured yet.
- Numeric qualification and portfolio risk thresholds remain unresolved; none are invented here.
- Three active traders is a proposed initial operating limit.
- Momentum and token sniping are out of V1 scope.
- Live execution and profit withdrawals require separate explicit authorization and security review.

## Next milestones
1. Validate durable runtime and state architecture.
2. Define provider-neutral Solana activity and normalized position-event contracts.
3. Build ingestion, deduplication, and replay.
4. Reconstruct positions and rolling five-day performance.
5. Add explainable trader qualification and ranking.
6. Build paper execution and auditable PnL.
7. Add portfolio controls, fault-injection tests, and operational monitoring.
8. Review evidence before proposing any limited live test.
