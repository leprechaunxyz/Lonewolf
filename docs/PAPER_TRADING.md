# Paper execution

Paper execution uses timestamped price quotes and explicit simulated slippage/fees. The quote-only Jupiter adapter obtains amount-specific buy/sell prices using token decimals; it never requests a transaction payload, signs, or broadcasts. The risk-approved copy-plan executor applies a configured price-impact ceiling, simulated slippage, and basis-point plus fixed fees before recording the fill. The executor applies adverse slippage to both sides, enforces cash and inventory constraints, and tracks average-cost positions and realized PnL.

It has no wallet, RPC, signer, or transaction-broadcast capability. A stale or future-dated price quote is rejected. Paper results must never be presented as real fills or real portfolio performance.

Persistent order/fill storage includes deterministic replay of every recorded fill. If persistence fails after the in-memory simulator has applied a fill, the runtime rebuilds itself from the durable ledger; if replay also fails, the runtime is poisoned and blocks further orders. A filled order missing from the current isolate is replayed from D1 before an idempotent response is returned. On restart, a durable fill row is authoritative even if the parent order status was not updated; planned orders with no fill are cancelled. Sells whose simulated fees exceed gross proceeds are rejected before mutating the position.

The quote provider and copy-plan executor are implemented and tested as components, but they are not yet wired into the background engine. Production paper mode still needs source-equity valuation policy approval, complete signal-to-order orchestration, portfolio reconciliation, and end-to-end recovery tests before it can run unattended.
