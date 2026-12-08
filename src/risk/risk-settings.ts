export type RiskSettingKey =
  | "mode" | "base_quote_mint" | "max_active_traders" | "minimum_completed_trades"
  | "minimum_win_rate" | "minimum_profit_factor" | "maximum_drawdown_fraction"
  | "max_daily_loss_quote" | "max_portfolio_drawdown_fraction"
  | "max_total_open_exposure_quote" | "max_token_exposure_quote"
  | "max_trader_exposure_quote" | "max_position_exposure_quote" | "minimum_net_profit_quote"
  | "minimum_operating_reserve_quote" | "profit_sweep_threshold_quote" | "profit_sweep_amount_quote" | "paper_initial_capital_quote"
  | "scoring_weight_return" | "scoring_weight_win_rate" | "scoring_weight_profit_factor"
  | "scoring_weight_drawdown" | "scoring_weight_sample_reliability"
  | "target_return_fraction" | "target_profit_factor" | "target_maximum_drawdown_fraction"
  | "minimum_trade_sample" | "require_verified_tokens" | "minimum_token_organic_score"
  | "minimum_token_liquidity_usd" | "paper_max_quote_age_ms" | "paper_max_signal_age_seconds" | "paper_simulated_slippage_bps" | "paper_fee_bps" | "paper_fixed_fee_quote" | "paper_max_price_impact_fraction" | "paper_source_equity_max_checkpoint_age_seconds" | "require_mint_authority_disabled"
  | "require_freeze_authority_disabled" | "maximum_top_holders_percentage"
  | "reject_provider_suspicious_flag" | "reject_transfer_fee_enabled" | "reject_mutable_metadata";

type BooleanRiskSettingKey = "require_verified_tokens" | "require_mint_authority_disabled" |
  "require_freeze_authority_disabled" | "reject_provider_suspicious_flag" | "reject_transfer_fee_enabled" | "reject_mutable_metadata";
type NumericRiskSettingKey = Exclude<RiskSettingKey, "mode" | "base_quote_mint" | BooleanRiskSettingKey>;

const booleanKeys = new Set<BooleanRiskSettingKey>([
  "require_verified_tokens", "require_mint_authority_disabled",
  "require_freeze_authority_disabled", "reject_provider_suspicious_flag", "reject_transfer_fee_enabled", "reject_mutable_metadata"
]);

const numericRules: Record<NumericRiskSettingKey, {min:number;max?:number;integer?:boolean}> = {
  max_active_traders:{min:1,max:20,integer:true},
  minimum_completed_trades:{min:1,max:500,integer:true},
  minimum_win_rate:{min:0,max:1},
  minimum_profit_factor:{min:0,max:100},
  maximum_drawdown_fraction:{min:0,max:1},
  max_daily_loss_quote:{min:0.00000001},
  max_portfolio_drawdown_fraction:{min:0,max:1},
  max_total_open_exposure_quote:{min:0.00000001},
  max_token_exposure_quote:{min:0.00000001},
  max_trader_exposure_quote:{min:0.00000001},
  max_position_exposure_quote:{min:0.00000001},
  minimum_net_profit_quote:{min:0},
  minimum_operating_reserve_quote:{min:0},
  paper_initial_capital_quote:{min:0.00000001},
  profit_sweep_threshold_quote:{min:0.00000001},
  profit_sweep_amount_quote:{min:0.00000001},
  scoring_weight_return:{min:0,max:1},
  scoring_weight_win_rate:{min:0,max:1},
  scoring_weight_profit_factor:{min:0,max:1},
  scoring_weight_drawdown:{min:0,max:1},
  scoring_weight_sample_reliability:{min:0,max:1},
  target_return_fraction:{min:0.00000001},
  target_profit_factor:{min:0.00000001},
  target_maximum_drawdown_fraction:{min:0.00000001,max:1},
  minimum_trade_sample:{min:1,max:500,integer:true},
  minimum_token_organic_score:{min:0,max:100},
  minimum_token_liquidity_usd:{min:0},
  paper_max_quote_age_ms:{min:1,max:60000,integer:true},
  paper_max_signal_age_seconds:{min:60,max:432000,integer:true},
  paper_simulated_slippage_bps:{min:0,max:10000,integer:true},
  paper_fee_bps:{min:0,max:10000},
  paper_fixed_fee_quote:{min:0},
  paper_max_price_impact_fraction:{min:0,max:1},
  paper_source_equity_max_checkpoint_age_seconds:{min:1,max:3600,integer:true},
  maximum_top_holders_percentage:{min:0,max:100}
};

export function validateRiskSetting(key:string,value:string):{key:RiskSettingKey;value:string}{
  if(key==="mode"){
    if(value!=="observe"&&value!=="paper") throw new Error("Only observe and explicitly configured paper modes are available; live mode is disabled.");
    return {key,value};
  }
  if(booleanKeys.has(key as BooleanRiskSettingKey)){
    if(value!=="true"&&value!=="false") throw new Error(key+" must be true or false.");
    return {key:key as RiskSettingKey,value};
  }
  if(key==="base_quote_mint"){
    if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) throw new Error("base_quote_mint must be a valid-looking Solana mint address.");
    return {key,value};
  }
  const rule=numericRules[key as NumericRiskSettingKey];
  if(!rule) throw new Error("Setting key is not allowed.");
  const number=Number(value);
  if(!Number.isFinite(number)||number<rule.min||(rule.max!==undefined&&number>rule.max)) throw new RangeError(key+" is outside its allowed range.");
  if(rule.integer&&!Number.isInteger(number)) throw new RangeError(key+" must be an integer.");
  return {key:key as RiskSettingKey,value:String(number)};
}

export const RISK_SETTING_DESCRIPTIONS:Record<RiskSettingKey,string>={
  mode:"Operating mode. Observe or explicitly configured paper simulation; live execution remains disabled.",
  base_quote_mint:"Quote mint used for candidate qualification and risk accounting. Other quote assets remain separate.",
  max_active_traders:"Maximum number of source traders allowed in the following set.",
  minimum_completed_trades:"Minimum closed position cycles in the rolling five-day evaluation window.",
  minimum_win_rate:"Minimum five-day win rate, from 0 to 1.",
  minimum_profit_factor:"Minimum five-day profit factor.",
  maximum_drawdown_fraction:"Maximum five-day quote-denominated drawdown fraction.",
  max_daily_loss_quote:"Portfolio daily loss stop in the configured base quote.",
  max_portfolio_drawdown_fraction:"Maximum portfolio drawdown fraction.",
  max_total_open_exposure_quote:"Maximum aggregate open notional.",
  max_token_exposure_quote:"Maximum open notional per token.",
  max_trader_exposure_quote:"Maximum open notional attributed to one source trader.",
  max_position_exposure_quote:"Maximum notional for one copied position.",
  minimum_net_profit_quote:"Minimum five-day net PnL required for candidate qualification, in the base quote asset.",
  minimum_operating_reserve_quote:"Cash reserve that orders and profit sweeps must preserve.",
  paper_initial_capital_quote:"Starting paper cash balance in the selected base quote. Freeze this once paper fills exist.",
  profit_sweep_threshold_quote:"Realized net-profit threshold that makes a withdrawal eligible.",
  profit_sweep_amount_quote:"Maximum configured amount for an automatic profit sweep.",
  scoring_weight_return:"Candidate score weight for return. All five weights must sum to 1.",
  scoring_weight_win_rate:"Candidate score weight for win rate. All five weights must sum to 1.",
  scoring_weight_profit_factor:"Candidate score weight for profit factor. All five weights must sum to 1.",
  scoring_weight_drawdown:"Candidate score weight for drawdown. All five weights must sum to 1.",
  scoring_weight_sample_reliability:"Candidate score weight for sample reliability. All five weights must sum to 1.",
  target_return_fraction:"Return target used to normalize candidate scoring.",
  target_profit_factor:"Profit-factor target used to normalize candidate scoring.",
  target_maximum_drawdown_fraction:"Maximum drawdown target used to normalize candidate scoring.",
  minimum_trade_sample:"Minimum closed cycles required for trader qualification.",
  require_verified_tokens:"Require the token provider to mark a token verified.",
  minimum_token_organic_score:"Minimum provider Organic Score for a token.",
  minimum_token_liquidity_usd:"Minimum token liquidity in USD.",
  paper_max_quote_age_ms:"Maximum age of a Jupiter quote accepted for paper execution, in milliseconds.",
  paper_max_signal_age_seconds:"Maximum delay after a source swap at which a paper copy signal may still be executed, in seconds. Older signals are permanently skipped.",
  paper_simulated_slippage_bps:"Adverse slippage applied to paper fills, in basis points.",
  paper_fee_bps:"Simulated paper trading fee in basis points of notional.",
  paper_fixed_fee_quote:"Fixed simulated paper fee per fill, in the configured base quote.",
  paper_max_price_impact_fraction:"Maximum Jupiter price impact fraction accepted for paper execution, from 0 to 1.",
  paper_source_equity_max_checkpoint_age_seconds:"Maximum age in seconds of the hourly wallet-balance checkpoint used for event-time source-equity repricing.",
  require_mint_authority_disabled:"Require mint authority to be disabled.",
  require_freeze_authority_disabled:"Require freeze authority to be disabled.",
  maximum_top_holders_percentage:"Maximum percentage held by top holders.",
  reject_provider_suspicious_flag:"Reject tokens flagged as suspicious by the provider.",
  reject_transfer_fee_enabled:"Reject tokens with an enabled or unknown Token-2022 transfer fee when Birdeye reports it.",
  reject_mutable_metadata:"Reject tokens with mutable or unknown metadata when Birdeye reports it."
};
