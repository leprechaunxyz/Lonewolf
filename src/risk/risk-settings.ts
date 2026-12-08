export type RiskSettingKey =
  | "mode" | "base_quote_mint" | "max_active_traders" | "minimum_completed_trades"
  | "minimum_win_rate" | "minimum_profit_factor" | "maximum_drawdown_fraction"
  | "max_daily_loss_quote" | "max_portfolio_drawdown_fraction"
  | "max_total_open_exposure_quote" | "max_token_exposure_quote"
  | "max_trader_exposure_quote" | "max_position_exposure_quote"
  | "minimum_operating_reserve_quote" | "profit_sweep_threshold_quote"
  | "profit_sweep_amount_quote" | "scoring_weight_return" | "scoring_weight_win_rate"
  | "scoring_weight_profit_factor" | "scoring_weight_drawdown" | "scoring_weight_sample_reliability"
  | "target_return_fraction" | "target_profit_factor" | "target_maximum_drawdown_fraction"
  | "minimum_trade_sample" | "require_verified_tokens" | "minimum_token_organic_score"
  | "minimum_token_liquidity_usd" | "require_mint_authority_disabled"
  | "require_freeze_authority_disabled" | "maximum_top_holders_percentage"
  | "reject_provider_suspicious_flag";

const numericRules:Record<Exclude<RiskSettingKey,"mode"|"base_quote_mint">,{min:number;max?:number;integer?:boolean}> = {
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
 minimum_operating_reserve_quote:{min:0},
 profit_sweep_threshold_quote:{min:0.00000001},
 profit_sweep_amount_quote:{min:0.00000001}
};

export function validateRiskSetting(key:string,value:string):{key:RiskSettingKey;value:string}{
 if(key==="mode"){
  if(value!=="observe")throw new Error("Only observe mode is available until paper execution is connected; live mode is disabled.");
  return {key,value};
 }
 if(booleanKeys.has(key)){if(value!=="true"&&value!=="false")throw new Error(key+" must be true or false.");return {key:key as RiskSettingKey,value};}
 if(key==="base_quote_mint"){
  if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value))throw new Error("base_quote_mint must be a valid-looking Solana mint address.");
  return {key,value};
 }
 const rule=numericRules[key as keyof typeof numericRules];
 if(!rule)throw new Error("Setting key is not allowed.");
 const number=Number(value);
 if(!Number.isFinite(number)||number<rule.min||(rule.max!==undefined&&number>rule.max))throw new RangeError(key+" is outside its allowed range.");
 if(rule.integer&&!Number.isInteger(number))throw new RangeError(key+" must be an integer.");
 return {key:key as RiskSettingKey,value:String(number)};
}

export const RISK_SETTING_DESCRIPTIONS:Record<RiskSettingKey,string>={
 mode:"Operating mode. Live mode is not available.",
 base_quote_mint:"Quote mint used for candidate qualification and risk accounting. Other quote assets remain separate.",
 max_active_traders:"Maximum number of traders allowed in the following set.",
 minimum_completed_trades:"Minimum closed position cycles in the rolling five-day evaluation window.",
 minimum_win_rate:"Minimum five-day win rate, from 0 to 1.",
 minimum_profit_factor:"Minimum five-day profit factor.",
 maximum_drawdown_fraction:"Maximum five-day quote-denominated drawdown fraction.",
 max_daily_loss_quote:"Portfolio daily loss stop, denominated in the configured base quote.",
 max_portfolio_drawdown_fraction:"Maximum portfolio drawdown fraction.",
 max_total_open_exposure_quote:"Maximum aggregate open notional.",
 max_token_exposure_quote:"Maximum open notional per token.",
 max_trader_exposure_quote:"Maximum open notional attributed to one source trader.",
 max_position_exposure_quote:"Maximum notional for one copied position.",
 minimum_operating_reserve_quote:"Cash reserve that profit sweeps and new orders must preserve.",
 profit_sweep_threshold_quote:"Realized net-profit threshold that makes a withdrawal eligible.",
 profit_sweep_amount_quote:"Maximum configured amount for an automatic profit sweep."
};
