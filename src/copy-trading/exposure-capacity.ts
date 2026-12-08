export interface CopyExposureSnapshot {
 positionExposureQuote:number;
 tokenExposureQuote:number;
 traderExposureQuote:number;
 totalOpenExposureQuote:number;
}
export interface CopyExposureLimits {
 maxPositionExposureQuote:number;
 maxTokenExposureQuote:number;
 maxTraderExposureQuote:number;
 maxTotalOpenExposureQuote:number;
}
export interface CopyExposureCapacity {
 positionRemainingQuote:number;
 tokenRemainingQuote:number;
 traderRemainingQuote:number;
 portfolioRemainingQuote:number;
 maxAllowedNotionalQuote:number;
 limitingDimensions:Array<"position"|"token"|"trader"|"portfolio">;
}

/** Computes remaining room under every configured cap; no implicit defaults or disabled zero caps. */
export function calculateCopyExposureCapacity(
 snapshot:CopyExposureSnapshot,limits:CopyExposureLimits
):CopyExposureCapacity{
 for(const [key,value] of Object.entries(snapshot)){
  if(!Number.isFinite(value)||value<0)throw new RangeError(key+" must be finite and non-negative");
 }
 for(const [key,value] of Object.entries(limits)){
  if(!Number.isFinite(value)||value<=0)throw new RangeError(key+" must be finite and greater than zero");
 }
 const remaining={
  position:Math.max(0,limits.maxPositionExposureQuote-snapshot.positionExposureQuote),
  token:Math.max(0,limits.maxTokenExposureQuote-snapshot.tokenExposureQuote),
  trader:Math.max(0,limits.maxTraderExposureQuote-snapshot.traderExposureQuote),
  portfolio:Math.max(0,limits.maxTotalOpenExposureQuote-snapshot.totalOpenExposureQuote)
 };
 const maxAllowedNotionalQuote=Math.min(...Object.values(remaining));
 const limitingDimensions=(Object.entries(remaining) as Array<[keyof typeof remaining,number]>)
  .filter(([,value])=>Math.abs(value-maxAllowedNotionalQuote)<=1e-9)
  .map(([key])=>key);
 return {
  positionRemainingQuote:remaining.position,tokenRemainingQuote:remaining.token,
  traderRemainingQuote:remaining.trader,portfolioRemainingQuote:remaining.portfolio,
  maxAllowedNotionalQuote,limitingDimensions
 };
}
