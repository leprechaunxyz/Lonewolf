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
- Candidate scoring formula and ranking weights. Automatic discovery-to-monitoring of newly discovered swap signers is approved; monitoring does not bypass five-day evaluation, qualification, or following risk gates.
- Numeric portfolio risk limits: daily loss, drawdown, position, token, aggregate, and trader exposure.
- Qualification scoring is implemented as a configurable weighted model, but the formula/weights/targets and minimum qualification thresholds remain unapproved and unset; do not treat the current code defaults as an operator decision.
- Helius is the selected transaction-history/indexing provider; Birdeye supplies historical valuation and token-safety data, and Jupiter supplies quote-only execution pricing. Historical coverage and provider limitations still require operational validation.
- Position reconstruction is implemented for supported parsed swap flows and quote-normalized ledger events. Coverage across protocols/accounts remains incomplete; unsupported transfers, LP actions, and unexplained balance changes fail closed and are excluded from trusted PnL.
- Safe replacement policy when positions remain open.
- Paper-mode behavior is implemented: a disqualified trader's remaining trader-attributed positions are force-closed using fresh quote-only Jupiter pricing and simulated execution. Failed/unquotable exits remain open and retry with capped exponential backoff; source exits that close the position first are reconciled. This is not a live liquidation implementation. Live transaction failure handling, slippage/impact policy under stressed liquidity, and live-mode authorization remain unresolved and must be validated separately.
- Stale/illiquid trade handling and minimum expected edge.
- Signing and key-management architecture for a dedicated trading wallet.
- Production runtime/persistence is selected as Cloudflare Workers + Durable Objects + D1; operational deployment, secrets, routing, and migration-history baseline remain incomplete.
- Profit-sweep trigger, transfer amount, reserve, verified destination, and repeat/re-arm policy.

## Implementation notes
- Three-loss and 50% giveback checks are pure domain logic with unit tests.
- Giveback is persisted profit peak minus current net PnL. The caller must preserve the historical peak and supply consistent net PnL.
- Position sizing requires explicit caps from configuration.
- No domain function submits transactions or manages wallets.


## Operator clarification — 2026-12-09
- Paper-trading validation must use real Solana chain activity, real discovered wallets, real source swaps, and real market quotes with virtual capital only. No synthetic trades, hand-picked trader seed list, or arbitrary demo-only candidate subset.
- Newly discovered valid trader wallets are to be added automatically to the monitored candidate pool. This is not automatic following: five-day history completeness, scoring/qualification, active-trader selection, and all risk/disqualification checks remain mandatory.
- The operator dashboard must show marked paper account equity and total net PnL, realized and unrealized PnL, daily PnL, cash, fees, open positions, and the timestamp/health of the latest mark. Stale or missing marks must be explicit.
- Virtual starting capital, quote asset, scoring/qualification policy, numeric portfolio limits, and simulation assumptions remain unresolved. Do not silently assign proposed values as approved settings.
