import {describe,expect,it} from "vitest";
import {evaluateBirdeyeTokenSafety} from "../src/risk/birdeye-token-safety.js";
import type {BirdeyeTokenSecurityObservation} from "../src/providers/birdeye/token-security-client.js";
const base:BirdeyeTokenSecurityObservation={mint:"mint",mintAuthorityDisabled:true,freezeAuthorityDisabled:true,topHoldersPercentage:20,transferFeeEnabled:false,mutableMetadata:false,riskScore:12,tokenRating:"A",observedAt:100,provider:"birdeye"};
const policy={requireMintAuthorityDisabled:true,requireFreezeAuthorityDisabled:true,maximumTopHoldersPercentage:25,rejectTransferFeeEnabled:true,rejectMutableMetadata:true};
describe("Birdeye token safety policy",()=>{
 it("approves only when all required provider evidence passes",()=>{
  expect(evaluateBirdeyeTokenSafety(base,policy)).toEqual({eligible:true,reasons:[]});
 });
 it("blocks dangerous and unknown security evidence",()=>{
  const risky={...base,mintAuthorityDisabled:false,freezeAuthorityDisabled:false,topHoldersPercentage:40,transferFeeEnabled:true,mutableMetadata:true};
  expect(evaluateBirdeyeTokenSafety(risky,policy)).toEqual({eligible:false,reasons:["mint_authority_enabled","freeze_authority_enabled","top_holder_concentration_above_threshold","transfer_fee_enabled","mutable_metadata_enabled"]});
  const unknown={...base,mintAuthorityDisabled:null,freezeAuthorityDisabled:null,topHoldersPercentage:null,transferFeeEnabled:null,mutableMetadata:null};
  expect(evaluateBirdeyeTokenSafety(unknown,policy)).toEqual({eligible:false,reasons:["mint_authority_status_unknown","freeze_authority_status_unknown","top_holder_concentration_unknown","transfer_fee_status_unknown","mutable_metadata_status_unknown"]});
 });
 it("validates concentration policy limits",()=>{
  expect(()=>evaluateBirdeyeTokenSafety(base,{...policy,maximumTopHoldersPercentage:101})).toThrow("between 0 and 100");
 });
});
