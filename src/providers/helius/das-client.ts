export interface HeliusDasTokenInfo {balance:number|string;decimals:number;symbol?:string}
export interface HeliusDasAsset {id:string;interface?:string;token_info?:HeliusDasTokenInfo;ownership?:{owner?:string}}
export interface HeliusDasOwnerAssets {items:HeliusDasAsset[];total?:number;nativeBalance?:{lamports:number|string}}
export interface HeliusDasClientOptions {apiKey:string;fetchImpl?:typeof fetch}

/** Helius DAS read-only client for current owner inventory; no signing or transaction methods. */
export class HeliusDasClient {
 private readonly fetchImpl:typeof fetch;
 constructor(private readonly options:HeliusDasClientOptions){if(!options.apiKey.trim())throw new Error("Helius API key is required");this.fetchImpl=options.fetchImpl??fetch;}
 async getAssetsByOwner(ownerAddress:string):Promise<HeliusDasOwnerAssets>{
  if(!ownerAddress.trim())throw new Error("ownerAddress is required");
  const response=await this.fetchImpl("https://mainnet.helius-rpc.com/?api-key="+encodeURIComponent(this.options.apiKey),{
   method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({jsonrpc:"2.0",id:"lonewolf-assets",method:"getAssetsByOwner",params:{ownerAddress,page:1,limit:1000,displayOptions:{showFungible:true,showNativeBalance:true}}})
  });
  if(!response.ok)throw new Error("Helius DAS returned HTTP "+response.status);
  const payload=await response.json() as {error?:{message?:string};result?:HeliusDasOwnerAssets};
  if(payload.error)throw new Error("Helius DAS error: "+(payload.error.message??"unknown"));
  if(!payload.result||!Array.isArray(payload.result.items))throw new Error("Helius DAS response has an unexpected shape");
  if(typeof payload.result.total==="number"&&payload.result.total>payload.result.items.length)throw new Error("Wallet asset inventory exceeds one page; valuation is incomplete");
  return payload.result;
 }
}
