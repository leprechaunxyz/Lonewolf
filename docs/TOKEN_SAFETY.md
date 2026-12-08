# Token safety screening

The Jupiter Tokens API V2 adapter retrieves mint metadata, decimals, verification status, Organic Score, liquidity, and available audit flags. A read-only Birdeye Solana token-security adapter supplements it with mint/freeze authority state, top-holder concentration, transfer-fee status, mutable metadata, risk score, and token rating. Birdeye fields that are absent or malformed remain explicitly unknown; a missing authority value is never interpreted as renounced. Token safety is a separate policy gate. It requires explicit operator-supplied thresholds for verification, minimum Organic Score, minimum liquidity, mint/freeze authority, holder concentration, and provider suspicious flags.

No threshold is embedded as a product default because the token-risk policy has not been approved. A missing token record or missing critical audit data must be treated as unknown and blocked from live execution until a policy defines the acceptable behavior. Token metadata is a screening signal, not a guarantee that a token is safe or liquid.


The Birdeye-specific policy gate separately supports explicit rejection of enabled transfer fees and mutable metadata, and fails closed when any required Birdeye security field is unknown. These are policy inputs only; the operator must explicitly configure them before any buy-side token approval can use the evidence.
