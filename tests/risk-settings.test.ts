import {describe,expect,it} from "vitest";
import {validateRiskSetting} from "../src/risk/risk-settings.js";
describe("risk setting validation",()=>{
 it("allows observe and paper but never live",()=>{
  expect(validateRiskSetting("mode","observe").value).toBe("observe");
  expect(validateRiskSetting("mode","paper").value).toBe("paper");
  expect(()=>validateRiskSetting("mode","live")).toThrow(/disabled/);
 });
 it("validates numeric thresholds and bounds",()=>{
  expect(validateRiskSetting("minimum_win_rate","0.65").value).toBe("0.65");
  expect(()=>validateRiskSetting("max_active_traders","2.5")).toThrow(/integer/);
  expect(()=>validateRiskSetting("maximum_drawdown_fraction","1.1")).toThrow(/range/);
 });
 it("requires a base58-looking quote mint",()=>{
  expect(validateRiskSetting("base_quote_mint","So11111111111111111111111111111111111111112").key).toBe("base_quote_mint");
  expect(()=>validateRiskSetting("base_quote_mint","USDC")).toThrow(/mint/);
 });
 it("rejects unknown setting keys",()=>expect(()=>validateRiskSetting("unsafe","true")).toThrow(/not allowed/));
 it("validates scoring weights and token-safety booleans",()=>{
  expect(validateRiskSetting("scoring_weight_return","0.2").value).toBe("0.2");
  expect(validateRiskSetting("require_verified_tokens","true").value).toBe("true");
  expect(()=>validateRiskSetting("require_freeze_authority_disabled","yes")).toThrow(/true or false/);
  expect(()=>validateRiskSetting("minimum_token_organic_score","101")).toThrow(/range/);
  expect(validateRiskSetting("paper_max_signal_age_seconds","900").value).toBe("900");
  expect(()=>validateRiskSetting("paper_max_signal_age_seconds","30")).toThrow(/range/);
  expect(validateRiskSetting("reject_transfer_fee_enabled","true").value).toBe("true");
  expect(validateRiskSetting("reject_mutable_metadata","false").value).toBe("false");
 });
});
