import {describe,expect,it} from "vitest";
import {evaluateTokenSafety} from "../src/risk/token-safety.js";
const facts={mint:"mint",isVerified:true,organicScore:90,liquidityUsd:500000,mintAuthorityDisabled:true,freezeAuthorityDisabled:true,topHoldersPercentage:20,isSus:false};
const policy={requireVerified:true,minimumOrganicScore:70,minimumLiquidityUsd:100000,requireMintAuthorityDisabled:true,requireFreezeAuthorityDisabled:true,maximumTopHoldersPercentage:30,rejectSuspiciousFlag:true};
describe("token safety gate",()=>{
 it("accepts a token meeting every configured condition",()=>expect(evaluateTokenSafety(facts,policy).eligible).toBe(true));
 it("reports each failed safety condition",()=>{
  const r=evaluateTokenSafety({...facts,isVerified:false,organicScore:10,mintAuthorityDisabled:false,freezeAuthorityDisabled:false,topHoldersPercentage:60,isSus:true},policy);
  expect(r.reasons).toEqual(["token_not_verified","organic_score_below_threshold","mint_authority_enabled","freeze_authority_enabled","holder_concentration_above_threshold","provider_suspicious_flag"]);
 });
 it("rejects invalid thresholds",()=>expect(()=>evaluateTokenSafety(facts,{...policy,maximumTopHoldersPercentage:101})).toThrow());
});
