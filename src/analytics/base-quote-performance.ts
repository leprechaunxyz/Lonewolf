import type {CompletedTrade} from "./rolling-performance.js";
import type {RealizedPnlEvent} from "./cumulative-trader-risk.js";
import type {HistoricalQuoteConverter} from "./historical-quote-converter.js";
export type QuoteCompletedTrade=CompletedTrade&{tokenMint:string};
export type QuoteRealizedEvent=RealizedPnlEvent&{tokenMint:string};
export interface BaseQuoteNormalizationResult {
 completedTrades:CompletedTrade[];
 realizedEvents:RealizedPnlEvent[];
 unpricedQuoteMints:string[];
 valuationComplete:boolean;
}
/** Normalizes completed cycles and realized exit events to one base quote at their historical close times. */
export async function normalizeQuoteHistory(
 completedByQuote:Map<string,QuoteCompletedTrade[]>,
 realizedByQuote:Map<string,QuoteRealizedEvent[]>,
 baseQuoteMint:string,
 converter?:HistoricalQuoteConverter
):Promise<BaseQuoteNormalizationResult>{
 if(!baseQuoteMint.trim())throw new Error("Base quote mint is required for cross-quote normalization");
 const completedTrades:CompletedTrade[]=[],realizedEvents:RealizedPnlEvent[]=[],unpriced=new Set<string>();
 for(const [quoteMint,trades] of completedByQuote){
  for(const trade of trades){
   try{
    const time=Math.floor(trade.closedAt/1000);
    const convert=async(amount:number)=>quoteMint===baseQuoteMint?amount:
      converter?converter.convert(amount,quoteMint,baseQuoteMint,time):Promise.reject(new Error("Historical quote price provider is unavailable"));
    const [netPnlQuote,grossPnlQuote,feesQuote,entryNotionalQuote]=await Promise.all([
      convert(trade.netPnlQuote),convert(trade.grossPnlQuote),convert(trade.feesQuote),convert(trade.entryNotionalQuote)
    ]);
    completedTrades.push({tradeId:quoteMint+":"+trade.tradeId,traderAddress:trade.traderAddress,closedAt:trade.closedAt,
      netPnlQuote,grossPnlQuote,feesQuote,entryNotionalQuote});
   }catch{unpriced.add(quoteMint);}
  }
 }
 for(const [quoteMint,events] of realizedByQuote){
  for(const event of events){
   try{
    const netPnlQuote=quoteMint===baseQuoteMint?event.netPnlQuote:
      converter?await converter.convert(event.netPnlQuote,quoteMint,baseQuoteMint,Math.floor(event.closedAt/1000)):
      (()=>{throw new Error("Historical quote price provider is unavailable")})();
    realizedEvents.push({eventId:quoteMint+":"+event.eventId,closedAt:event.closedAt,netPnlQuote});
   }catch{unpriced.add(quoteMint);}
  }
 }
 const unpricedQuoteMints=[...unpriced].sort();
 return {completedTrades,realizedEvents,unpricedQuoteMints,valuationComplete:unpricedQuoteMints.length===0};
}
