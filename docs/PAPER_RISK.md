# Paper portfolio risk gate

The paper copy-execution boundary applies portfolio-wide controls to every new buy. A caller cannot bypass this gate by passing an already sized copy plan.

Required inputs are live, quote-denominated values: current equity, cash, daily net PnL, peak equity, aggregate open exposure, and exposure attributed to the token, source trader, and proposed position. The gate also requires explicit configured limits for daily loss, portfolio drawdown, aggregate exposure, per-token exposure, per-trader exposure, per-position exposure, and minimum operating reserve.

The gate returns the tightest remaining notional capacity across all exposure caps and available cash above reserve. The copy executor additionally reserves estimated fixed and basis-point fees before requesting a Jupiter quote. If the global stop is engaged, a loss/drawdown limit is reached, or no capacity remains, a buy is skipped before a D1 order is created.

Sells are risk-reducing and are not blocked by the buy gate; they still must pass quote freshness, fee, inventory, and execution-integrity checks. The Durable Object paper signal processor now connects the gate to normalized source swaps. It builds a portfolio snapshot from trader-attributed durable fills, reconciles positions against simulator inventory, obtains fresh liquidation-side Jupiter quotes, and computes total/token/trader/position exposure plus UTC daily PnL and lifetime peak equity. Stale quotes, expired source signals, ledger mismatch, incomplete source history, and unavailable event-time source equity fail closed.

The global stop is initialized as engaged. This blocks new buys but deliberately does not block mirrored sells. The operator must explicitly resume before new paper buys can be accepted. Live execution is not available.
