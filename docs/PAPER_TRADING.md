# Paper execution

Paper execution uses caller-supplied, timestamped price quotes and explicit simulated slippage/fees. It applies adverse slippage to both sides, enforces cash and inventory constraints, records idempotent fills, and tracks average-cost positions and realized PnL.

It has no wallet, RPC, signer, or transaction-broadcast capability. A stale or future-dated price quote is rejected. Paper results must never be presented as real fills or real portfolio performance.

Persistent order/fill storage now includes deterministic replay of every recorded fill. On restart, reconciliation treats a durable fill row as authoritative even if the process stopped before updating its parent order status; planned orders with no fill are cancelled rather than replayed as executions. This recovery primitive is implemented and tested, but it is not yet wired into an unattended paper-trading engine. Production paper mode still needs a live market-price adapter, end-to-end order orchestration, restart recovery integration, and reconciliation tests before it can run unattended.
