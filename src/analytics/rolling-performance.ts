export const TRADER_EVALUATION_WINDOW_MS = 5 * 24 * 60 * 60 * 1000;

export interface CompletedTrade {
  tradeId: string;
  traderAddress: string;
  closedAt: number;
  netPnlQuote: number;
  grossPnlQuote: number;
  feesQuote: number;
  entryNotionalQuote: number;
}

export interface RollingTraderPerformance {
  traderAddress: string;
  windowStart: number;
  windowEnd: number;
  completedTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  grossPnlQuote: number;
  netPnlQuote: number;
  feesQuote: number;
  profitFactor: number | null;
  maxDrawdownQuote: number;
  maxDrawdownFraction: number;
  consecutiveLosses: number;
  averageReturnFraction: number;
}

export interface TraderQualificationRules {
  minimumCompletedTrades: number;
  minimumNetPnlQuote: number;
  minimumWinRate: number;
  maximumDrawdownFraction: number;
}

export interface TraderQualification {
  qualified: boolean;
  reasons: string[];
}

export function analyzeRollingPerformance(
  trades: CompletedTrade[],
  traderAddress: string,
  asOf: number
): RollingTraderPerformance {
  if (!Number.isFinite(asOf) || asOf < 0) throw new RangeError("asOf must be a non-negative timestamp");
  const windowStart = asOf - TRADER_EVALUATION_WINDOW_MS;
  const relevant = trades
    .filter((trade) => trade.traderAddress === traderAddress && trade.closedAt >= windowStart && trade.closedAt <= asOf)
    .sort((a, b) => a.closedAt - b.closedAt || a.tradeId.localeCompare(b.tradeId));

  const ids = new Set<string>();
  for (const trade of relevant) {
    if (!trade.tradeId || ids.has(trade.tradeId)) throw new Error("Trade IDs must be non-empty and unique within the evaluation window");
    ids.add(trade.tradeId);
    for (const [key, value] of Object.entries({
      closedAt: trade.closedAt, netPnlQuote: trade.netPnlQuote, grossPnlQuote: trade.grossPnlQuote,
      feesQuote: trade.feesQuote, entryNotionalQuote: trade.entryNotionalQuote
    })) {
      if (!Number.isFinite(value)) throw new RangeError(key + " must be finite");
    }
    if (trade.entryNotionalQuote <= 0 || trade.feesQuote < 0) throw new RangeError("Trade notional must be positive and fees non-negative");
    const expectedNet=trade.grossPnlQuote-trade.feesQuote;
    if(Math.abs(trade.netPnlQuote-expectedNet)>1e-8*Math.max(1,Math.abs(trade.netPnlQuote),Math.abs(expectedNet)))throw new RangeError("Trade net PnL does not reconcile with gross PnL and fees");
  }

  let grossPnlQuote = 0;
  let netPnlQuote = 0;
  let feesQuote = 0;
  let wins = 0;
  let losses = 0;
  let positiveSum = 0;
  let negativeSum = 0;
  let equityCurve = 0;
  let highWater = 0;
  let maxDrawdownQuote = 0;
  let maxDrawdownFraction = 0;
  let consecutiveLosses = 0;

  for (const trade of relevant) {
    grossPnlQuote += trade.grossPnlQuote;
    netPnlQuote += trade.netPnlQuote;
    feesQuote += trade.feesQuote;
    if (trade.netPnlQuote > 0) {
      wins += 1;
      positiveSum += trade.netPnlQuote;
    } else if (trade.netPnlQuote < 0) {
      losses += 1;
      negativeSum += Math.abs(trade.netPnlQuote);
    }
    equityCurve += trade.netPnlQuote;
    highWater = Math.max(highWater, equityCurve);
    const drawdownQuote = highWater - equityCurve;
    maxDrawdownQuote = Math.max(maxDrawdownQuote, drawdownQuote);
    if (highWater > 0) maxDrawdownFraction = Math.max(maxDrawdownFraction, Math.min(1, drawdownQuote / highWater));
  }

  for (let i = relevant.length - 1; i >= 0; i -= 1) {
    const pnl = relevant[i]!.netPnlQuote;
    if (pnl >= 0) break;
    consecutiveLosses += 1;
  }

  const completedTrades = relevant.length;
  const totalNotional = relevant.reduce((sum, trade) => sum + trade.entryNotionalQuote, 0);
  return {
    traderAddress,
    windowStart,
    windowEnd: asOf,
    completedTrades,
    wins,
    losses,
    winRate: completedTrades > 0 ? wins / completedTrades : 0,
    grossPnlQuote,
    netPnlQuote,
    feesQuote,
    profitFactor: negativeSum > 0 ? positiveSum / negativeSum : positiveSum > 0 ? null : 0,
    maxDrawdownQuote,
    maxDrawdownFraction,
    consecutiveLosses,
    averageReturnFraction: totalNotional > 0 ? netPnlQuote / totalNotional : 0
  };
}

export function qualifyTrader(
  performance: RollingTraderPerformance,
  rules: TraderQualificationRules
): TraderQualification {
  if (!Number.isInteger(rules.minimumCompletedTrades) || rules.minimumCompletedTrades < 1) {
    throw new RangeError("minimumCompletedTrades must be a positive integer");
  }
  for (const [key, value] of Object.entries({
    minimumNetPnlQuote: rules.minimumNetPnlQuote,
    minimumWinRate: rules.minimumWinRate,
    maximumDrawdownFraction: rules.maximumDrawdownFraction
  })) {
    if (!Number.isFinite(value)) throw new RangeError(key + " must be finite");
  }
  if (rules.minimumWinRate < 0 || rules.minimumWinRate > 1 ||
      rules.maximumDrawdownFraction < 0 || rules.maximumDrawdownFraction > 1) {
    throw new RangeError("Win rate and drawdown thresholds must be between zero and one");
  }

  const reasons: string[] = [];
  if (performance.completedTrades < rules.minimumCompletedTrades) reasons.push("insufficient_trade_sample");
  if (performance.netPnlQuote < rules.minimumNetPnlQuote) reasons.push("net_profit_below_threshold");
  if (performance.winRate < rules.minimumWinRate) reasons.push("win_rate_below_threshold");
  if (performance.maxDrawdownFraction > rules.maximumDrawdownFraction) reasons.push("drawdown_above_threshold");
  if (performance.consecutiveLosses >= 3) reasons.push("three_consecutive_losses");
  return { qualified: reasons.length === 0, reasons };
}
