import {NATIVE_SOL_MINT,WRAPPED_SOL_MINT} from "../providers/helius/normalize-transaction.js";

export interface HistoricalUsdPriceProvider {
  getHistoricalPriceUsd(mint:string,unixTime:number):Promise<{priceUsd:number}>;
}

/**
 * Converts the transaction fee from lamports into the swap's quote asset.
 * Stablecoin conversions use cached hourly historical USD prices; if either
 * price is unavailable, callers must keep the trade unqualified.
 */
export async function convertNetworkFeeLamportsToQuote(
  feeLamports:number,
  quoteMint:string,
  blockTime:number,
  priceProvider?:HistoricalUsdPriceProvider,
  cache:Map<string,Promise<number>>=new Map()
):Promise<number|undefined>{
  if(!Number.isFinite(feeLamports)||feeLamports<0||!Number.isSafeInteger(blockTime)||blockTime<=0)return undefined;
  const feeSol=feeLamports/1_000_000_000;
  if(quoteMint===NATIVE_SOL_MINT||quoteMint===WRAPPED_SOL_MINT)return feeSol;
  if(!priceProvider)return undefined;
  const priceTime=Math.floor(blockTime/3600)*3600;
  const getPrice=(mint:string):Promise<number>=>{
    const key=mint+":"+priceTime;
    let pending=cache.get(key);
    if(!pending){
      pending=priceProvider.getHistoricalPriceUsd(mint,priceTime).then(result=>{
        if(!Number.isFinite(result.priceUsd)||result.priceUsd<=0)throw new Error("Historical USD price is invalid for "+mint);
        return result.priceUsd;
      }).catch(error=>{
        cache.delete(key);
        throw error;
      });
      cache.set(key,pending);
    }
    return pending;
  };
  const [solUsd,quoteUsd]=await Promise.all([getPrice(WRAPPED_SOL_MINT),getPrice(quoteMint)]);
  const converted=feeSol*solUsd/quoteUsd;
  return Number.isFinite(converted)&&converted>=0?converted:undefined;
}
