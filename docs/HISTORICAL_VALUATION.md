# Historical valuation providers

## Current implementation

- Jupiter Price API supplies current spot prices for the authenticated current-equity endpoint.
- Helius DAS supplies current owner inventory and native SOL balances.
- Birdeye adapters now expose:
  - historical token USD price at a Unix timestamp;
  - historical wallet net-worth details at hourly checkpoints.

The authenticated `POST /api/portfolio/historical-equity` endpoint retrieves and persists a wallet's hourly historical equity in the configured base quote; `GET /api/portfolio/historical-equity` lists stored checkpoints. Existing checkpoints are reused before provider calls to avoid repeat API charges. The endpoint requires `BIRDEYE_API_KEY` and an active watchlist wallet.

The Birdeye wallet net-worth endpoint is documented as Solana-only, with `1h` snapshots limited to the previous seven days. It returns per-asset balance, historical USD price, and USD value; requests are paginated with up to 100 assets per page. The provider documents a 40 compute-unit cost per request. This is a paid-provider dependency whose plan access and account limits must be verified before production use.

## Precision boundary

Birdeye's hourly wallet snapshot is not an exact event-time balance. It may be up to one hour before the source swap. The historical token-price endpoint can price a mint at the swap timestamp, but it does not reconstruct the source wallet's exact holdings at that timestamp.

Therefore:
- The historical-price adapter may be used to value a quote asset at an event timestamp, subject to provider coverage.
- The hourly wallet-net-worth adapter is suitable for research, diagnostics, and a clearly labelled hourly approximation.
- Neither adapter is currently wired into copy-order sizing.
- Do not describe hourly source equity as exact event-time equity.
- Do not submit a copy order if the source-equity basis is missing, stale, incomplete, or not in the same valuation currency.

## Credentials and cost controls

The adapters require a Birdeye API key and make read-only requests. No key is embedded in the repository and no paid account has been configured by this code change. Cache wallet/hour checkpoints by wallet and hour, and cache token/time prices by mint and timestamp, so retries and repeated swaps do not multiply provider usage. Respect provider rate limits and return an explicit incomplete state on quota, authorization, timeout, or missing-data errors.

## References

- Birdeye wallet net-worth details: https://docs.birdeye.so/reference/get-wallet-v2-net-worth-details
- Birdeye pricing and compute units: https://docs.birdeye.so/docs/pricing
- Birdeye historical price API reference: https://docs.birdeye.so/reference/get_defi-historical-price-unix
