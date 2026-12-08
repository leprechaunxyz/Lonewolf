# Architecture — current implementation

Cloudflare Worker, D1, and a Durable Object are the current implementation target. This is still a staged system; the current deployed Worker is not yet synchronized with the latest GitHub source.

## Logical components
1. Activity ingestion: Helius historical parsed-event adapter with resumable pagination.
2. Normalization: canonical wallet events; unrelated transfers, LP actions, airdrops, and ambiguous activity do not become trusted swaps.
3. Position reconstruction: ordered, deduplicated token-level position changes, average-cost basis, quote-asset separation, and integrity flags.
4. Trader analytics: rolling five-day completed-cycle performance and lifetime risk state.
5. Discovery and selection: program-based wallet discovery, candidate scoring, qualification, and continuous following-set rebalancing.
6. Copy planner: proportional source allocation and proportional partial/full exit planning.
7. Risk engine: trader disqualification, portfolio limits, global stop, token safety, and quote/inventory integrity checks.
8. Paper execution: quote-only Jupiter pricing, simulated slippage/fees, durable order/fill ledger, replay/reconciliation, and event-scoped idempotency.
9. Event-time source valuation: hourly Birdeye wallet inventory checkpoint repriced with historical token prices at the source trade timestamp. This is bounded hourly-balance approximation, not exact intra-hour balance reconstruction.
10. Operator dashboard: mobile-friendly status, discovery queue, watchlist, positions, settings, audit history, readiness diagnostics, and stop control.
11. Profit-sweep planner: eligibility and idempotency only; no signing or transfer executor.

## Processing guarantees
- Events and execution requests may be duplicated, delayed, reordered, or missed.
- Use stable event identifiers and idempotency keys.
- Persist events and checkpoints before acknowledging progress.
- Paper signal attempts persist retry state with backoff; a durable fill is recovered before an event is acknowledged after a crash.
- Source sells use the source position immediately before the source event and the copied trader's durable position to mirror partial exits.
- The engine processes new buys only for currently qualified followed traders; risk-reducing sells may still be processed for demoted/disqualified traders with copied inventory.
- Do not assume a simple request/response serverless handler is an always-on low-latency trading engine.
- Observe, paper, and live modes remain separate. Live is disabled.

## Security boundaries
- Dedicated limited-capital trading wallet only; never use the primary wallet as bot signer.
- Signing and key management remain unresolved and require review.
- Keep secrets outside source control and application logs.
- Live execution and automated withdrawals remain disabled until explicit authorization.
- Profit sweeps must use realized, settled ledger profit, preserve reserves, use a verified allowlisted destination, and be idempotent.

## Deployment validation
The source-event-to-paper-order implementation is unit-tested and typechecked, but the deployed Cloudflare Worker is not yet synchronized with GitHub source. The Worker public route is not enabled, the admin token is not configured, and the alarm-driven paper path has not received production end-to-end validation. Apply migrations and verify bindings, provider secrets, readiness, event processing, replay, and recovery before enabling paper mode.
