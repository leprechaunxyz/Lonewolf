# Architecture — initial direction

Cloudflare is preferred in the product specification, but this is not a production decision until runtime and state guarantees are validated.

## Logical components
1. Activity ingestion: historical and streaming Solana wallet activity adapters.
2. Normalization: canonical wallet events; filter transfers, LP actions, routing artifacts, airdrops, and unrelated activity.
3. Position reconstruction: token-level position changes and cost basis from ordered, deduplicated events.
4. Trader analytics: rolling five-day net PnL, trade distribution, drawdown, activity, and copyability.
5. Selection: explainable candidate ranking; proposed initial maximum of three active traders.
6. Copy planner: proportional source allocation subject to our own caps.
7. Risk engine: trader rules, independent portfolio controls, and global stop.
8. Execution adapter: future Jupiter integration, initially behind a paper-execution interface.
9. Ledger and audit log: source events, decisions, orders, fills, costs, PnL, and operator actions.
10. Operator dashboard: mobile-friendly status, watchlist, positions, risk, settings, and prominent stop control.

## Processing guarantees
- Events and execution requests may be duplicated, delayed, reordered, or missed.
- Use stable event identifiers and idempotency keys.
- Persist events and checkpoints before acknowledging progress.
- Make state transitions explicit and recoverable after restart or RPC interruption.
- Do not assume a simple request/response serverless handler is an always-on trading engine.
- Separate observe, paper, and live modes behind explicit boundaries.

## Security boundaries
- Dedicated limited-capital trading wallet only; never use the primary wallet as bot signer.
- Signing and key management remain unresolved and require review.
- Keep secrets outside source control and application logs.
- Live execution and automated withdrawals remain disabled until explicit authorization.
- Profit sweeps must use realized, settled ledger profit, preserve reserves, use a verified allowlisted destination, and be idempotent.

## Runtime validation
Test execution duration, scheduling, durable storage, transaction/concurrency semantics, WebSocket/RPC reconnects, replay/backpressure, secret isolation, signing model, monitoring, and recovery before selecting infrastructure.
