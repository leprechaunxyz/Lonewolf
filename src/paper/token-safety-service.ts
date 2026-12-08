import {JupiterTokenClient} from "../providers/jupiter/token-client.js";
import {BirdeyeTokenSecurityClient} from "../providers/birdeye/token-security-client.js";
import {evaluateTokenSafety,type TokenSafetyPolicy} from "../risk/token-safety.js";
import {evaluateBirdeyeTokenSafety,type BirdeyeTokenSafetyPolicy} from "../risk/birdeye-token-safety.js";
export interface PaperTokenSafetyPolicy {
 jupiter:TokenSafetyPolicy;
 birdeye:BirdeyeTokenSafetyPolicy;
}
export interface PaperTokenSafetyDecision {eligible:boolean;reasons:string[]}
/** Combines Jupiter token metadata with Birdeye security evidence; any required unknown blocks a buy. */
export class PaperTokenSafetyService {
 constructor(private readonly jupiter:JupiterTokenClient,private readonly birdeye:BirdeyeTokenSecurityClient,private readonly policy:PaperTokenSafetyPolicy){}
 async evaluate(mint:string):Promise<PaperTokenSafetyDecision>{
  const [token,security]=await Promise.all([this.jupiter.getTokenByMint(mint),this.birdeye.getTokenSecurity(mint)]);
  if(!token)return {eligible:false,reasons:["jupiter_token_record_missing"]};
  const unknown:string[]=[];
  if(this.policy.jupiter.requireVerified&&typeof token.isVerified!=="boolean")unknown.push("token_verification_unknown");
  if(token.organicScore===undefined||!Number.isFinite(token.organicScore))unknown.push("organic_score_unknown");
  if(token.liquidity===undefined||!Number.isFinite(token.liquidity))unknown.push("token_liquidity_unknown");
  if(this.policy.jupiter.rejectSuspiciousFlag&&typeof token.audit?.isSus!=="boolean")unknown.push("jupiter_suspicious_flag_unknown");
  const jupiterDecision=evaluateTokenSafety({
   mint,isVerified:token.isVerified===true,organicScore:token.organicScore??0,liquidityUsd:token.liquidity??0,
   mintAuthorityDisabled:token.audit?.mintAuthorityDisabled===true,
   freezeAuthorityDisabled:token.audit?.freezeAuthorityDisabled===true,
   topHoldersPercentage:token.audit?.topHoldersPercentage??100,
   isSus:token.audit?.isSus===true
  },this.policy.jupiter);
  const birdeyeDecision=evaluateBirdeyeTokenSafety(security,this.policy.birdeye);
  const reasons=[...new Set([...unknown,...jupiterDecision.reasons,...birdeyeDecision.reasons])];
  return {eligible:reasons.length===0,reasons};
 }
}
