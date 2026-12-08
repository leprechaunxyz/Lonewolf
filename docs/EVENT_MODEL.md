# Canonical Solana activity and position ledger

## Provider adapter boundary
RPC/indexer-specific transaction parsing belongs in provider adapters, not in the portfolio domain. Adapters must resolve swaps and inner instructions into canonical events with stable event IDs, transaction signature, slot, event index, timestamp, wallet, classification, token/quote amounts, and attributable fees.

## Classification
Only normalized `swap_trade` events affect positions. Transfers, liquidity operations, airdrops, staking, and unknown activity are retained as ignored events for auditability. A provider adapter must not label a transaction a trade merely because token balances changed; it must classify the economic action from transaction instructions and balance deltas.

## Ordering and idempotency
- Event IDs must be stable across provider retries and backfills.
- Apply events in ascending slot and event-index order.
- Duplicate IDs are ignored.
- Out-of-order events are rejected; the ingestion layer must replay from a safe checkpoint rather than patching a partially reconstructed ledger.
- Oversells are rejected as incomplete history or invalid normalization.

## Accounting
The initial ledger uses average cost per wallet/source-trader/token/quote-asset relationship. Buy fees increase cost basis; sell fees reduce realized proceeds. Realized PnL is reported in the quote asset. This is a deterministic initial accounting method, not a claim that every token or protocol can be fully reconstructed. Token decimals, transfer attribution, rebasing assets, multi-hop route fees, and cross-quote conversion need adapter-level treatment and dedicated tests before live use.

## Important limitation
This is not yet a production-grade on-chain parser. It consumes canonical events from a trusted adapter. Historical completeness and cost basis must be validated against independent sources before this ledger can qualify or copy a trader.
