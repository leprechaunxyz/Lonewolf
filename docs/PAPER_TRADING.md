# Paper execution

Paper execution uses caller-supplied, timestamped price quotes and explicit simulated slippage/fees. It applies adverse slippage to both sides, enforces cash and inventory constraints, records idempotent fills, and tracks average-cost positions and realized PnL.

It has no wallet, RPC, signer, or transaction-broadcast capability. A stale or future-dated price quote is rejected. Paper results must never be presented as real fills or real portfolio performance.

Production paper mode still needs persistent state, a market-price adapter, transaction-like order state transitions, restart recovery, and reconciliation tests before it can run unattended.
