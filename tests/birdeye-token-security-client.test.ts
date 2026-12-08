import {describe,expect,it,vi} from "vitest";
import {BirdeyeTokenSecurityClient} from "../src/providers/birdeye/token-security-client.js";
const MINT="So11111111111111111111111111111111111111112";
describe("Birdeye Solana token security client",()=>{
 it("normalizes explicit authority, concentration and transfer-fee evidence",async()=>{
  const fetchImpl=vi.fn().mockResolvedValue({ok:true,status:200,json:async()=>({success:true,data:{
   ownerAddress:null,freezeable:false,freezeAuthority:null,top10HolderPercent:18.5,
   transferFeeEnable:false,mutableMetadata:true,risk_score:42,token_rating:"C"
  }})} as Response);
  const client=new BirdeyeTokenSecurityClient({apiKey:"secret",fetchImpl});
  const result=await client.getTokenSecurity(MINT);
  expect(result).toMatchObject({mint:MINT,mintAuthorityDisabled:true,freezeAuthorityDisabled:true,topHoldersPercentage:18.5,transferFeeEnabled:false,mutableMetadata:true,riskScore:42,tokenRating:"C",provider:"birdeye"});
  const [url,init]=fetchImpl.mock.calls[0]!;
  expect(String(url)).toContain("/defi/token_security?address="+MINT);
  expect((init as RequestInit).headers).toEqual({"X-API-KEY":"secret","x-chain":"solana","accept":"application/json"});
 });
 it("preserves absent or malformed security fields as unknown",async()=>{
  const client=new BirdeyeTokenSecurityClient({apiKey:"secret",fetchImpl:vi.fn().mockResolvedValue({ok:true,status:200,json:async()=>({success:true,data:{ownerAddress:"",freezeable:null,top10HolderPercent:"18"}})} as Response)});
  const result=await client.getTokenSecurity(MINT);
  expect(result.mintAuthorityDisabled).toBeNull();
  expect(result.freezeAuthorityDisabled).toBeNull();
  expect(result.topHoldersPercentage).toBeNull();
  expect(result.transferFeeEnabled).toBeNull();
  expect(result.mutableMetadata).toBeNull();
  expect(result.riskScore).toBeNull();
 });
 it("rejects invalid mints, missing keys, provider errors and HTTP errors",async()=>{
  expect(()=>new BirdeyeTokenSecurityClient({apiKey:" "})).toThrow("API key");
  const client=new BirdeyeTokenSecurityClient({apiKey:"secret",fetchImpl:vi.fn().mockResolvedValue({ok:true,status:200,json:async()=>({success:false,message:"not found"})} as Response)});
  await expect(client.getTokenSecurity("bad")).rejects.toThrow("valid Solana token mint");
  await expect(client.getTokenSecurity(MINT)).rejects.toThrow("not found");
  const http=new BirdeyeTokenSecurityClient({apiKey:"secret",fetchImpl:vi.fn().mockResolvedValue({ok:false,status:429} as Response)});
  await expect(http.getTokenSecurity(MINT)).rejects.toThrow("HTTP 429");
 });
});
