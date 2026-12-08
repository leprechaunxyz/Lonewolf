import {describe,expect,it} from "vitest";
import {evaluatePaperBuyRisk,type PaperPortfolioRiskLimits,type PaperPortfolioRiskSnapshot} from "../src/risk/paper-risk-gate.js";
const limits:PaperPortfolioRiskLimits={maxDailyLossQuote:10,maxPortfolioDrawdownFraction:0.2,maxTotalOpenExposureQuote:100,maxTokenExposureQuote:40,maxTraderExposureQuote:30,maxPositionExposureQuote:20,minimumOperatingReserveQuote:10};
const snapshot:PaperPortfolioRiskSnapshot={equityQuote:100,cashQuote:80,dailyNetPnlQuote:0,peakEquityQuote:100,totalOpenExposureQuote:20,tokenOpenExposureQuote:5,traderOpenExposureQuote:10,positionOpenExposureQuote:0};
describe("paper portfolio risk gate",()=>{
 it("returns the tightest remaining exposure cap",()=>{
  expect(evaluatePaperBuyRisk(snapshot,limits,false)).toEqual({allowed:true,maximumAdditionalNotionalQuote:20,reasons:[]});
 });
 it("blocks new exposure for global stop, daily loss, or portfolio drawdown",()=>{
  expect(evaluatePaperBuyRisk(snapshot,limits,true).reasons).toContain("global_stop_engaged");
  expect(evaluatePaperBuyRisk({...snapshot,dailyNetPnlQuote:-10},limits,false).reasons).toContain("daily_loss_limit_reached");
  expect(evaluatePaperBuyRisk({...snapshot,equityQuote:79,cashQuote:70,peakEquityQuote:100},limits,false).reasons).toContain("portfolio_drawdown_limit_reached");
 });
 it("preserves configured operating reserve and blocks when any exposure cap is full",()=>{
  expect(evaluatePaperBuyRisk({...snapshot,cashQuote:10},limits,false).maximumAdditionalNotionalQuote).toBe(0);
  expect(evaluatePaperBuyRisk({...snapshot,tokenOpenExposureQuote:40},limits,false).reasons).toContain("no_exposure_capacity_or_operating_reserve");
 });
 it("enforces a zero drawdown limit and rejects malformed snapshots",()=>{
  expect(evaluatePaperBuyRisk({...snapshot,equityQuote:99,peakEquityQuote:100},{...limits,maxPortfolioDrawdownFraction:0},false).allowed).toBe(false);
  expect(()=>evaluatePaperBuyRisk({...snapshot,cashQuote:-1},limits,false)).toThrow();
  expect(()=>evaluatePaperBuyRisk({...snapshot,equityQuote:101,peakEquityQuote:100},limits,false)).toThrow();
  expect(()=>evaluatePaperBuyRisk(snapshot,{...limits,maxPortfolioDrawdownFraction:1.1},false)).toThrow(/cannot exceed 1/);
 });
});
