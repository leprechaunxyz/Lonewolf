import {describe,expect,it,vi} from "vitest";
import {executePaperCopyPlan} from "../src/paper/copy-execution-service.js";
import {PaperExecutor} from "../src/paper/paper-executor.js";
import type {PaperRuntime} from "../src/paper/paper-runtime.js";
import type {D1PaperStore} from "../src/storage/d1-paper-store.js";
import type {JupiterPaperQuoteProvider} from "../src/paper/jupiter-quote-provider.js";
import type {PaperTokenSafetyService} from "../src/paper/token-safety-service.js";
const config={maxQuoteAgeMs:1000,simulatedSlippageBps:100,feeBps:10,fixedFeeQuote:0.01,maxPriceImpactFraction:0.05};
const riskSnapshot={equityQuote:100,cashQuote:80,dailyNetPnlQuote:0,peakEquityQuote:100,totalOpenExposureQuote:20,tokenOpenExposureQuote:5,traderOpenExposureQuote:10,positionOpenExposureQuote:0};
const riskLimits={maxDailyLossQuote:10,maxPortfolioDrawdownFraction:0.2,maxTotalOpenExposureQuote:100,maxTokenExposureQuote:40,maxTraderExposureQuote:30,maxPositionExposureQuote:20,minimumOperatingReserveQuote:10};
function runtime(){
 const store={createOrder:vi.fn().mockResolvedValue({status:"planned"}),recordFill:vi.fn().mockResolvedValue("inserted"),rejectOrder:vi.fn()} as unknown as D1PaperStore;
 return {executor:new PaperExecutor({USDC:100}),store,initialCash:{USDC:100},restoredFills:0,cancelledOrphanedOrders:0,poisoned:false} as PaperRuntime;
}
function safety(eligible=true){return {evaluate:vi.fn().mockResolvedValue({eligible,reasons:eligible?[]:["unsafe"]})} as unknown as PaperTokenSafetyService}
function provider(priceImpactFraction:number|null=0.01){
 return {getReferencePrice:vi.fn(async(request:any)=>({side:request.side,tokenMint:request.tokenMint,quoteMint:request.quoteMint,referencePriceQuotePerToken:2,quoteTimestamp:100,receivedAt:110,priceImpactFraction,provider:"jupiter"}))} as unknown as JupiterPaperQuoteProvider;
}
describe("paper copy execution service",()=>{
 it("executes a risk-approved proportional buy using a fresh quote-only price",async()=>{
  const rt=runtime(),quotes=provider();
  const result=await executePaperCopyPlan(rt,quotes,safety(),{traderAddress:"trader",idempotencyKey:"sig:1:buy",tokenMint:"TOKEN",quoteMint:"USDC",riskSnapshot,riskLimits,globalStopEngaged:false,readGlobalStop:vi.fn().mockResolvedValue(false),plan:{action:"buy",requestedNotionalQuote:20,allowedNotionalQuote:10,tokenQuantity:5,capped:true}},config);
  expect(result.status).toBe("filled");
  if(result.status==="filled"){
   expect(result.fill.tokenQuantity).toBe(5);
   expect(result.fill.feeQuote).toBeCloseTo(0.0201);
   expect(result.fill.mode).toBe("paper");
  }
  expect(quotes.getReferencePrice).toHaveBeenCalledWith({side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",amount:10});
 });
 it("executes partial exits and returns explicit skips without quoting",async()=>{
  const rt=runtime(),quotes=provider();
  const skipped=await executePaperCopyPlan(rt,quotes,safety(),{traderAddress:"trader",idempotencyKey:"sig:2",tokenMint:"TOKEN",quoteMint:"USDC",riskSnapshot,riskLimits,globalStopEngaged:false,plan:{action:"skip",reason:"trader_disqualified"}},config);
  expect(skipped).toEqual({status:"skipped",reason:"trader_disqualified"});
  expect(quotes.getReferencePrice).not.toHaveBeenCalled();
 });
 it("blocks quotes above the configured price impact and rejects invalid config",async()=>{
  const rt=runtime(),quotes=provider(0.1);
  await expect(executePaperCopyPlan(rt,quotes,safety(),{traderAddress:"trader",idempotencyKey:"sig:3",tokenMint:"TOKEN",quoteMint:"USDC",riskSnapshot,riskLimits,globalStopEngaged:false,readGlobalStop:vi.fn().mockResolvedValue(false),plan:{action:"buy",requestedNotionalQuote:10,allowedNotionalQuote:10,tokenQuantity:5,capped:false}},config)).rejects.toThrow("price impact");
  await expect(executePaperCopyPlan(rt,quotes,safety(),{traderAddress:"trader",idempotencyKey:"sig:4",tokenMint:"TOKEN",quoteMint:"USDC",riskSnapshot,riskLimits,globalStopEngaged:false,readGlobalStop:vi.fn().mockResolvedValue(false),plan:{action:"buy",requestedNotionalQuote:10,allowedNotionalQuote:10,tokenQuantity:5,capped:false}},{...config,maxPriceImpactFraction:2})).rejects.toThrow("explicitly configured");
 });

 it("blocks a paper order when Jupiter omits price impact",async()=>{
  const rt=runtime(),quotes=provider(null);
  await expect(executePaperCopyPlan(rt,quotes,safety(),{traderAddress:"trader",idempotencyKey:"sig:5",tokenMint:"TOKEN",quoteMint:"USDC",riskSnapshot,riskLimits,globalStopEngaged:false,readGlobalStop:vi.fn().mockResolvedValue(false),plan:{action:"buy",requestedNotionalQuote:10,allowedNotionalQuote:10,tokenQuantity:5,capped:false}},config)).rejects.toThrow("price impact is unavailable");
  expect(rt.store.createOrder).not.toHaveBeenCalled();
 });



 it("rechecks the global stop after pricing and token checks before persisting a buy",async()=>{
  const rt=runtime(),quotes=provider(),tokenSafety=safety();
  const readGlobalStop=vi.fn().mockResolvedValue(true);
  const result=await executePaperCopyPlan(rt,quotes,tokenSafety,{traderAddress:"trader",idempotencyKey:"sig:stop-race",tokenMint:"TOKEN",quoteMint:"USDC",riskSnapshot,riskLimits,globalStopEngaged:false,readGlobalStop,plan:{action:"buy",requestedNotionalQuote:10,allowedNotionalQuote:10,tokenQuantity:5,capped:false}},config);
  expect(result).toEqual({status:"skipped",reason:"global_stop_engaged"});
  expect(quotes.getReferencePrice).toHaveBeenCalledOnce();
  expect(tokenSafety.evaluate).toHaveBeenCalledOnce();
  expect(readGlobalStop).toHaveBeenCalledOnce();
  expect(rt.store.createOrder).not.toHaveBeenCalled();
 });
 it("rejects a planned buy if the stop engages during durable order creation",async()=>{
  const rt=runtime(),quotes=provider(),tokenSafety=safety();
  const readGlobalStop=vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const result=await executePaperCopyPlan(rt,quotes,tokenSafety,{traderAddress:"trader",idempotencyKey:"sig:stop-after-plan",tokenMint:"TOKEN",quoteMint:"USDC",riskSnapshot,riskLimits,globalStopEngaged:false,readGlobalStop,plan:{action:"buy",requestedNotionalQuote:10,allowedNotionalQuote:10,tokenQuantity:5,capped:false}},config);
  expect(result).toEqual({status:"skipped",reason:"global_stop_engaged"});
  expect(readGlobalStop).toHaveBeenCalledTimes(2);
  expect(rt.store.createOrder).toHaveBeenCalledOnce();
  expect(rt.store.rejectOrder).toHaveBeenCalledWith("sig:stop-after-plan","global_stop_engaged_before_paper_fill");
  expect(rt.executor.snapshot().fills).toHaveLength(0);
 });
 it("permanently skips a stop-blocked signal if planned-order rejection persistence fails",async()=>{
  const rt=runtime(),quotes=provider(),tokenSafety=safety();
  (rt.store.rejectOrder as any).mockRejectedValue(new Error("D1 rejection write failed"));
  const readGlobalStop=vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const result=await executePaperCopyPlan(rt,quotes,tokenSafety,{traderAddress:"trader",idempotencyKey:"sig:stop-reject-failure",tokenMint:"TOKEN",quoteMint:"USDC",riskSnapshot,riskLimits,globalStopEngaged:false,readGlobalStop,plan:{action:"buy",requestedNotionalQuote:10,allowedNotionalQuote:10,tokenQuantity:5,capped:false}},config);
  expect(result).toEqual({status:"skipped",reason:"global_stop_engaged"});
  expect(rt.poisoned).toBe(true);
  expect(rt.executor.snapshot().fills).toHaveLength(0);
 });
 it("blocks new buys when the global stop is engaged",async()=>{
  const rt=runtime(),quotes=provider();
  const result=await executePaperCopyPlan(rt,quotes,safety(),{traderAddress:"trader",idempotencyKey:"sig:6",tokenMint:"TOKEN",quoteMint:"USDC",riskSnapshot,riskLimits,globalStopEngaged:true,plan:{action:"buy",requestedNotionalQuote:10,allowedNotionalQuote:10,tokenQuantity:5,capped:false}},config);
  expect(result).toEqual({status:"skipped",reason:"global_stop_engaged"});
  expect(quotes.getReferencePrice).not.toHaveBeenCalled();
 });
 it("caps buy notional to the tightest remaining portfolio capacity",async()=>{
  const rt=runtime(),quotes=provider();
  const tightLimits={...riskLimits,maxTotalOpenExposureQuote:25};
  const result=await executePaperCopyPlan(rt,quotes,safety(),{traderAddress:"trader",idempotencyKey:"sig:7",tokenMint:"TOKEN",quoteMint:"USDC",riskSnapshot,riskLimits:tightLimits,globalStopEngaged:false,readGlobalStop:vi.fn().mockResolvedValue(false),plan:{action:"buy",requestedNotionalQuote:20,allowedNotionalQuote:10,tokenQuantity:5,capped:false}},config);
  expect(result.status).toBe("filled");
  expect(quotes.getReferencePrice).toHaveBeenCalledWith({side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",amount:5/1.01});
  if(result.status==="filled")expect(result.fill.tokenQuantity).toBeCloseTo((5/1.01)/2);
 });

 it("allows a risk-reducing partial sell without buy-risk context",async()=>{
  const rt=runtime();
  rt.executor.execute({idempotencyKey:"seed-position",side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",tokenQuantity:2,referencePriceQuote:2,quoteTimestamp:100,now:110,maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeQuote:0.1},"trader");
  const quotes=provider();
  const result=await executePaperCopyPlan(rt,quotes,safety(),{traderAddress:"trader",idempotencyKey:"sig:8",tokenMint:"TOKEN",quoteMint:"USDC",plan:{action:"sell",tokenQuantity:1,sourceExitFraction:0.5}},config);
  expect(result.status).toBe("filled");
  expect(quotes.getReferencePrice).toHaveBeenCalledWith({side:"sell",tokenMint:"TOKEN",quoteMint:"USDC",amount:1});
 });

 it("blocks a buy when combined token safety evidence fails",async()=>{
  const rt=runtime(),quotes=provider(),unsafe=safety(false);
  const result=await executePaperCopyPlan(rt,quotes,unsafe,{traderAddress:"trader",idempotencyKey:"sig:9",tokenMint:"TOKEN",quoteMint:"USDC",riskSnapshot,riskLimits,globalStopEngaged:false,readGlobalStop:vi.fn().mockResolvedValue(false),plan:{action:"buy",requestedNotionalQuote:10,allowedNotionalQuote:10,tokenQuantity:5,capped:false}},config);
  expect(result).toEqual({status:"skipped",reason:"token_safety_blocked: unsafe"});
  expect(quotes.getReferencePrice).not.toHaveBeenCalled();
  expect(rt.store.createOrder).not.toHaveBeenCalled();
 });
});
