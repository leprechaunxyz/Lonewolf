export interface PaperPortfolioRiskSnapshot {
 equityQuote:number;
 cashQuote:number;
 dailyNetPnlQuote:number;
 peakEquityQuote:number;
 totalOpenExposureQuote:number;
 tokenOpenExposureQuote:number;
 traderOpenExposureQuote:number;
 positionOpenExposureQuote:number;
}
export interface PaperPortfolioRiskLimits {
 maxDailyLossQuote:number;
 maxPortfolioDrawdownFraction:number;
 maxTotalOpenExposureQuote:number;
 maxTokenExposureQuote:number;
 maxTraderExposureQuote:number;
 maxPositionExposureQuote:number;
 minimumOperatingReserveQuote:number;
}
export interface PaperBuyRiskDecision {
 allowed:boolean;
 maximumAdditionalNotionalQuote:number;
 reasons:string[];
}
/** Evaluates new paper exposure only. It never blocks risk-reducing sells. */
export function evaluatePaperBuyRisk(
 snapshot:PaperPortfolioRiskSnapshot,limits:PaperPortfolioRiskLimits,globalStopEngaged:boolean
):PaperBuyRiskDecision{
 const fields={...snapshot,...limits};
 for(const [key,value] of Object.entries(fields)){
  if(!Number.isFinite(value)||value<0)throw new RangeError(key+" must be finite and non-negative");
 }
 if(snapshot.peakEquityQuote<snapshot.equityQuote)throw new RangeError("peakEquityQuote cannot be below current equity");
 if(snapshot.cashQuote>snapshot.equityQuote+1e-9)throw new RangeError("cashQuote cannot exceed portfolio equity");
 const reasons:string[]=[];
 if(globalStopEngaged)reasons.push("global_stop_engaged");
 if(snapshot.dailyNetPnlQuote<=-limits.maxDailyLossQuote)reasons.push("daily_loss_limit_reached");
 const drawdown=snapshot.peakEquityQuote>0?(snapshot.peakEquityQuote-snapshot.equityQuote)/snapshot.peakEquityQuote:0;
 if(drawdown>=limits.maxPortfolioDrawdownFraction&&limits.maxPortfolioDrawdownFraction>0)reasons.push("portfolio_drawdown_limit_reached");
 const capacities=[
  limits.maxTotalOpenExposureQuote-snapshot.totalOpenExposureQuote,
  limits.maxTokenExposureQuote-snapshot.tokenOpenExposureQuote,
  limits.maxTraderExposureQuote-snapshot.traderOpenExposureQuote,
  limits.maxPositionExposureQuote-snapshot.positionOpenExposureQuote,
  snapshot.cashQuote-limits.minimumOperatingReserveQuote
 ];
 const maximumAdditionalNotionalQuote=Math.max(0,Math.min(...capacities));
 if(maximumAdditionalNotionalQuote<=0)reasons.push("no_exposure_capacity_or_operating_reserve");
 return {allowed:reasons.length===0,maximumAdditionalNotionalQuote:reasons.length===0?maximumAdditionalNotionalQuote:0,reasons};
}
