import {describe,expect,it} from "vitest";
import {analyzeCumulativeTraderRisk} from "../src/analytics/cumulative-trader-risk.js";
import type {CompletedTrade} from "../src/analytics/rolling-performance.js";
const cycle=(tradeId:string,netPnlQuote:number,closedAt:number):CompletedTrade=>({tradeId,traderAddress:"wallet",closedAt,netPnlQuote,grossPnlQuote:netPnlQuote,feesQuote:0,entryNotionalQuote:100});
describe("lifetime cumulative trader risk",()=>{
 it("disqualifies after a 50 percent giveback from accumulated realized profit",()=>{
  const result=analyzeCumulativeTraderRisk([
   {eventId:"sell-1",closedAt:1,netPnlQuote:50},
   {eventId:"sell-2",closedAt:2,netPnlQuote:-25}
  ],[]);
  expect(result).toMatchObject({currentNetPnlQuote:25,profitHighWaterMarkQuote:50,disqualified:true,reasons:["profit_protection_giveback"]});
 });
 it("keeps the high-water mark monotonic through deeper drawdowns",()=>{
  const result=analyzeCumulativeTraderRisk([{eventId:"sell-1",closedAt:1,netPnlQuote:-10}],[],50);
  expect(result.profitHighWaterMarkQuote).toBe(50);
  expect(result.disqualified).toBe(true);
 });
 it("counts three consecutive completed losing cycles independently of partial sells",()=>{
  const result=analyzeCumulativeTraderRisk([],[
   cycle("a",-1,1),cycle("b",-2,2),cycle("c",-3,3)
  ]);
  expect(result.consecutiveLosses).toBe(3);
  expect(result.reasons).toContain("three_consecutive_losses");
 });
 it("retains a prior disqualification even if later profits recover",()=>{
  const result=analyzeCumulativeTraderRisk([{eventId:"new-profit",closedAt:10,netPnlQuote:100}],[],50,true,["profit_protection_giveback"]);
  expect(result.disqualified).toBe(true);
  expect(result.reasons).toContain("profit_protection_giveback");
 });
 it("does not trigger giveback while current profit remains above half the peak",()=>{
  const result=analyzeCumulativeTraderRisk([{eventId:"gain",closedAt:1,netPnlQuote:50},{eventId:"loss",closedAt:2,netPnlQuote:-24}],[]);
  expect(result.currentNetPnlQuote).toBe(26);
  expect(result.disqualified).toBe(false);
 });
});
