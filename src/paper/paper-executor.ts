export type PaperSide = "buy" | "sell";
export interface PaperOrderRequest {
  idempotencyKey: string;
  side: PaperSide;
  tokenMint: string;
  quoteMint: string;
  tokenQuantity: number;
  referencePriceQuote: number;
  quoteTimestamp: number;
  now: number;
  maxQuoteAgeMs: number;
  simulatedSlippageBps: number;
  feeQuote: number;
}
export interface PaperFill {
  idempotencyKey: string;
  side: PaperSide;
  tokenMint: string;
  quoteMint: string;
  tokenQuantity: number;
  executionPriceQuote: number;
  notionalQuote: number;
  feeQuote: number;
  realizedPnlQuote: number;
  filledAt: number;
  mode: "paper";
}
export interface PaperPosition {
  tokenMint: string;
  quoteMint: string;
  quantity: number;
  costBasisQuote: number;
  averageCostQuote: number;
}
export interface PaperTraderPosition extends PaperPosition { traderAddress:string }
export interface PaperPortfolioSnapshot {
  cashByMint: Record<string, number>;
  positions: PaperPosition[];
  traderPositions: PaperTraderPosition[];
  realizedPnlByQuoteMint: Record<string, number>;
  fills: PaperFill[];
}

/** Deterministic simulation only. This class has no RPC, wallet, or signing capability. */
export class PaperExecutor {
  private readonly cash = new Map<string, number>();
  private readonly positions = new Map<string, PaperPosition>();
  private readonly traderPositions = new Map<string, PaperTraderPosition>();
  private readonly realized = new Map<string, number>();
  private readonly fills = new Map<string, PaperFill>();
  private readonly requestFingerprints = new Map<string, string>();

  constructor(initialCash: Record<string, number>) {
    for (const [mint, amount] of Object.entries(initialCash)) {
      if (!mint || !Number.isFinite(amount) || amount < 0) throw new RangeError("Initial cash balances must be finite and non-negative");
      this.cash.set(mint, amount);
    }
  }

  execute(request: PaperOrderRequest, traderAddress = "default"): PaperFill {
    if(!traderAddress.trim())throw new Error("Paper trader address is required");
    const prior = this.fills.get(request.idempotencyKey);
    const fingerprint = traderAddress + "|" + JSON.stringify(request);
    if (prior) {
      if (this.requestFingerprints.get(request.idempotencyKey) !== fingerprint) {
        throw new Error("Idempotency key was reused with a different order request");
      }
      return { ...prior };
    }
    validateRequest(request);
    if (request.now < request.quoteTimestamp || request.now - request.quoteTimestamp > request.maxQuoteAgeMs) {
      throw new Error("Price quote is stale or from the future");
    }
    if (request.simulatedSlippageBps > 10_000) throw new RangeError("simulatedSlippageBps cannot exceed 10000");

    const slippage = request.simulatedSlippageBps / 10_000;
    const executionPriceQuote = request.referencePriceQuote * (request.side === "buy" ? 1 + slippage : 1 - slippage);
    if (executionPriceQuote <= 0) throw new RangeError("Simulated execution price must be positive");
    const notionalQuote = request.tokenQuantity * executionPriceQuote;
    if(!Number.isFinite(executionPriceQuote)||!Number.isFinite(notionalQuote)||notionalQuote<=0)throw new RangeError("Paper execution price and notional must remain finite and positive");
    if(request.feeQuote>notionalQuote)throw new RangeError("Paper fees cannot exceed gross trade proceeds or notional");
    const key = request.tokenMint + ":" + request.quoteMint;
    const traderKey = traderAddress + "|" + key;
    const current = this.traderPositions.get(traderKey) ?? {
      traderAddress,tokenMint: request.tokenMint, quoteMint: request.quoteMint,
      quantity: 0, costBasisQuote: 0, averageCostQuote: 0
    };
    const aggregate = this.positions.get(key) ?? {
      tokenMint: request.tokenMint, quoteMint: request.quoteMint,
      quantity: 0, costBasisQuote: 0, averageCostQuote: 0
    };
    let realizedPnlQuote = 0;

    if (request.side === "buy") {
      const required = notionalQuote + request.feeQuote;
      const available = this.cash.get(request.quoteMint) ?? 0;
      if (required > available + 1e-12) throw new Error("Insufficient paper cash balance");
      this.cash.set(request.quoteMint, available - required);
      const traderCostBasis = current.costBasisQuote + required;
      const traderQuantity = current.quantity + request.tokenQuantity;
      this.traderPositions.set(traderKey,{...current,quantity:traderQuantity,costBasisQuote:traderCostBasis,averageCostQuote:traderCostBasis/traderQuantity});
      const aggregateCostBasis = aggregate.costBasisQuote + required;
      const aggregateQuantity = aggregate.quantity + request.tokenQuantity;
      this.positions.set(key,{...aggregate,quantity:aggregateQuantity,costBasisQuote:aggregateCostBasis,averageCostQuote:aggregateCostBasis/aggregateQuantity});
    } else {
      if (request.tokenQuantity > current.quantity + 1e-12) throw new Error("Paper sell exceeds open position");
      if (notionalQuote < request.feeQuote) throw new Error("Paper sell fees exceed gross proceeds");
      const releasedCost = current.averageCostQuote * request.tokenQuantity;
      realizedPnlQuote = notionalQuote - request.feeQuote - releasedCost;
      const traderQuantity = Math.max(0, current.quantity - request.tokenQuantity);
      const rawTraderCostBasis=current.costBasisQuote-releasedCost;
      const aggregateQuantity = aggregate.quantity-request.tokenQuantity;
      const rawAggregateCostBasis=aggregate.costBasisQuote-releasedCost;
      if(rawTraderCostBasis < -1e-8 || aggregateQuantity < -1e-9 || rawAggregateCostBasis < -1e-8)throw new Error("Paper trader and aggregate cost basis do not reconcile after sell");
      if(traderQuantity<=1e-12&&rawTraderCostBasis>1e-8)throw new Error("Paper trader cost basis remains after the trader position is closed");
      const traderCostBasis = Math.max(0,rawTraderCostBasis);
      const aggregateCostBasis = Math.max(0,rawAggregateCostBasis);
      if(aggregateQuantity<=1e-12&&aggregateCostBasis>1e-8)throw new Error("Aggregate paper cost basis does not reconcile after trader sell");
      this.traderPositions.set(traderKey,{...current,quantity:traderQuantity,costBasisQuote:traderQuantity>0?traderCostBasis:0,averageCostQuote:traderQuantity>0?traderCostBasis/traderQuantity:0});
      this.positions.set(key,{...aggregate,quantity:Math.max(0,aggregateQuantity),costBasisQuote:aggregateQuantity>0?aggregateCostBasis:0,averageCostQuote:aggregateQuantity>0?aggregateCostBasis/aggregateQuantity:0});
      this.cash.set(request.quoteMint, (this.cash.get(request.quoteMint) ?? 0) + notionalQuote - request.feeQuote);
      this.realized.set(request.quoteMint, (this.realized.get(request.quoteMint) ?? 0) + realizedPnlQuote);
    }

    const fill: PaperFill = {
      idempotencyKey: request.idempotencyKey,
      side: request.side, tokenMint: request.tokenMint, quoteMint: request.quoteMint,
      tokenQuantity: request.tokenQuantity, executionPriceQuote, notionalQuote,
      feeQuote: request.feeQuote, realizedPnlQuote, filledAt: request.now, mode: "paper"
    };
    this.fills.set(request.idempotencyKey, fill);
    this.requestFingerprints.set(request.idempotencyKey, fingerprint);
    return { ...fill };
  }

  snapshot(): PaperPortfolioSnapshot {
    return {
      cashByMint: Object.fromEntries(this.cash),
      positions: [...this.positions.values()].map((position) => ({ ...position })),
      traderPositions: [...this.traderPositions.values()].map((position) => ({ ...position })),
      realizedPnlByQuoteMint: Object.fromEntries(this.realized),
      fills: [...this.fills.values()].map((fill) => ({ ...fill }))
    };
  }
}

function validateRequest(request: PaperOrderRequest): void {
  if (!request.idempotencyKey || !request.tokenMint || !request.quoteMint || request.tokenMint===request.quoteMint) throw new Error("Distinct order identity fields are required");
  if(request.side!=="buy"&&request.side!=="sell")throw new Error("Paper order side must be buy or sell");
  for (const [key, value] of Object.entries({
    tokenQuantity: request.tokenQuantity, referencePriceQuote: request.referencePriceQuote,
    quoteTimestamp: request.quoteTimestamp, now: request.now, maxQuoteAgeMs: request.maxQuoteAgeMs,
    simulatedSlippageBps: request.simulatedSlippageBps, feeQuote: request.feeQuote
  })) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(key + " must be finite and non-negative");
  }
  if (request.tokenQuantity <= 0 || request.referencePriceQuote <= 0 || request.quoteTimestamp<=0 || request.now<=0 || request.maxQuoteAgeMs <= 0 || !Number.isSafeInteger(request.maxQuoteAgeMs) || !Number.isInteger(request.simulatedSlippageBps)) {
    throw new RangeError("Quantity, reference price, and quote age limit must be positive");
  }
}
