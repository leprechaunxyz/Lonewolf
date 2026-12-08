# Price data and fee conversion

The Jupiter Price API v3 adapter provides batched USD prices for up to 50 Solana mints. It rejects malformed responses and omits absent or non-positive prices; safety-sensitive callers must treat a missing price as unavailable rather than substitute zero or a guessed stablecoin peg.

The adapter returns current spot prices only. These values must not be used to convert historical SOL network fees for past trades. Historical fee conversion requires a price observation aligned to the transaction block time. Until that source is implemented, USDC/USDT-quoted swaps remain unknown for net-PnL calculations. The adapter is reserved for current market valuation and future paper-quote workflows.

Price observations need a freshness policy and should be persisted with their source and observation time. This adapter does not claim oracle-grade guarantees or supply executable swap quotes.
