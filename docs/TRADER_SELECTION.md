# Five-day trader evaluation

Trader analytics are computed from completed, normalized round-trip trades in a rolling five-day window. Open positions are tracked separately and must not be treated as realized wins or losses.

## Metrics
- Completed trade count and win/loss count.
- Win rate.
- Gross and net PnL in a consistent quote asset.
- Attributable fees.
- Profit factor.
- Maximum peak-to-trough drawdown on the ordered net-PnL curve. The fractional metric is the true drawdown divided by the prior cumulative-profit peak and can exceed 100% when the curve falls below zero; migration 0019 removes the old database upper bound so the full fraction is preserved.
- Current consecutive losing-trade count.
- Aggregate net return relative to entry notional.

## Qualification
Qualification thresholds are explicit configuration, not constants in the code. Required values include minimum sample size, minimum net PnL, minimum win rate, and maximum drawdown fraction. The three-consecutive-loss disqualification remains a separate hard rule.

## Lifetime disqualification state
The rolling five-day score is separate from lifetime trader risk. The rebuild process tracks cumulative realized net PnL per quote asset across all trusted sell events, updates a monotonic profit high-water mark, and counts consecutive losing completed cycles. A trader is disqualified when either three consecutive completed cycles lose or cumulative realized profit gives back at least 50% from its high-water mark. The current safe implementation treats this disqualification as sticky across rebuilds and later recovery; an explicit operator reset/requalification policy remains unresolved, so automatic requalification is not enabled. If wallet or token history is incomplete, the risk state is marked untrusted and the trader cannot qualify; a currently followed trader is demoted back to candidate until history is complete. This prevents incomplete data from being interpreted as a clean risk record.

## Candidate scoring
Scoring is a separate, explainable weighted model. All five weights and normalization targets must be supplied explicitly; weights must sum to one. Components are return, win rate, profit factor, drawdown quality, and sample reliability. The scoring module contains no default weights or targets. It rejects non-finite or negative drawdown, non-finite/out-of-range win rate, invalid trade counts, inconsistent win-rate/count combinations, gross/net PnL that does not reconcile with fees, and impossible profit-factor states rather than turning malformed data into a favorable score. Drawdown above 100% is valid source performance but receives zero drawdown-quality points. Persist the component breakdown with each score so the operator can understand why wallets rank as they do.

## Data requirements
Only completed trades with trustworthy cost basis and realized net PnL qualify. Candidate qualification requires an exact five-day performance window, a fresh performance snapshot (no older than 15 minutes), a recent completed Helius ingestion checkpoint (no older than 15 minutes), and a complete lifetime risk-state record. Invalid scoring weights/targets or qualification thresholds, non-finite/inconsistent PnL or drawdown metrics (including per-trade net/gross/fee reconciliation), missing checkpoints, partial scans, stale data, or incomplete history mark the profile unscored and demote a currently followed profile to candidate. The upstream reconstruction process must handle partial fills, multi-hop swaps, quote-asset normalization, fees, token decimals, failed transactions, and incomplete history. If the provider cannot establish a complete trade, it must be excluded or marked uncertain rather than counted as a win.

## Discovery, monitoring, and following lifecycle

Wallet discovery, monitoring, qualification, and following are separate states. A program scan records swap-program wallet/signature evidence only; discovered addresses are not automatically trusted or copied. An operator adds a discovered wallet to the watchlist before historical and incremental Helius ingestion. Position reconstruction then excludes transfers, LP actions, ambiguous swaps, oversells, and incomplete provider history from trusted performance.

The background engine refreshes every active watchlist wallet each cycle, even when no backfill completed. Ingestion, rebuild, qualification, and following stages are isolated so later safety refreshes can still run after an upstream failure. The selector reads enabled `max_active_traders` and `base_quote_mint`; if either is unset or the configured cap is invalid, all existing followers are demoted rather than retaining stale follow status. Only fresh, fully reconstructed, risk-eligible candidates that remain on the active wallet watchlist and use the currently configured base quote with `qualification_status='qualified'` can be selected. Previously followed wallets are demoted if they are removed from the active watchlist or still carry a different/empty quote mint. Paper signal processing is skipped whenever a core pipeline stage fails or following configuration is incomplete. The highest score wins; ties resolve by net PnL, completed sample, then wallet address. Previously followed traders who no longer qualify or fall outside the cap are demoted to candidate, which stops new copy exposure but does not liquidate existing positions.

`following` means eligible for a future copy signal; it does not mean an order was placed. In GitHub source, paper quote/execution are connected to the Durable Object engine only when paper mode is explicitly configured and the core pipeline is healthy. The deployed Cloudflare Worker is not synchronized with the latest source, and no deployed paper run has been verified. Live execution remains unavailable.
