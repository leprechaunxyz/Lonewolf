export interface BirdeyeHistoricalPrice {
 mint:string;
 requestedAt:number;
 priceUsd:number;
 provider:"birdeye";
}
export interface BirdeyeHistoricalPriceClientOptions {
 apiKey:string;
 fetchImpl?:typeof fetch;
}

/** Read-only historical USD price adapter. Timestamps are Unix seconds. */
export class BirdeyeHistoricalPriceClient {
 private readonly fetchImpl:typeof fetch;
 constructor(private readonly options:BirdeyeHistoricalPriceClientOptions){
  if(!options.apiKey.trim())throw new Error("Birdeye API key is required");
  this.fetchImpl=options.fetchImpl??fetch.bind(globalThis);
 }
 async getHistoricalPriceUsd(mint:string,unixTime:number):Promise<BirdeyeHistoricalPrice>{
  if(!mint.trim())throw new Error("Token mint is required");
  if(!Number.isSafeInteger(unixTime)||unixTime<=0||unixTime>Math.floor(Date.now()/1000)+30)throw new RangeError("Historical price timestamp must be a valid past Unix second");
  const url="https://public-api.birdeye.so/defi/historical_price_unix?address="+encodeURIComponent(mint)+"&unixtime="+unixTime;
  const response=await this.fetchImpl(url,{headers:{"X-API-KEY":this.options.apiKey,"x-chain":"solana","accept":"application/json"}});
  if(!response.ok)throw new Error("Birdeye historical price API returned HTTP "+response.status);
  const payload=await response.json() as {success?:unknown;data?:{value?:unknown};message?:string};
  if(payload.success===false)throw new Error("Birdeye historical price API error: "+(payload.message??"unknown"));
  const value=payload.data?.value;
  if(typeof value!=="number"||!Number.isFinite(value)||value<=0)throw new Error("Birdeye returned no valid historical USD price for "+mint);
  return {mint,requestedAt:unixTime,priceUsd:value,provider:"birdeye"};
 }
}
