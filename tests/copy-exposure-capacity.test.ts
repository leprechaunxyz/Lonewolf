import {describe,expect,it} from "vitest";
import {calculateCopyExposureCapacity} from "../src/copy-trading/exposure-capacity.js";
import {planRiskBoundedCopyBuy} from "../src/copy-trading/risk-bounded-copy-planner.js";
const limits={maxPositionExposureQuote:100,maxTokenExposureQuote:250,maxTraderExposureQuote:400,maxTotalOpenExposureQuote:1000};
const exposure={positionExposureQuote:20,tokenExposureQuote:180,traderExposureQuote:100,totalOpenExposureQuote:500};
describe("copy exposure capacity",()=>{
 it("uses the smallest remaining capacity across all four independent caps",()=>{
  const result=calculateCopyExposureCapacity(exposure,limits);
  expect(result).toMatchObject({positionRemainingQuote:80,tokenRemainingQuote:70,traderRemainingQuote:300,portfolioRemainingQuote:500,maxAllowedNotionalQuote:70,limitingDimensions:["token"]});
 });
 it("returns zero capacity when any cap is already exhausted",()=>{
  const result=calculateCopyExposureCapacity({...exposure,positionExposureQuote:100},limits);
  expect(result.maxAllowedNotionalQuote).toBe(0);
  expect(result.limitingDimensions).toContain("position");
 });
 it("rejects missing or invalid caps instead of treating them as unlimited",()=>{
  expect(()=>calculateCopyExposureCapacity(exposure,{...limits,maxPositionExposureQuote:0})).toThrow("greater than zero");
  expect(()=>calculateCopyExposureCapacity({...exposure,tokenExposureQuote:-1},limits)).toThrow("non-negative");
 });
 it("feeds the calculated cap into proportional copy sizing",()=>{
  const result=planRiskBoundedCopyBuy({
   sourceTradeNotionalQuote:10,sourcePortfolioEquityQuote:100,ourPortfolioEquityQuote:1000,
   executionPriceQuotePerToken:2,traderDisqualified:false,portfolioAllowsNewExposure:true,
   tokenSafetyApproved:true,exposureSnapshot:exposure,exposureLimits:limits
  });
  expect(result.plan).toMatchObject({action:"buy",requestedNotionalQuote:100,allowedNotionalQuote:70,tokenQuantity:35,capped:true});
  expect(result.capacity.limitingDimensions).toEqual(["token"]);
 });
 it("skips new exposure if the trader or token gate blocks it",()=>{
  const result=planRiskBoundedCopyBuy({
   sourceTradeNotionalQuote:10,sourcePortfolioEquityQuote:100,ourPortfolioEquityQuote:1000,
   executionPriceQuotePerToken:2,traderDisqualified:true,portfolioAllowsNewExposure:true,
   tokenSafetyApproved:true,exposureSnapshot:exposure,exposureLimits:limits
  });
  expect(result.plan).toEqual({action:"skip",reason:"trader_disqualified"});
 });
});
