# Decisions and open questions

## Confirmed product requirements
- V1 is Solana trader discovery and copy trading.
- Trader evaluation uses a rolling five-day window.
- Maximum three active traders is a proposed initial operating limit.
- Copy source allocation proportionally, constrained by our own caps.
- Mirror partial and full exits.
- Disqualify after three consecutive losing trades.
- Independently disqualify at 50% giveback from the accumulated-profit high-water mark.
- Never lower the profit high-water mark during a drawdown.
- Observe-only and paper trading precede live execution.
- Live mode is disabled by default and requires explicit operator approval.
- Use a dedicated trading wallet, separate from the primary wallet.
- Profit withdrawals are desired but disabled until configured and separately authorized.
- Momentum and sniping are later independent strategies, not V1.

## Unresolved — do not invent values
- Minimum trade sample and trader qualification thresholds.
- Candidate scoring formula and ranking weights.
- Numeric portfolio risk limits: daily loss, drawdown, position, token, aggregate, and trader exposure.
- Data/indexer provider and historical coverage.
- Position reconstruction across protocols and accounts.
- Safe replacement policy when positions remain open.
- Exact action for already-open copied positions after trader disqualification: source-exit-only versus forced liquidation, trigger timing, quote freshness, and failure handling. Current paper processor blocks new buys for disqualified traders and continues mirroring source sells; it does not yet force-close remaining copied inventory.
- Stale/illiquid trade handling and minimum expected edge.
- Signing and key-management architecture.
- Production runtime and persistence selection.
- Profit-sweep trigger, transfer amount, reserve, verified destination, and repeat/re-arm policy.

## Implementation notes
- Three-loss and 50% giveback checks are pure domain logic with unit tests.
- Giveback is persisted profit peak minus current net PnL. The caller must preserve the historical peak and supply consistent net PnL.
- Position sizing requires explicit caps from configuration.
- No domain function submits transactions or manages wallets.
