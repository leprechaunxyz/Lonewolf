# Copy planning semantics

## Entries
For a source buy, calculate the source allocation fraction as source trade notional divided by the source portfolio equity at the time of the trade. Apply that fraction to our portfolio equity. Then cap the resulting quote notional against our remaining approved risk capacity and convert to token quantity using a fresh execution price.

The source's absolute trade size is never copied directly.

`calculateCopyExposureCapacity` computes remaining room independently for the position, token, source trader, and total portfolio caps. `planRiskBoundedCopyBuy` feeds the smallest remaining capacity into proportional sizing and returns the limiting dimension(s). All four numeric limits must be explicitly configured; zero or missing limits are not interpreted as unlimited.

## Exits
For a source sell, calculate the fraction of the source's pre-sell position that was closed. Apply that same fraction to our current copied position. This mirrors partial exits proportionally even when our entry was capped or filled at a different size.

## Safety gates
New buys are skipped if the source trader is disqualified or portfolio risk blocks new exposure. Sells are not blocked by exposure-opening limits; emergency exit behavior must be separately orchestrated and verified. This planner does not submit transactions, choose slippage, or bypass a global kill switch.

## Open execution requirements
Historical source-equity valuation at the source trade timestamp is still a blocker for accurate proportional sizing. The Birdeye wallet adapter currently provides only hourly checkpoints, not exact event-time balances, and is not wired into this planner. Current equity snapshots are point-in-time only. Execution price freshness, maximum quote age, price impact, slippage, minimum notional, token safety policy, priority fees, transaction simulation, retry policy, and partial-fill reconciliation must be implemented before any live order routing.
