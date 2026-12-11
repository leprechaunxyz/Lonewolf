export interface HeliusDasTokenInfo {balance:number|string;decimals:number;symbol?:string}
export interface HeliusDasAsset {id:string;interface?:string;token_info?:HeliusDasTokenInfo;ownership?:{owner?:string}}
export interface HeliusDasOwnerAssets {items:HeliusDasAsset[];total?:number;nativeBalance?:{lamports:number|string}}
export interface HeliusDasClientOptions {apiKey:string;fetchImpl?:typeof fetch;maxPages?:number}

/** Helius DAS read-only client with bounded pagination for current owner inventory. */
export class HeliusDasClient {
 private readonly fetchImpl:typeof fetch;
 private readonly maxPages:number;
 constructor(private readonly options:HeliusDasClientOptions){if(!options.apiKey.trim())throw new Error("Helius API key is required");this.fetchImpl=options.fetchImpl??fetch.bind(globalThis);this.maxPages=options.maxPages??10;if(!Number.isInteger(this.maxPages)||this.maxPages<1||this.maxPages>20)throw new RangeError("maxPages must be between 1 and 20");}
 async getAssetsByOwner(ownerAddress:string):Promise<HeliusDasOwnerAssets>{
  if(!ownerAddress.trim())throw new Error("ownerAddress is required");
  const items:HeliusDasAsset[]=[],seen=new Set<string>();let total:number|undefined,nativeBalance:HeliusDasOwnerAssets["nativeBalance"];
  for(let page=1;page<=this.maxPages;page++){
   const response=await this.fetchImpl("https://mainnet.helius-rpc.com/?api-key="+encodeURIComponent(this.options.apiKey),{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:"lonewolf-assets-"+page,method:"getAssetsByOwner",params:{ownerAddress,page,limit:1000,displayOptions:{showFungible:true,showNativeBalance:page===1}}})
   });
   if(!response.ok)throw new Error("Helius DAS returned HTTP "+response.status);
   const payload=await response.json() as {error?:{message?:string};result?:HeliusDasOwnerAssets};
   if(payload.error)throw new Error("Helius DAS error: "+(payload.error.message??"unknown"));
   if(!payload.result||!Array.isArray(payload.result.items))throw new Error("Helius DAS response has an unexpected shape");
   if(typeof payload.result.total==="number"){
    if(total!==undefined&&total!==payload.result.total)throw new Error("Helius DAS total changed during pagination");
    total=payload.result.total;
   }
   nativeBalance=payload.result.nativeBalance??nativeBalance;
   for(const asset of payload.result.items){if(seen.has(asset.id))throw new Error("Helius DAS returned duplicate or excess assets");seen.add(asset.id);items.push(asset);if(total!==undefined&&items.length>total)throw new Error("Helius DAS returned duplicate or excess assets");}
   if(total!==undefined&&items.length>=total)break;
   if(payload.result.items.length<1000)break;
   if(page===this.maxPages)throw new Error("Wallet asset inventory exceeds the configured pagination safety cap");
  }
  if(total!==undefined&&items.length!==total)throw new Error("Helius DAS pagination ended before the reported total");
  return {items,...(total!==undefined?{total}:{}),...(nativeBalance!==undefined?{nativeBalance}:{})};
 }
}
