# Copy planning semantics

## Entries
For a source buy, calculate the source allocation fraction as source trade notional divided by the source portfolio equity at the time of the trade. Apply that fraction to our portfolio equity. Then cap the resulting quote notional against our remaining approved risk capacity and convert to token quantity using a fresh execution price.

The source's absolute trade size is never copied directly.

## Exits
For a source sell, calculate the fraction of the source's pre-sell position that was closed. Apply that same fraction to our current copied position. This mirrors partial exits proportionally even when our entry was capped or filled at a different size.

## Safety gates
New buys are skipped if the source trader is disqualified or portfolio risk blocks new exposure. Sells are not blocked by exposure-opening limits; emergency exit behavior must be separately orchestrated and verified. This planner does not submit transactions, choose slippage, or bypass a global kill switch.

## Open execution requirements
Execution price freshness, maximum quote age, price impact, slippage, minimum notional, token safety policy, priority fees, transaction simulation, retry policy, and partial-fill reconciliation must be implemented before any live order routing.
