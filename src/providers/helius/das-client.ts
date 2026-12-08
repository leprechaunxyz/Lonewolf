export interface HeliusDasTokenInfo {balance:number|string;decimals:number;symbol?:string}
export interface HeliusDasAsset {id:string;interface?:string;token_info?:HeliusDasTokenInfo;ownership?:{owner?:string}}
export interface HeliusDasOwnerAssets {items:HeliusDasAsset[];total?:number;nativeBalance?:{lamports:number|string}}
export interface HeliusDasClientOptions {apiKey:string;fetchImpl?:typeof fetch}

const PAGE_SIZE=1000;
const MAX_PAGES=100;

/** Helius DAS read-only client for current owner inventory; no signing or transaction methods. */
export class HeliusDasClient {
 private readonly fetchImpl:typeof fetch;
 constructor(private readonly options:HeliusDasClientOptions){if(!options.apiKey.trim())throw new Error("Helius API key is required");this.fetchImpl=options.fetchImpl??fetch;}

 async getAssetsByOwner(ownerAddress:string):Promise<HeliusDasOwnerAssets>{
  if(!ownerAddress.trim())throw new Error("ownerAddress is required");
  const items:HeliusDasAsset[]=[];
  let total:number|undefined;
  let nativeBalance:HeliusDasOwnerAssets["nativeBalance"];
  for(let page=1;page<=MAX_PAGES;page++){
   const response=await this.fetchImpl("https://mainnet.helius-rpc.com/?api-key="+encodeURIComponent(this.options.apiKey),{
    method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({jsonrpc:"2.0",id:"lonewolf-assets-"+page,method:"getAssetsByOwner",params:{ownerAddress,page,limit:PAGE_SIZE,displayOptions:{showFungible:true,showNativeBalance:page===1}}})
   });
   if(!response.ok)throw new Error("Helius DAS returned HTTP "+response.status);
   const payload=await response.json() as {error?:{message?:string};result?:HeliusDasOwnerAssets};
   if(payload.error)throw new Error("Helius DAS error: "+(payload.error.message??"unknown"));
   if(!payload.result||!Array.isArray(payload.result.items))throw new Error("Helius DAS response has an unexpected shape");
   if(page===1){
    nativeBalance=payload.result.nativeBalance;
    total=payload.result.total;
    if(total!==undefined&&(!Number.isSafeInteger(total)||total<0))throw new Error("Helius DAS returned an invalid inventory total");
   }else if(total!==undefined&&payload.result.total!==undefined&&payload.result.total!==total){
    throw new Error("Wallet inventory changed during pagination; valuation is incomplete");
   }
   const pageItems=payload.result.items;
   items.push(...pageItems);
   if(total!==undefined&&items.length>=total){
    if(items.length!==total)throw new Error("Helius DAS inventory pagination returned duplicate or excess assets");
    return {items,total,...(nativeBalance?{nativeBalance}:{})};
   }
   if(pageItems.length<PAGE_SIZE){
    if(total!==undefined&&items.length!==total)throw new Error("Helius DAS inventory pagination ended before the reported total");
    return {items,...(total===undefined?{}:{total}),...(nativeBalance?{nativeBalance}:{})};
   }
  }
  throw new Error("Wallet asset inventory exceeds the supported pagination safety limit; valuation is incomplete");
 }
}
