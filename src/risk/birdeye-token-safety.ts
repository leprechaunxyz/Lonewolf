import type {BirdeyeTokenSecurityObservation} from "../providers/birdeye/token-security-client.js";
export interface BirdeyeTokenSafetyPolicy {
 requireMintAuthorityDisabled:boolean;
 requireFreezeAuthorityDisabled:boolean;
 maximumTopHoldersPercentage:number;
 rejectTransferFeeEnabled:boolean;
 rejectMutableMetadata:boolean;
}
export interface BirdeyeTokenSafetyDecision {eligible:boolean;reasons:string[]}
/** Evaluates only evidence Birdeye actually reports. Unknown required evidence fails closed. */
export function evaluateBirdeyeTokenSafety(
 observation:BirdeyeTokenSecurityObservation,policy:BirdeyeTokenSafetyPolicy
):BirdeyeTokenSafetyDecision{
 if(!observation.mint)throw new Error("Token mint is required");
 if(!Number.isFinite(policy.maximumTopHoldersPercentage)||policy.maximumTopHoldersPercentage<0||policy.maximumTopHoldersPercentage>100)throw new RangeError("maximumTopHoldersPercentage must be between 0 and 100");
 const reasons:string[]=[];
 if(policy.requireMintAuthorityDisabled){
  if(observation.mintAuthorityDisabled===null)reasons.push("mint_authority_status_unknown");
  else if(!observation.mintAuthorityDisabled)reasons.push("mint_authority_enabled");
 }
 if(policy.requireFreezeAuthorityDisabled){
  if(observation.freezeAuthorityDisabled===null)reasons.push("freeze_authority_status_unknown");
  else if(!observation.freezeAuthorityDisabled)reasons.push("freeze_authority_enabled");
 }
 if(observation.topHoldersPercentage===null)reasons.push("top_holder_concentration_unknown");
 else if(observation.topHoldersPercentage>policy.maximumTopHoldersPercentage)reasons.push("top_holder_concentration_above_threshold");
 if(policy.rejectTransferFeeEnabled){
  if(observation.transferFeeEnabled===null)reasons.push("transfer_fee_status_unknown");
  else if(observation.transferFeeEnabled)reasons.push("transfer_fee_enabled");
 }
 if(policy.rejectMutableMetadata){
  if(observation.mutableMetadata===null)reasons.push("mutable_metadata_status_unknown");
  else if(observation.mutableMetadata)reasons.push("mutable_metadata_enabled");
 }
 return {eligible:reasons.length===0,reasons};
}
