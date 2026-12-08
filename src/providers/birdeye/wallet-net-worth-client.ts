export interface BirdeyeWalletNetWorthOptions {
 apiKey:string;
 fetchImpl?:typeof fetch;
}
export interface BirdeyeWalletNetWorthSnapshot {
 walletAddress:string;
 checkpointAt:number;
 requestedAt:number;
 resolution:"1h";
 totalValueUsd:number;
 assetCount:number;
 provider:"birdeye";
}
interface NetWorthItem {value?:unknown}
const PAGE_SIZE=100;
const MAX_PAGES=100;
const SEVEN_DAYS_SECONDS=7*24*60*60;

/** Historical wallet inventory valuation. Birdeye documents hourly checkpoints for the last seven days. */
export class BirdeyeWalletNetWorthClient {
 private readonly fetchImpl:typeof fetch;
 constructor(private readonly options:BirdeyeWalletNetWorthOptions){
  if(!options.apiKey.trim())throw new Error("Birdeye API key is required");
  this.fetchImpl=options.fetchImpl??fetch;
 }
 async getHourlyNetWorthUsd(walletAddress:string,unixTime:number,now=Math.floor(Date.now()/1000)):Promise<BirdeyeWalletNetWorthSnapshot>{
  if(!walletAddress.trim())throw new Error("Wallet address is required");
  if(!Number.isSafeInteger(unixTime)||unixTime<=0||!Number.isSafeInteger(now)||now<=0||unixTime>now)throw new RangeError("Wallet snapshot timestamp must be a valid past Unix second");
  const checkpointAt=Math.floor(unixTime/3600)*3600;
  if(now-checkpointAt>SEVEN_DAYS_SECONDS)throw new RangeError("Birdeye hourly wallet history is limited to the last seven days");
  const time=new Date(checkpointAt*1000).toISOString().slice(0,19).replace("T"," ");
  let offset=0,total:number|undefined,totalValueUsd=0,assetCount=0;
  for(let page=0;page<MAX_PAGES;page++){
   const params=new URLSearchParams({wallet:walletAddress,time,type:"1h",sort_type:"desc",limit:String(PAGE_SIZE),offset:String(offset)});
   const response=await this.fetchImpl("https://public-api.birdeye.so/wallet/v2/net-worth-details?"+params.toString(),{
    headers:{"X-API-KEY":this.options.apiKey,"x-chain":"solana","accept":"application/json"}
   });
   if(!response.ok)throw new Error("Birdeye wallet net-worth API returned HTTP "+response.status);
   const payload=await response.json() as {success?:unknown;message?:string;data?:{items?:NetWorthItem[];total?:unknown}};
   if(payload.success===false)throw new Error("Birdeye wallet net-worth API error: "+(payload.message??"unknown"));
   const items=payload.data?.items;
   if(!Array.isArray(items))throw new Error("Birdeye wallet net-worth response has an unexpected shape");
   if(page===0&&payload.data?.total!==undefined){
    if(typeof payload.data.total!=="number"||!Number.isSafeInteger(payload.data.total)||payload.data.total<0)throw new Error("Birdeye returned an invalid wallet asset total");
    total=payload.data.total;
   }else if(total!==undefined&&payload.data?.total!==undefined&&payload.data.total!==total){
    throw new Error("Wallet asset inventory changed during historical pagination");
   }
   for(const item of items){
    const value=item.value;
    if(typeof value!=="number"||!Number.isFinite(value)||value<0)throw new Error("Birdeye returned an invalid historical holding value");
    totalValueUsd+=value;
   }
   assetCount+=items.length;
   offset+=items.length;
   if(total!==undefined&&assetCount>=total){
    if(assetCount!==total)throw new Error("Birdeye historical wallet pagination returned duplicate or excess assets");
    return {walletAddress,checkpointAt,requestedAt:unixTime,resolution:"1h",totalValueUsd,assetCount,provider:"birdeye"};
   }
   if(items.length<PAGE_SIZE){
    if(total!==undefined&&assetCount!==total)throw new Error("Birdeye historical wallet pagination ended before the reported total");
    return {walletAddress,checkpointAt,requestedAt:unixTime,resolution:"1h",totalValueUsd,assetCount,provider:"birdeye"};
   }
  }
  throw new Error("Birdeye historical wallet inventory exceeds the pagination safety limit");
 }
}
