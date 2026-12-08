import type {CopyPlan} from "../copy-trading/copy-planner.js";
import {evaluatePaperBuyRisk,type PaperPortfolioRiskLimits,type PaperPortfolioRiskSnapshot} from "../risk/paper-risk-gate.js";
import {executePersistentPaperOrder,PaperExecutionBlockedError,type PaperRuntime} from "./paper-runtime.js";
import type {PaperFill} from "./paper-executor.js";
import type {PaperMarketQuote,JupiterPaperQuoteProvider} from "./jupiter-quote-provider.js";
import type {PaperTokenSafetyService} from "./token-safety-service.js";

export interface PaperCopyExecutionConfig {
 maxQuoteAgeMs:number;
 simulatedSlippageBps:number;
 feeBps:number;
 fixedFeeQuote:number;
 maxPriceImpactFraction:number;
}
export interface PaperCopyExecutionInput {
 traderAddress:string;
 idempotencyKey:string;
 tokenMint:string;
 quoteMint:string;
 plan:CopyPlan;
 riskSnapshot?:PaperPortfolioRiskSnapshot;
 riskLimits?:PaperPortfolioRiskLimits;
 globalStopEngaged?:boolean;
 readGlobalStop?:()=>Promise<boolean>;
}
export type PaperCopyExecutionResult={status:"filled";fill:PaperFill;quote:PaperMarketQuote}|{status:"skipped";reason:string};

/** Executes an already risk-approved copy plan in the persistent simulator only. */
export async function executePaperCopyPlan(
 runtime:PaperRuntime,provider:JupiterPaperQuoteProvider,tokenSafety:PaperTokenSafetyService,input:PaperCopyExecutionInput,config:PaperCopyExecutionConfig
):Promise<PaperCopyExecutionResult>{
 if(input.plan.action==="skip")return {status:"skipped",reason:input.plan.reason};
 if(!input.traderAddress.trim()||!input.idempotencyKey.trim()||!input.tokenMint.trim()||!input.quoteMint.trim())throw new Error("Paper copy execution identity fields are required");
 if(!Number.isFinite(config.maxQuoteAgeMs)||config.maxQuoteAgeMs<=0||
  !Number.isFinite(config.simulatedSlippageBps)||config.simulatedSlippageBps<0||config.simulatedSlippageBps>10_000||
  !Number.isInteger(config.simulatedSlippageBps)||
  !Number.isFinite(config.feeBps)||config.feeBps<0||config.feeBps>10_000||
  !Number.isFinite(config.fixedFeeQuote)||config.fixedFeeQuote<0||
  !Number.isFinite(config.maxPriceImpactFraction)||config.maxPriceImpactFraction<0||config.maxPriceImpactFraction>1){
  throw new RangeError("Paper execution settings must be explicitly configured with valid non-negative values");
 }
 const side=input.plan.action;
 let amount=side==="buy"?input.plan.allowedNotionalQuote:input.plan.tokenQuantity;
 if(side==="buy"){
  if(!input.riskSnapshot||!input.riskLimits||input.globalStopEngaged===undefined)throw new Error("Portfolio risk snapshot, limits and global stop state are required before a paper buy");
  const risk=evaluatePaperBuyRisk(input.riskSnapshot,input.riskLimits,input.globalStopEngaged);
  if(!risk.allowed)return {status:"skipped",reason:risk.reasons.join(",")};
  if(!input.readGlobalStop)throw new Error("A live global-stop reader is required before a paper buy");
  const safety=await tokenSafety.evaluate(input.tokenMint);
  if(!safety.eligible)return {status:"skipped",reason:"token_safety_blocked: "+safety.reasons.join(",")};
  const slippageFactor=1+config.simulatedSlippageBps/10_000;
  const cashCapacity=Math.max(0,(input.riskSnapshot.cashQuote-input.riskLimits.minimumOperatingReserveQuote-config.fixedFeeQuote)/(slippageFactor*(1+config.feeBps/10_000)));
  amount=Math.min(amount,risk.maximumAdditionalNotionalQuote/slippageFactor,cashCapacity);
  if(amount<=0)return {status:"skipped",reason:"no_remaining_portfolio_risk_capacity"};
 }
 if(!Number.isFinite(amount)||amount<=0)throw new RangeError("Paper copy plan amount must be positive and finite");
 const quote=await provider.getReferencePrice({side,tokenMint:input.tokenMint,quoteMint:input.quoteMint,amount});
 if(quote.side!==side||quote.tokenMint!==input.tokenMint||quote.quoteMint!==input.quoteMint)throw new Error("Jupiter quote identity does not match the paper copy plan");
 if(quote.priceImpactFraction===null)throw new Error("Jupiter quote price impact is unavailable; paper order is blocked");
 if(quote.priceImpactFraction>config.maxPriceImpactFraction){
  throw new Error("Jupiter quote price impact exceeds the configured paper limit");
 }
 const tokenQuantity=side==="buy"?amount/quote.referencePriceQuotePerToken:amount;
 const notionalQuote=side==="buy"?amount:tokenQuantity*quote.referencePriceQuotePerToken;
 const slippageFraction=config.simulatedSlippageBps/10_000;
 const estimatedExecutionNotional=notionalQuote*(side==="buy"?1+slippageFraction:1-slippageFraction);
 const feeQuote=estimatedExecutionNotional*config.feeBps/10_000+config.fixedFeeQuote;
 if(side==="buy"&&input.readGlobalStop&&await input.readGlobalStop())return {status:"skipped",reason:"global_stop_engaged"};
 let fill:PaperFill;
 try{
  fill=await executePersistentPaperOrder(runtime,input.traderAddress,{
   idempotencyKey:input.idempotencyKey,side,tokenMint:input.tokenMint,quoteMint:input.quoteMint,
   tokenQuantity,referencePriceQuote:quote.referencePriceQuotePerToken,
   quoteTimestamp:quote.quoteTimestamp,now:quote.receivedAt,maxQuoteAgeMs:config.maxQuoteAgeMs,
   simulatedSlippageBps:config.simulatedSlippageBps,feeQuote
  },side==="buy"?input.readGlobalStop:undefined);
 }catch(error){
  if(error instanceof PaperExecutionBlockedError)return {status:"skipped",reason:"global_stop_engaged"};
  throw error;
 }
 return {status:"filled",fill,quote};
}
