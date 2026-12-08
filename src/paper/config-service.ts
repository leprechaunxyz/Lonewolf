import type {PaperD1Database} from "../storage/d1-paper-store.js";
import type {PaperCopyExecutionConfig} from "./copy-execution-service.js";
import type {PaperPortfolioRiskLimits} from "../risk/paper-risk-gate.js";
const REQUIRED=[
 "base_quote_mint","paper_initial_capital_quote","paper_max_quote_age_ms",
 "paper_simulated_slippage_bps","paper_fee_bps","paper_fixed_fee_quote","paper_max_price_impact_fraction","paper_source_equity_max_checkpoint_age_seconds","max_daily_loss_quote","max_portfolio_drawdown_fraction","max_total_open_exposure_quote","max_token_exposure_quote","max_trader_exposure_quote","max_position_exposure_quote","minimum_operating_reserve_quote"
] as const;
interface SettingRow {key:string;value:string;enabled:number}
export interface PaperRuntimeConfiguration {
 quoteMint:string;
 initialCash:Record<string,number>;
 execution:PaperCopyExecutionConfig;
 riskLimits:PaperPortfolioRiskLimits;
 sourceEquityMaxCheckpointAgeSeconds:number;
}
/** Paper mode is not ready unless every capital, quote, fee, slippage and quote-safety setting is explicit. */
export async function loadPaperRuntimeConfiguration(db:PaperD1Database):Promise<PaperRuntimeConfiguration>{
 const result=await db.prepare("SELECT key,value,enabled FROM risk_configuration WHERE key IN (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
  .bind(...REQUIRED).all<SettingRow>();
 const settings=new Map((result.results??[]).map(row=>[row.key,row]));
 const missing=REQUIRED.filter(key=>!settings.has(key)||settings.get(key)?.enabled!==1);
 if(missing.length)throw new Error("Paper execution configuration is incomplete or disabled: "+missing.join(", "));
 const value=(key:typeof REQUIRED[number]):string=>settings.get(key)!.value;
 const quoteMint=value("base_quote_mint"),initialCapital=Number(value("paper_initial_capital_quote"));
 if(!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(quoteMint))throw new Error("Configured base quote mint is invalid");
 if(!Number.isFinite(initialCapital)||initialCapital<=0)throw new Error("Paper starting capital must be positive and finite");
 const execution:PaperCopyExecutionConfig={
  maxQuoteAgeMs:Number(value("paper_max_quote_age_ms")),
  simulatedSlippageBps:Number(value("paper_simulated_slippage_bps")),
  feeBps:Number(value("paper_fee_bps")),
  fixedFeeQuote:Number(value("paper_fixed_fee_quote")),
  maxPriceImpactFraction:Number(value("paper_max_price_impact_fraction"))
 };
 if(!Number.isSafeInteger(execution.maxQuoteAgeMs)||execution.maxQuoteAgeMs<=0||execution.maxQuoteAgeMs>60_000||
  !Number.isInteger(execution.simulatedSlippageBps)||execution.simulatedSlippageBps<0||execution.simulatedSlippageBps>10_000||
  !Number.isFinite(execution.feeBps)||execution.feeBps<0||execution.feeBps>10_000||
  !Number.isFinite(execution.fixedFeeQuote)||execution.fixedFeeQuote<0||
  !Number.isFinite(execution.maxPriceImpactFraction)||execution.maxPriceImpactFraction<0||execution.maxPriceImpactFraction>1){
  throw new Error("Stored paper execution configuration failed validation");
 }
 const riskLimits:PaperPortfolioRiskLimits={maxDailyLossQuote:Number(value("max_daily_loss_quote")),maxPortfolioDrawdownFraction:Number(value("max_portfolio_drawdown_fraction")),maxTotalOpenExposureQuote:Number(value("max_total_open_exposure_quote")),maxTokenExposureQuote:Number(value("max_token_exposure_quote")),maxTraderExposureQuote:Number(value("max_trader_exposure_quote")),maxPositionExposureQuote:Number(value("max_position_exposure_quote")),minimumOperatingReserveQuote:Number(value("minimum_operating_reserve_quote"))};
 if(Object.entries(riskLimits).some(([key,number])=>!Number.isFinite(number)||number<0)||riskLimits.maxPortfolioDrawdownFraction>1)throw new Error("Stored paper portfolio risk limits failed validation");
 const sourceEquityMaxCheckpointAgeSeconds=Number(value("paper_source_equity_max_checkpoint_age_seconds"));
 if(!Number.isInteger(sourceEquityMaxCheckpointAgeSeconds)||sourceEquityMaxCheckpointAgeSeconds<1||sourceEquityMaxCheckpointAgeSeconds>3600)throw new Error("Stored source-equity checkpoint age failed validation");
 return {quoteMint,initialCash:{[quoteMint]:initialCapital},execution,riskLimits,sourceEquityMaxCheckpointAgeSeconds};
}
