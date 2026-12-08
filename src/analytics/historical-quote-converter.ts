import type {D1QueryBinding} from "../worker/helius-service.js";
export interface HistoricalUsdPrice {
 mint:string;
 requestedAt:number;
 priceUsd:number;
}
export interface HistoricalUsdPriceProvider {
 getHistoricalPriceUsd(mint:string,unixTime:number):Promise<HistoricalUsdPrice>;
}
interface PriceRow {price_usd:number}
/** Converts quote-denominated PnL at the historical exit time using cached minute-bucket USD prices. */
export class HistoricalQuoteConverter {
 private readonly cache=new Map<string,Promise<number>>();
 constructor(private readonly db:D1QueryBinding,private readonly provider:HistoricalUsdPriceProvider,private readonly bucketSeconds=60){
  if(!Number.isSafeInteger(bucketSeconds)||bucketSeconds<1||bucketSeconds>3600)throw new RangeError("Price cache bucket must be between 1 and 3600 seconds");
 }
 async convert(amount:number,fromQuoteMint:string,toQuoteMint:string,eventTimeSeconds:number):Promise<number>{
  if(!Number.isFinite(amount))throw new RangeError("Quote amount must be finite");
  if(!fromQuoteMint.trim()||!toQuoteMint.trim())throw new Error("Both quote mints are required for normalization");
  if(!Number.isSafeInteger(eventTimeSeconds)||eventTimeSeconds<=0)throw new RangeError("Event time must be a positive Unix timestamp");
  if(fromQuoteMint===toQuoteMint)return amount;
  const [fromUsd,toUsd]=await Promise.all([
   this.priceUsd(fromQuoteMint,eventTimeSeconds),this.priceUsd(toQuoteMint,eventTimeSeconds)
  ]);
  const converted=amount*fromUsd/toUsd;
  if(!Number.isFinite(converted))throw new Error("Historical quote conversion produced a non-finite amount");
  return converted;
 }
 private priceUsd(mint:string,eventTimeSeconds:number):Promise<number>{
  const bucket=Math.floor(eventTimeSeconds/this.bucketSeconds)*this.bucketSeconds,key=mint+":"+bucket;
  const existing=this.cache.get(key);if(existing)return existing;
  const pending=(async()=>{
   const cached=await this.db.prepare("SELECT price_usd FROM historical_token_prices WHERE token_mint=? AND unix_time=?").bind(mint,bucket).first<PriceRow>();
   if(cached){
    if(!Number.isFinite(cached.price_usd)||cached.price_usd<=0)throw new Error("Cached historical quote price is invalid for "+mint);
    return cached.price_usd;
   }
   const result=await this.provider.getHistoricalPriceUsd(mint,bucket);
   if(result.mint!==mint||result.requestedAt!==bucket||!Number.isFinite(result.priceUsd)||result.priceUsd<=0)throw new Error("Historical quote price provider returned mismatched or invalid data for "+mint);
   await this.db.prepare("INSERT OR IGNORE INTO historical_token_prices(token_mint,unix_time,price_usd,provider) VALUES(?,?,?,'birdeye')").bind(mint,bucket,result.priceUsd).run();
   return result.priceUsd;
  })().catch(error=>{this.cache.delete(key);throw error;});
  this.cache.set(key,pending);return pending;
 }
}
