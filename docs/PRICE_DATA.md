# Price data and fee conversion

The Jupiter Price API v3 adapter provides batched USD prices for up to 50 Solana mints. It rejects malformed responses and omits absent or non-positive prices; safety-sensitive callers must treat a missing price as unavailable rather than substitute zero or a guessed stablecoin peg.

For a SOL-denominated network fee on a USDC/USDT-quoted trade, the fee can be converted into the trade's quote asset using:
`feeQuote = feeSOL × SOL_USD / quoteAsset_USD`.

Both prices must be present and positive. If either price is missing, the normalized trade remains unknown and is excluded from PnL rather than understating costs. The optional `JUPITER_API_KEY` is a Worker secret; keyless access is suitable only for low-rate prototyping.

Price observations need a freshness policy and should be persisted with their source and observation time. This adapter does not claim oracle-grade guarantees or supply executable swap quotes.
