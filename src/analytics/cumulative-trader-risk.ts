import {evaluateTraderRisk,updateProfitHighWaterMark} from "../domain/trader-risk.js";
import type {CompletedTrade} from "./rolling-performance.js";
export interface RealizedPnlEvent {eventId:string;closedAt:number;netPnlQuote:number}
export interface CumulativeTraderRisk {
 currentNetPnlQuote:number;
 profitHighWaterMarkQuote:number;
 consecutiveLosses:number;
 disqualified:boolean;
 reasons:Array<"three_consecutive_losses"|"profit_protection_giveback">;
}
/** Lifetime realized-PnL risk, distinct from the rolling five-day candidate score. */
export function analyzeCumulativeTraderRisk(
 realizedEvents:RealizedPnlEvent[],completedTrades:CompletedTrade[],previousHighWaterMark=0,
 previouslyDisqualified=false,previousReasons:string[]=[]
):CumulativeTraderRisk{
 if(!Number.isFinite(previousHighWaterMark)||previousHighWaterMark<0)throw new RangeError("previousHighWaterMark must be finite and non-negative");
 const events=[...realizedEvents].sort((a,b)=>a.closedAt-b.closedAt||a.eventId.localeCompare(b.eventId));
 const ids=new Set<string>();
 let currentNetPnlQuote=0,profitHighWaterMarkQuote=previousHighWaterMark;
 for(const event of events){
  if(!event.eventId||ids.has(event.eventId))throw new Error("Realized PnL event IDs must be unique and non-empty");
  ids.add(event.eventId);
  if(!Number.isFinite(event.closedAt)||!Number.isFinite(event.netPnlQuote))throw new RangeError("Realized PnL event values must be finite");
  currentNetPnlQuote+=event.netPnlQuote;
  profitHighWaterMarkQuote=updateProfitHighWaterMark(profitHighWaterMarkQuote,currentNetPnlQuote);
 }
 const cycles=[...completedTrades].sort((a,b)=>a.closedAt-b.closedAt||a.tradeId.localeCompare(b.tradeId));
 let consecutiveLosses=0;
 for(let i=cycles.length-1;i>=0;i--){
  if(cycles[i]!.netPnlQuote>=0)break;
  consecutiveLosses++;
 }
 const decision=evaluateTraderRisk({currentNetPnl:currentNetPnlQuote,profitHighWaterMark:profitHighWaterMarkQuote,consecutiveLosses});
 const allowedReasons=["three_consecutive_losses","profit_protection_giveback"] as const;
 const reasons=[...new Set([...previousReasons.filter((reason):reason is typeof allowedReasons[number]=>allowedReasons.includes(reason as typeof allowedReasons[number])),...decision.reasons])];
 return {currentNetPnlQuote,profitHighWaterMarkQuote,consecutiveLosses,
  disqualified:previouslyDisqualified||decision.disqualified,reasons};
}
