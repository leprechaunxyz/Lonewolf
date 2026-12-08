export interface TokenSafetyFacts {
  mint: string;
  isVerified: boolean;
  organicScore: number;
  liquidityUsd: number;
  mintAuthorityDisabled: boolean;
  freezeAuthorityDisabled: boolean;
  topHoldersPercentage: number;
  isSus: boolean;
}
export interface TokenSafetyPolicy {
  requireVerified: boolean;
  minimumOrganicScore: number;
  minimumLiquidityUsd: number;
  requireMintAuthorityDisabled: boolean;
  requireFreezeAuthorityDisabled: boolean;
  maximumTopHoldersPercentage: number;
  rejectSuspiciousFlag: boolean;
}
export interface TokenSafetyDecision {
  eligible: boolean;
  reasons: string[];
}

/** Policy-driven token safety gate. Thresholds are mandatory inputs, never guessed defaults. */
export function evaluateTokenSafety(facts: TokenSafetyFacts, policy: TokenSafetyPolicy): TokenSafetyDecision {
  for (const [key,value] of Object.entries({
    organicScore:facts.organicScore,liquidityUsd:facts.liquidityUsd,topHoldersPercentage:facts.topHoldersPercentage,
    minimumOrganicScore:policy.minimumOrganicScore,minimumLiquidityUsd:policy.minimumLiquidityUsd,
    maximumTopHoldersPercentage:policy.maximumTopHoldersPercentage
  })) {
    if (!Number.isFinite(value)) throw new RangeError(key+" must be finite");
  }
  if (policy.minimumOrganicScore < 0 || policy.minimumOrganicScore > 100 ||
      policy.minimumLiquidityUsd < 0 || policy.maximumTopHoldersPercentage < 0 || policy.maximumTopHoldersPercentage > 100) {
    throw new RangeError("Token safety thresholds are outside valid ranges");
  }
  const reasons:string[]=[];
  if(policy.requireVerified&&!facts.isVerified) reasons.push("token_not_verified");
  if(facts.organicScore<policy.minimumOrganicScore) reasons.push("organic_score_below_threshold");
  if(facts.liquidityUsd<policy.minimumLiquidityUsd) reasons.push("liquidity_below_threshold");
  if(policy.requireMintAuthorityDisabled&&!facts.mintAuthorityDisabled) reasons.push("mint_authority_enabled");
  if(policy.requireFreezeAuthorityDisabled&&!facts.freezeAuthorityDisabled) reasons.push("freeze_authority_enabled");
  if(facts.topHoldersPercentage>policy.maximumTopHoldersPercentage) reasons.push("holder_concentration_above_threshold");
  if(policy.rejectSuspiciousFlag&&facts.isSus) reasons.push("provider_suspicious_flag");
  return {eligible:reasons.length===0,reasons};
}
