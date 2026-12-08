# Five-day trader evaluation

Trader analytics are computed from completed, normalized round-trip trades in a rolling five-day window. Open positions are tracked separately and must not be treated as realized wins or losses.

## Metrics
- Completed trade count and win/loss count.
- Win rate.
- Gross and net PnL in a consistent quote asset.
- Attributable fees.
- Profit factor.
- Maximum peak-to-trough drawdown on the ordered net-PnL curve.
- Current consecutive losing-trade count.
- Aggregate net return relative to entry notional.

## Qualification
Qualification thresholds are explicit configuration, not constants in the code. Required values include minimum sample size, minimum net PnL, minimum win rate, and maximum drawdown fraction. The three-consecutive-loss disqualification remains a separate hard rule.

## Candidate scoring
Scoring is a separate, explainable weighted model. All five weights and normalization targets must be supplied explicitly; weights must sum to one. Components are return, win rate, profit factor, drawdown quality, and sample reliability. The scoring module contains no default weights or targets. Persist the component breakdown with each score so the operator can understand why wallets rank as they do.

## Data requirements
Only completed trades with trustworthy cost basis and realized net PnL qualify. The upstream reconstruction process must handle partial fills, multi-hop swaps, quote-asset normalization, fees, token decimals, failed transactions, and incomplete history. If the provider cannot establish a complete trade, it must be excluded or marked uncertain rather than counted as a win.
