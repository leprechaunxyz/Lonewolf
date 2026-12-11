export interface BirdeyeTokenSecurityObservation {
 mint:string;
 mintAuthorityDisabled:boolean|null;
 freezeAuthorityDisabled:boolean|null;
 topHoldersPercentage:number|null;
 transferFeeEnabled:boolean|null;
 mutableMetadata:boolean|null;
 riskScore:number|null;
 tokenRating:string|null;
 observedAt:number;
 provider:"birdeye";
}
export interface BirdeyeTokenSecurityClientOptions {apiKey:string;fetchImpl?:typeof fetch}
interface SecurityPayload {success?:unknown;message?:string;data?:Record<string,unknown>}
/** Read-only Solana token-security adapter. Missing fields remain unknown, never silently safe. */
export class BirdeyeTokenSecurityClient {
 private readonly fetchImpl:typeof fetch;
 constructor(private readonly options:BirdeyeTokenSecurityClientOptions){
  if(!options.apiKey.trim())throw new Error("Birdeye API key is required");
  this.fetchImpl=options.fetchImpl??fetch.bind(globalThis);
 }
 async getTokenSecurity(mint:string):Promise<BirdeyeTokenSecurityObservation>{
  if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint))throw new Error("A valid Solana token mint is required");
  const url="https://public-api.birdeye.so/defi/token_security?address="+encodeURIComponent(mint);
  const response=await this.fetchImpl(url,{headers:{"X-API-KEY":this.options.apiKey,"x-chain":"solana","accept":"application/json"}});
  if(!response.ok)throw new Error("Birdeye token-security API returned HTTP "+response.status);
  const payload=await response.json() as SecurityPayload;
  if(payload.success===false)throw new Error("Birdeye token-security API error: "+(payload.message??"unknown"));
  const data=payload.data;
  if(!data||typeof data!=="object"||Array.isArray(data))throw new Error("Birdeye token-security response has an unexpected shape");
  return {
   mint,
   mintAuthorityDisabled:authorityDisabled(data.ownerAddress),
   freezeAuthorityDisabled:typeof data.freezeable==="boolean"?!data.freezeable:authorityDisabled(data.freezeAuthority),
   topHoldersPercentage:finiteNumber(data.top10HolderPercent),
   transferFeeEnabled:nullableBoolean(data.transferFeeEnable),
   mutableMetadata:nullableBoolean(data.mutableMetadata),
   riskScore:finiteNumber(data.risk_score),
   tokenRating:typeof data.token_rating==="string"?data.token_rating:null,
   observedAt:Date.now(),provider:"birdeye"
  };
 }
}
function authorityDisabled(value:unknown):boolean|null{
 if(value===null)return true;
 if(typeof value==="string"&&value.length>0)return false;
 return null;
}
function nullableBoolean(value:unknown):boolean|null{return typeof value==="boolean"?value:null}
function finiteNumber(value:unknown):number|null{return typeof value==="number"&&Number.isFinite(value)?value:null}
