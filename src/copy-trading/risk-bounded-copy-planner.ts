import {planCopyBuy,type BuyCopyInput,type CopyPlan} from "./copy-planner.js";
import {calculateCopyExposureCapacity,type CopyExposureLimits,type CopyExposureSnapshot,type CopyExposureCapacity} from "./exposure-capacity.js";

export type RiskBoundedCopyBuyInput=Omit<BuyCopyInput,"maxAllowedNotionalQuote"> & {
 exposureSnapshot:CopyExposureSnapshot;
 exposureLimits:CopyExposureLimits;
};
export interface RiskBoundedCopyBuyResult {
 plan:CopyPlan;
 capacity:CopyExposureCapacity;
}

/** Single pure planning boundary combining proportional sizing with all remaining exposure caps. */
export function planRiskBoundedCopyBuy(input:RiskBoundedCopyBuyInput):RiskBoundedCopyBuyResult{
 const capacity=calculateCopyExposureCapacity(input.exposureSnapshot,input.exposureLimits);
 const plan=planCopyBuy({
  sourceTradeNotionalQuote:input.sourceTradeNotionalQuote,
  sourcePortfolioEquityQuote:input.sourcePortfolioEquityQuote,
  ourPortfolioEquityQuote:input.ourPortfolioEquityQuote,
  executionPriceQuotePerToken:input.executionPriceQuotePerToken,
  maxAllowedNotionalQuote:capacity.maxAllowedNotionalQuote,
  traderDisqualified:input.traderDisqualified,
  portfolioAllowsNewExposure:input.portfolioAllowsNewExposure,
  tokenSafetyApproved:input.tokenSafetyApproved
 });
 return {plan,capacity};
}
