import {describe,expect,it,vi} from "vitest";
import {PaperTokenSafetyService,type PaperTokenSafetyPolicy} from "../src/paper/token-safety-service.js";
import type {JupiterTokenClient} from "../src/providers/jupiter/token-client.js";
import type {BirdeyeTokenSecurityClient,BirdeyeTokenSecurityObservation} from "../src/providers/birdeye/token-security-client.js";
const policy:PaperTokenSafetyPolicy={
 jupiter:{requireVerified:true,minimumOrganicScore:60,minimumLiquidityUsd:50000,requireMintAuthorityDisabled:true,requireFreezeAuthorityDisabled:true,maximumTopHoldersPercentage:25,rejectSuspiciousFlag:true},
 birdeye:{requireMintAuthorityDisabled:true,requireFreezeAuthorityDisabled:true,maximumTopHoldersPercentage:25,rejectTransferFeeEnabled:true,rejectMutableMetadata:true}
};
const security:BirdeyeTokenSecurityObservation={mint:"TOKEN",mintAuthorityDisabled:true,freezeAuthorityDisabled:true,topHoldersPercentage:20,transferFeeEnabled:false,mutableMetadata:false,riskScore:10,tokenRating:"A",observedAt:100,provider:"birdeye"};
const token={id:"TOKEN",decimals:6,isVerified:true,organicScore:90,liquidity:100000,audit:{mintAuthorityDisabled:true,freezeAuthorityDisabled:true,topHoldersPercentage:20,isSus:false}};
function service(jupiterRecord:any,observation:BirdeyeTokenSecurityObservation|null=security){
 const jupiter={getTokenByMint:vi.fn().mockResolvedValue(jupiterRecord)} as unknown as JupiterTokenClient;
 const birdeye={getTokenSecurity:vi.fn().mockResolvedValue(observation)} as unknown as BirdeyeTokenSecurityClient;
 return new PaperTokenSafetyService(jupiter,birdeye,policy);
}
describe("paper token safety service",()=>{
 it("requires both Jupiter quality data and Birdeye security evidence",async()=>{
  await expect(service(token).evaluate("TOKEN")).resolves.toEqual({eligible:true,reasons:[]});
 });
 it("fails closed when token records or required evidence are unknown",async()=>{
  await expect(service(null).evaluate("TOKEN")).resolves.toEqual({eligible:false,reasons:["jupiter_token_record_missing"]});
  const incomplete={...token,isVerified:undefined,organicScore:undefined,liquidity:undefined,audit:{isSus:undefined}};
  const decision=await service(incomplete,{...security,mintAuthorityDisabled:null,freezeAuthorityDisabled:null,topHoldersPercentage:null,transferFeeEnabled:null,mutableMetadata:null}).evaluate("TOKEN");
  expect(decision.eligible).toBe(false);
  expect(decision.reasons).toEqual(expect.arrayContaining(["token_verification_unknown","organic_score_unknown","token_liquidity_unknown","jupiter_suspicious_flag_unknown","mint_authority_status_unknown","freeze_authority_status_unknown","top_holder_concentration_unknown","transfer_fee_status_unknown","mutable_metadata_status_unknown"]));
 });
 it("rejects unsafe token quality and provider security observations",async()=>{
  const unsafe={...token,isVerified:false,organicScore:10,liquidity:1000,audit:{...token.audit,isSus:true}};
  const decision=await service(unsafe,{...security,mintAuthorityDisabled:false,freezeAuthorityDisabled:false,topHoldersPercentage:80,transferFeeEnabled:true,mutableMetadata:true}).evaluate("TOKEN");
  expect(decision.eligible).toBe(false);
  expect(decision.reasons).toEqual(expect.arrayContaining(["token_not_verified","organic_score_below_threshold","liquidity_below_threshold","provider_suspicious_flag","mint_authority_enabled","freeze_authority_enabled","top_holder_concentration_above_threshold","transfer_fee_enabled","mutable_metadata_enabled"]));
 });
});
