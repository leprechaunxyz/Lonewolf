import type {D1QueryBinding} from "../worker/helius-service.js";
import {loadPaperRuntimeConfiguration} from "./config-service.js";
interface SettingRow {key:string;value:string;enabled:number}
interface CountRow {count:number}
export interface PaperReadinessEnvironment {heliusApiKeyConfigured:boolean;jupiterApiKeyConfigured:boolean;birdeyeApiKeyConfigured:boolean;engineActive:boolean;enginePipelineHealthy?:boolean}
export interface PaperReadinessReport {
 ready:boolean;
 blockers:string[];
 configurationError:string|null;
 missingSettings:string[];
 counts:{activeWallets:number;qualifiedFollowedTraders:number;completeRiskStates:number;sourceDataReadyFollowed:number;plannedPaperOrders:number;pendingSignalRetries:number;terminalSignalsNotFinalized:number};
 mode:string;
 engineActive:boolean;
}
/** Diagnostic only: reports why autonomous paper execution is still blocked. */
export async function evaluatePaperReadiness(
 db:D1QueryBinding,environment:PaperReadinessEnvironment
):Promise<PaperReadinessReport>{
 const [settingsResult,wallets,followed,riskStates,sourceReady,baseline,fills,plannedOrders,pendingRetries,terminalSignals]=await Promise.all([
  db.prepare("SELECT key,value,enabled FROM risk_configuration").all<SettingRow>(),
  db.prepare("SELECT COUNT(*) AS count FROM wallet_watchlist WHERE status='active'").first<CountRow>(),
  db.prepare("SELECT COUNT(*) AS count FROM trader_profiles p JOIN wallet_watchlist w ON w.wallet_address=p.address AND w.status='active' WHERE p.status='following' AND p.qualification_status='qualified' AND p.quote_mint=(SELECT value FROM risk_configuration WHERE key='base_quote_mint' AND enabled=1)").first<CountRow>(),
  db.prepare("SELECT COUNT(*) AS count FROM trader_profiles p JOIN wallet_watchlist w ON w.wallet_address=p.address AND w.status='active' JOIN trader_base_quote_risk_state r ON r.wallet_address=p.address AND r.base_quote_mint=p.quote_mint WHERE p.status='following' AND p.qualification_status='qualified' AND p.quote_mint=(SELECT value FROM risk_configuration WHERE key='base_quote_mint' AND enabled=1) AND r.history_complete=1 AND r.disqualified=0").first<CountRow>(),
  db.prepare("SELECT COUNT(*) AS count FROM trader_profiles p JOIN wallet_watchlist w ON w.wallet_address=p.address AND w.status='active' JOIN trader_base_quote_risk_state r ON r.wallet_address=p.address AND r.base_quote_mint=p.quote_mint JOIN trader_base_quote_performance perf ON perf.wallet_address=p.address AND perf.base_quote_mint=p.quote_mint WHERE p.status='following' AND p.qualification_status='qualified' AND p.quote_mint=(SELECT value FROM risk_configuration WHERE key='base_quote_mint' AND enabled=1) AND r.history_complete=1 AND r.disqualified=0 AND perf.valuation_complete=1 AND perf.window_end-perf.window_start=432000 AND perf.window_end BETWEEN CAST(strftime('%s','now') AS INTEGER)-900 AND CAST(strftime('%s','now') AS INTEGER)+60 AND EXISTS(SELECT 1 FROM ingestion_checkpoints c WHERE c.wallet_address=p.address AND c.provider='helius' AND c.completed=1 AND c.window_end=(SELECT MAX(c2.window_end) FROM ingestion_checkpoints c2 WHERE c2.wallet_address=p.address AND c2.provider='helius') AND c.window_end BETWEEN CAST(strftime('%s','now') AS INTEGER)-900 AND CAST(strftime('%s','now') AS INTEGER)+60)").first<CountRow>(),
  db.prepare("SELECT quote_mint,initial_capital_quote FROM paper_runtime_baseline WHERE singleton_id=1").first<{quote_mint:string;initial_capital_quote:number}>(),
  db.prepare("SELECT COUNT(*) AS count FROM paper_fills").first<CountRow>(),
  db.prepare("SELECT COUNT(*) AS count FROM paper_orders WHERE status='planned'").first<CountRow>(),
  db.prepare("SELECT COUNT(*) AS count FROM paper_signal_attempts a JOIN ingestion_events e ON e.event_id=a.event_id WHERE a.status='retry' AND e.processed=0").first<CountRow>(),
  db.prepare("SELECT COUNT(*) AS count FROM paper_signal_attempts a JOIN ingestion_events e ON e.event_id=a.event_id WHERE a.status IN ('filled','skipped') AND e.processed=0").first<CountRow>()
 ]);
 const rows=settingsResult.results??[],settings=new Map(rows.map(row=>[row.key,row]));
 const required=["base_quote_mint","paper_initial_capital_quote","paper_max_quote_age_ms","paper_max_signal_age_seconds","paper_simulated_slippage_bps","paper_fee_bps","paper_fixed_fee_quote","paper_max_price_impact_fraction","paper_source_equity_max_checkpoint_age_seconds","max_daily_loss_quote","max_portfolio_drawdown_fraction","max_total_open_exposure_quote","max_token_exposure_quote","max_trader_exposure_quote","max_position_exposure_quote","minimum_operating_reserve_quote","require_verified_tokens","minimum_token_organic_score","minimum_token_liquidity_usd","require_mint_authority_disabled","require_freeze_authority_disabled","maximum_top_holders_percentage","reject_provider_suspicious_flag","reject_transfer_fee_enabled","reject_mutable_metadata"];
 const missingSettings=required.filter(key=>!settings.has(key)||settings.get(key)?.enabled!==1);
 const mode=settings.get("mode")?.enabled===1?settings.get("mode")!.value:"observe";
 const counts={activeWallets:wallets?.count??0,qualifiedFollowedTraders:followed?.count??0,completeRiskStates:riskStates?.count??0,sourceDataReadyFollowed:sourceReady?.count??0,plannedPaperOrders:plannedOrders?.count??0,pendingSignalRetries:pendingRetries?.count??0,terminalSignalsNotFinalized:terminalSignals?.count??0};
 const blockers:string[]=[];
 let configurationError:string|null=null;
 if(missingSettings.length===0){
  try{await loadPaperRuntimeConfiguration(db);}
  catch(error){configurationError=error instanceof Error?error.message:"Paper configuration validation failed";}
 }
 if(configurationError)blockers.push("paper_execution_configuration_invalid");
 if(!environment.engineActive)blockers.push("background_engine_not_active");
 if(environment.enginePipelineHealthy===false)blockers.push("engine_pipeline_has_recent_errors");
 if(mode!=="paper")blockers.push("paper_mode_not_enabled");
 if(missingSettings.length)blockers.push("paper_execution_configuration_incomplete");
 if(!environment.heliusApiKeyConfigured)blockers.push("helius_api_key_missing");
 if(!environment.jupiterApiKeyConfigured)blockers.push("jupiter_api_key_missing_for_quote_and_token_metadata_rate_limits");
 if(!environment.birdeyeApiKeyConfigured)blockers.push("birdeye_api_key_missing_for_hourly_source_equity");
 if(counts.activeWallets===0)blockers.push("no_active_source_wallets");
 if(counts.qualifiedFollowedTraders===0)blockers.push("no_qualified_followed_traders");
 if(counts.completeRiskStates===0)blockers.push("no_complete_lifetime_risk_states");
 if(counts.qualifiedFollowedTraders>counts.completeRiskStates)blockers.push("qualified_followers_with_incomplete_risk_state");
 if(counts.qualifiedFollowedTraders>counts.sourceDataReadyFollowed)blockers.push("qualified_followers_with_stale_or_incomplete_source_data");
 if(counts.plannedPaperOrders>0)blockers.push("paper_orders_pending_recovery");
 if(counts.pendingSignalRetries>0)blockers.push("paper_signal_retries_pending");
 if(counts.terminalSignalsNotFinalized>0)blockers.push("paper_signals_pending_finalization");
 const configuredQuote=settings.get("base_quote_mint")?.value,configuredCapital=Number(settings.get("paper_initial_capital_quote")?.value);
 if(mode==="paper"&&!baseline&&(fills?.count??0)===0)blockers.push("paper_runtime_baseline_not_initialized");
 if((fills?.count??0)>0&&!baseline)blockers.push("paper_runtime_baseline_missing_after_fills");
 if(baseline&&(baseline.quote_mint!==configuredQuote||baseline.initial_capital_quote!==configuredCapital))blockers.push("paper_runtime_baseline_mismatch");
 const paused=await db.prepare("SELECT value FROM app_settings WHERE key='trading_paused'").first<{value:string}>();
 if(paused?.value!=="0")blockers.push("global_stop_engaged_new_buys_paused");
 return {ready:blockers.length===0,blockers,missingSettings,configurationError,counts,mode,engineActive:environment.engineActive};
}
