import type { RollingTraderPerformance } from "./rolling-performance.js";

export interface TraderScoringWeights {
  return: number;
  winRate: number;
  profitFactor: number;
  drawdown: number;
  sampleReliability: number;
}
export interface TraderScoringTargets {
  targetReturnFraction: number;
  targetProfitFactor: number;
  maximumDrawdownFraction: number;
  minimumTradeSample: number;
}
export interface TraderScore {
  address: string;
  score: number;
  components: {
    return: number;
    winRate: number;
    profitFactor: number;
    drawdown: number;
    sampleReliability: number;
  };
}

/** Explicit weights/targets only; no unapproved ranking defaults are embedded. */
export function scoreTraderCandidate(
  performance: RollingTraderPerformance,
  weights: TraderScoringWeights,
  targets: TraderScoringTargets
): TraderScore {
  const requiredWeightKeys:(keyof TraderScoringWeights)[]=["return","winRate","profitFactor","drawdown","sampleReliability"];
  if(Object.keys(weights).length!==requiredWeightKeys.length||requiredWeightKeys.some(key=>!Object.prototype.hasOwnProperty.call(weights,key)))throw new RangeError("All five scoring weights are required and unknown weights are not allowed");
  const weightEntries = Object.entries(weights) as Array<[keyof TraderScoringWeights, number]>;
  let weightTotal = 0;
  for (const [key, value] of weightEntries) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError("Weight " + key + " must be finite and non-negative");
    weightTotal += value;
  }
  if (Math.abs(weightTotal - 1) > 1e-9) throw new RangeError("Scoring weights must sum to 1");
  if (!Number.isFinite(targets.targetReturnFraction) || targets.targetReturnFraction <= 0 ||
      !Number.isFinite(targets.targetProfitFactor) || targets.targetProfitFactor <= 0 ||
      !Number.isFinite(targets.maximumDrawdownFraction) || targets.maximumDrawdownFraction <= 0 || targets.maximumDrawdownFraction > 1 ||
      !Number.isSafeInteger(targets.minimumTradeSample) || targets.minimumTradeSample < 1) {
    throw new RangeError("Scoring targets must be positive and valid");
  }
  const metrics={averageReturnFraction:performance.averageReturnFraction,winRate:performance.winRate,maxDrawdownFraction:performance.maxDrawdownFraction,completedTrades:performance.completedTrades,grossPnlQuote:performance.grossPnlQuote,netPnlQuote:performance.netPnlQuote,feesQuote:performance.feesQuote,maxDrawdownQuote:performance.maxDrawdownQuote};
  for(const [key,value] of Object.entries(metrics))if(!Number.isFinite(value))throw new RangeError("Performance metric "+key+" must be finite");
  if(performance.feesQuote<0)throw new RangeError("Performance feesQuote must be non-negative");
  if(performance.maxDrawdownQuote<0)throw new RangeError("Performance maxDrawdownQuote must be non-negative");
  if(performance.netPnlQuote>performance.grossPnlQuote+1e-9*Math.max(1,Math.abs(performance.grossPnlQuote)))throw new RangeError("Performance netPnlQuote cannot exceed grossPnlQuote");
  if(Math.abs(performance.netPnlQuote-(performance.grossPnlQuote-performance.feesQuote))>1e-8*Math.max(1,Math.abs(performance.netPnlQuote),Math.abs(performance.grossPnlQuote),performance.feesQuote))throw new RangeError("Performance net PnL does not reconcile with gross PnL and fees");
  if(performance.winRate<0||performance.winRate>1)throw new RangeError("Performance winRate must be between 0 and 1");
  if(performance.maxDrawdownFraction<0)throw new RangeError("Performance maxDrawdownFraction must be non-negative");
  if(!Number.isSafeInteger(performance.completedTrades)||performance.completedTrades<0)throw new RangeError("Performance completedTrades must be a non-negative safe integer");
  for(const [key,value] of Object.entries({wins:performance.wins,losses:performance.losses,consecutiveLosses:performance.consecutiveLosses}))if(!Number.isSafeInteger(value)||value<0||value>performance.completedTrades)throw new RangeError("Performance "+key+" must be a valid trade count");
  const expectedWinRate=performance.completedTrades>0?performance.wins/performance.completedTrades:0;
  if(Math.abs(performance.winRate-expectedWinRate)>1e-9)throw new RangeError("Performance winRate does not reconcile with wins and completedTrades");
  if(performance.wins+performance.losses>performance.completedTrades||performance.consecutiveLosses>performance.losses)throw new RangeError("Performance win/loss counts are inconsistent");
  if(performance.profitFactor!==null&&(!Number.isFinite(performance.profitFactor)||performance.profitFactor<0))throw new RangeError("Performance profitFactor must be null or finite and non-negative");
  if((performance.losses===0&&performance.wins>0&&performance.profitFactor!==null)||(performance.wins===0&&performance.profitFactor!==0)||(performance.wins>0&&performance.losses>0&&(performance.profitFactor===null||performance.profitFactor<=0)))throw new RangeError("Performance profitFactor does not reconcile with win/loss counts");

  const components = {
    return: clamp(performance.averageReturnFraction / targets.targetReturnFraction),
    winRate: clamp(performance.winRate),
    profitFactor: performance.profitFactor === null
      ? 1
      : clamp(performance.profitFactor / targets.targetProfitFactor),
    drawdown: 1 - clamp(performance.maxDrawdownFraction / targets.maximumDrawdownFraction),
    sampleReliability: clamp(performance.completedTrades / targets.minimumTradeSample)
  };
  const score = Object.entries(components).reduce((sum, [key, value]) => {
    return sum + value * weights[key as keyof TraderScoringWeights];
  }, 0) * 100;
  return { address: performance.traderAddress, score, components };
}

export function rankTraderCandidates(scores: TraderScore[]): TraderScore[] {
  return [...scores].sort((a, b) => b.score - a.score || a.address.localeCompare(b.address));
}

function clamp(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
