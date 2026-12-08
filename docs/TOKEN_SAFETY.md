# Token safety screening

The Jupiter Tokens API V2 adapter retrieves mint metadata, decimals, verification status, Organic Score, liquidity, and available audit flags. Token safety is a separate policy gate. It requires explicit operator-supplied thresholds for verification, minimum Organic Score, minimum liquidity, mint/freeze authority, holder concentration, and provider suspicious flags.

No threshold is embedded as a product default because the token-risk policy has not been approved. A missing token record or missing critical audit data must be treated as unknown and blocked from live execution until a policy defines the acceptable behavior. Token metadata is a screening signal, not a guarantee that a token is safe or liquid.
