# Paper portfolio risk gate

The paper copy-execution boundary applies portfolio-wide controls to every new buy. A caller cannot bypass this gate by passing an already sized copy plan.

Required inputs are live, quote-denominated values: current equity, cash, daily net PnL, peak equity, aggregate open exposure, and exposure attributed to the token, source trader, and proposed position. The gate also requires explicit configured limits for daily loss, portfolio drawdown, aggregate exposure, per-token exposure, per-trader exposure, per-position exposure, and minimum operating reserve.

The gate returns the tightest remaining notional capacity across all exposure caps and available cash above reserve. The copy executor additionally reserves estimated fixed and basis-point fees before asking Jupiter for a quote. If the global stop is engaged, a loss/drawdown limit is reached, or no capacity remains, a buy is skipped before a quote or D1 order is created.

Sells are risk-reducing and are not blocked by the buy gate; they still must pass quote freshness, fee, inventory, and execution-integrity checks. The gate is implemented as a pure component. A paper risk-snapshot builder now reconstructs trader-attributed inventory from durable fills, checks reconciliation against simulator inventory, obtains fresh liquidation-side quotes, and calculates the risk inputs. Event-time source equity is resolved only from a complete checkpoint at or before the source trade; missing, later, or stale checkpoints are rejected rather than replaced with current equity. The risk gate and snapshot builder are not yet connected to an unattended source-event-to-order loop. Live execution is not available.
