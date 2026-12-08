# Automated profit sweep policy

The profit-sweep planner is intentionally separate from trade PnL and wallet execution.

A sweep can be planned only when:
- Realized, settled net profit since the last sweep reaches the configured threshold.
- The configured fixed transfer amount does not exceed realized profit.
- Wallet balance after transfer and estimated network fee remains above the operating reserve.
- The destination is explicitly allowlisted.
- Live mode and separate operator authorization are both active.
- The global pause is not engaged.
- The trigger ID has not already been processed.

A sweep does not count as a trading loss and must not reduce the profit-protection high-water mark. It is not allowed to close open positions to raise cash.

No transaction is signed or broadcast by this module. Persistent trigger deduplication, chain confirmation/reconciliation, retry handling, and the still-unresolved repeat/re-arm policy are required before any withdrawal execution can be considered.
