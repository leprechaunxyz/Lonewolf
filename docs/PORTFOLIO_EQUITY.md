# Portfolio equity valuation

The authenticated `POST /api/portfolio/snapshot` endpoint (also available as `POST /api/portfolio/equity`) returns and persists a current owner-inventory valuation in the configured `base_quote_mint`. The dashboard exposes a manual snapshot action for active watchlist wallets.

Request body:

```json
{"walletAddress":"<Solana wallet address>"}
```

The authenticated `POST /api/portfolio/snapshot` endpoint additionally requires the wallet to be on the active watchlist and persists complete snapshots in D1. Snapshot rows are immutable at one-second timestamp resolution: a conflicting valuation for the same wallet, quote, and second is rejected rather than silently replacing history. `GET /api/portfolio/snapshots` lists the latest persisted snapshot per wallet and quote.

The endpoint reads current fungible balances and native SOL through the read-only Helius DAS client, then converts current prices from Jupiter Price API into the configured quote asset. The Helius API key is required; the Jupiter API key is optional and passed through when configured.

## Fail-closed behavior

- Every page of the DAS owner inventory is fetched, up to a hard cap of 10 pages (10,000 assets). A reported total mismatch, duplicate/excess page, or incomplete pagination rejects the valuation.
- Missing or invalid token balances, unsupported non-fungible assets, missing prices, and an unpriced base quote reject the valuation.
- No partial equity total is returned as complete.
- The response is a point-in-time spot valuation, not historical event-time valuation. It must not be used to rewrite historical trader PnL.
- The endpoint is read-only. It does not sign, trade, or transfer assets.

## Integration boundary

The valuation primitive and authenticated API endpoint are implemented and tested. Copy planning still requires an orchestration layer that obtains fresh, complete equity snapshots for both the source trader and the dedicated LONE WOLF wallet, checks snapshot freshness, and supplies the resulting values to proportional sizing. Until that orchestration is wired and tested, this endpoint alone does not authorize or trigger copy orders.

A wallet containing NFTs or other unsupported asset interfaces is deliberately marked incomplete rather than having those assets silently valued at zero. This is conservative and may require a later explicit asset-valuation policy.
