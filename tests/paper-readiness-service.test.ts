import {describe,expect,it,vi} from "vitest";
import {evaluatePaperReadiness} from "../src/paper/readiness-service.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";
const settings=[
 {key:"mode",value:"observe",enabled:1},{key:"base_quote_mint",value:"USDC",enabled:1},
 {key:"paper_initial_capital_quote",value:"100",enabled:1},{key:"paper_max_quote_age_ms",value:"5000",enabled:1},
 {key:"paper_max_signal_age_seconds",value:"900",enabled:1},
 {key:"paper_simulated_slippage_bps",value:"50",enabled:1},{key:"paper_fee_bps",value:"10",enabled:1},
 {key:"paper_fixed_fee_quote",value:"0",enabled:1},{key:"paper_max_price_impact_fraction",value:"0.02",enabled:1}
];
function database(rows:any[]=settings,counts:{activeWallets:number;qualifiedFollowedTraders:number;completeRiskStates:number;sourceDataReadyFollowed?:number;plannedPaperOrders?:number;pendingSignalRetries?:number;terminalSignalsNotFinalized?:number}={activeWallets:0,qualifiedFollowedTraders:0,completeRiskStates:0},baseline:any=null,fills=0){
 const statements:string[]=[];
 const db={prepare:(sql:string)=>{
  statements.push(sql);
  const stmt:any={bind:vi.fn().mockReturnThis(),all:vi.fn().mockResolvedValue({results:rows}),first:vi.fn().mockImplementation(async()=>sql.includes("paper_runtime_baseline")?baseline:sql.includes("paper_fills")?{count:fills}:sql.includes("paper_orders")?{count:counts.plannedPaperOrders??0}:sql.includes("paper_signal_attempts")?{count:sql.includes("status='retry'")?counts.pendingSignalRetries??0:counts.terminalSignalsNotFinalized??0}:sql.includes("JOIN trader_base_quote_performance")?{count:counts.sourceDataReadyFollowed??counts.completeRiskStates}:sql.includes("JOIN trader_base_quote_risk_state")?{count:counts.completeRiskStates}:sql.includes("FROM trader_profiles")?{count:counts.qualifiedFollowedTraders}:sql.includes("FROM wallet_watchlist")?{count:counts.activeWallets}:{count:counts.completeRiskStates})};
  return stmt;
 }} as unknown as D1QueryBinding & {queries:string[]};
 (db as any).queries=statements;
 return db;
}
const completePaperSettings=[
 ...settings,
 {key:"mode",value:"paper",enabled:1},
 {key:"base_quote_mint",value:"So11111111111111111111111111111111111111112",enabled:1},
 {key:"paper_initial_capital_quote",value:"100",enabled:1},
 {key:"paper_max_quote_age_ms",value:"5000",enabled:1},
 {key:"paper_max_signal_age_seconds",value:"900",enabled:1},
 {key:"paper_simulated_slippage_bps",value:"50",enabled:1},
 {key:"paper_fee_bps",value:"10001",enabled:1},
 {key:"paper_fixed_fee_quote",value:"0",enabled:1},
 {key:"paper_max_price_impact_fraction",value:"0.02",enabled:1},
 {key:"paper_source_equity_max_checkpoint_age_seconds",value:"3600",enabled:1},
 {key:"max_daily_loss_quote",value:"10",enabled:1},
 {key:"max_portfolio_drawdown_fraction",value:"0.2",enabled:1},
 {key:"max_total_open_exposure_quote",value:"50",enabled:1},
 {key:"max_token_exposure_quote",value:"20",enabled:1},
 {key:"max_trader_exposure_quote",value:"30",enabled:1},
 {key:"max_position_exposure_quote",value:"10",enabled:1},
 {key:"minimum_operating_reserve_quote",value:"5",enabled:1},
 {key:"require_verified_tokens",value:"true",enabled:1},
 {key:"minimum_token_organic_score",value:"50",enabled:1},
 {key:"minimum_token_liquidity_usd",value:"10000",enabled:1},
 {key:"require_mint_authority_disabled",value:"true",enabled:1},
 {key:"require_freeze_authority_disabled",value:"true",enabled:1},
 {key:"maximum_top_holders_percentage",value:"20",enabled:1},
 {key:"reject_provider_suspicious_flag",value:"true",enabled:1},
 {key:"reject_transfer_fee_enabled",value:"true",enabled:1},
 {key:"reject_mutable_metadata",value:"true",enabled:1}
];
describe("paper readiness diagnostics",()=>{
 it("rejects malformed stored paper settings instead of reporting configuration as complete",async()=>{
  const report=await evaluatePaperReadiness(database(completePaperSettings,{activeWallets:1,qualifiedFollowedTraders:1,completeRiskStates:1,sourceDataReadyFollowed:1}),{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:true,enginePipelineHealthy:true});
  expect(report.missingSettings).toEqual([]);
  expect(report.configurationError).toContain("configuration failed validation");
  expect(report.blockers).toContain("paper_execution_configuration_invalid");
  expect(report.ready).toBe(false);
 });

 it("rejects zero exposure limits that the settings API does not permit",async()=>{
  const rows=completePaperSettings.map(row=>row.key==="paper_fee_bps"?{...row,value:"10"}:row.key==="max_token_exposure_quote"?{...row,value:"0"}:row);
  const report=await evaluatePaperReadiness(database(rows,{activeWallets:1,qualifiedFollowedTraders:1,completeRiskStates:1,sourceDataReadyFollowed:1}),{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:true,enginePipelineHealthy:true});
  expect(report.configurationError).toContain("portfolio risk limits failed validation");
  expect(report.blockers).toContain("paper_execution_configuration_invalid");
 });
 it("treats a disabled paper-mode setting as observe mode",async()=>{
  const rows=[...settings,{key:"mode",value:"paper",enabled:0}];
  const report=await evaluatePaperReadiness(database(rows),{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:true});
  expect(report.mode).toBe("observe");
  expect(report.blockers).toContain("paper_mode_not_enabled");
 });
 it("reports the explicit blockers without pretending paper mode is ready",async()=>{
  const report=await evaluatePaperReadiness(database(),{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:true});
  expect(report.ready).toBe(false);
  expect(report.mode).toBe("observe");
  expect(report.blockers).toContain("paper_mode_not_enabled");
  expect(report.blockers).toContain("global_stop_engaged_new_buys_paused");
 });
 it("identifies missing configuration, credentials, wallets and qualified traders",async()=>{
  const report=await evaluatePaperReadiness(database(settings.slice(0,2)),{heliusApiKeyConfigured:false,jupiterApiKeyConfigured:false,birdeyeApiKeyConfigured:false,engineActive:false});
  expect(report.missingSettings.length).toBeGreaterThan(0);
  expect(report.blockers).toContain("paper_execution_configuration_incomplete");
  expect(report.blockers).toContain("helius_api_key_missing");
  expect(report.blockers).toContain("jupiter_api_key_missing_for_quote_and_token_metadata_rate_limits");
  expect(report.blockers).toContain("birdeye_api_key_missing_for_hourly_source_equity");
  expect(report.blockers).toContain("no_active_source_wallets");
  expect(report.blockers).toContain("no_qualified_followed_traders");
 });

 it("blocks paper readiness if the frozen quote or starting capital no longer matches",async()=>{
  const rows=[...settings,{key:"paper_source_equity_max_checkpoint_age_seconds",value:"3600",enabled:1}];
  const baseline={quote_mint:"OTHER",initial_capital_quote:100};
  const report=await evaluatePaperReadiness(database(rows,{activeWallets:1,qualifiedFollowedTraders:1,completeRiskStates:1},baseline,5),{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:true});
  expect(report.blockers).toContain("paper_runtime_baseline_mismatch");
 });

 it("blocks readiness when the engine reports recent pipeline errors",async()=>{
  const report=await evaluatePaperReadiness(database(),{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:true,enginePipelineHealthy:false});
  expect(report.blockers).toContain("engine_pipeline_has_recent_errors");
 });
 it("counts only currently active watchlist followers on the configured base quote",async()=>{
  const db=database(settings,{activeWallets:1,qualifiedFollowedTraders:1,completeRiskStates:1,sourceDataReadyFollowed:1});
  await evaluatePaperReadiness(db,{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:true,enginePipelineHealthy:true});
  const queries=(db as any).queries as string[];
  const followerQueries=queries.filter(sql=>sql.includes("FROM trader_profiles"));
  expect(followerQueries.length).toBe(3);
  expect(followerQueries.every(sql=>sql.includes("JOIN wallet_watchlist w")&&sql.includes("w.status='active'")&&sql.includes("key='base_quote_mint'"))).toBe(true);
 });
 it("blocks readiness while paper orders or source signals need recovery",async()=>{
  const report=await evaluatePaperReadiness(database(settings,{activeWallets:1,qualifiedFollowedTraders:1,completeRiskStates:1,sourceDataReadyFollowed:1,plannedPaperOrders:1,pendingSignalRetries:2,terminalSignalsNotFinalized:1}),{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:true,enginePipelineHealthy:true});
  expect(report.counts).toMatchObject({plannedPaperOrders:1,pendingSignalRetries:2,terminalSignalsNotFinalized:1});
  expect(report.blockers).toContain("paper_orders_pending_recovery");
  expect(report.blockers).toContain("paper_signal_retries_pending");
  expect(report.blockers).toContain("paper_signals_pending_finalization");
 });
 it("blocks readiness when qualified followers have stale or incomplete source data",async()=>{
  const report=await evaluatePaperReadiness(database(settings,{activeWallets:2,qualifiedFollowedTraders:2,completeRiskStates:2,sourceDataReadyFollowed:1}),{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:true,enginePipelineHealthy:true});
  expect(report.blockers).toContain("qualified_followers_with_stale_or_incomplete_source_data");
  expect(report.counts.sourceDataReadyFollowed).toBe(1);
 });
 it("reports an inactive Durable Object engine as a readiness blocker",async()=>{
  const report=await evaluatePaperReadiness(database(),{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:false});
  expect(report.blockers).toContain("background_engine_not_active");
  expect(report.engineActive).toBe(false);
 });

 it("requires the first paper runtime baseline before reporting ready",async()=>{
  const rows=settings.map(row=>row.key==="mode"?{...row,value:"paper"}:row);
  const report=await evaluatePaperReadiness(database(rows,{activeWallets:1,qualifiedFollowedTraders:1,completeRiskStates:1},null,0),{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:true});
  expect(report.blockers).toContain("paper_runtime_baseline_not_initialized");
 });

 it("blocks readiness when any qualified followed trader lacks complete risk state",async()=>{
  const rows=[...settings,{key:"paper_source_equity_max_checkpoint_age_seconds",value:"3600",enabled:1}];
  const report=await evaluatePaperReadiness(database(rows,{activeWallets:2,qualifiedFollowedTraders:2,completeRiskStates:1},{quote_mint:"USDC",initial_capital_quote:100},0),{heliusApiKeyConfigured:true,jupiterApiKeyConfigured:true,birdeyeApiKeyConfigured:true,engineActive:true});
  expect(report.blockers).toContain("qualified_followers_with_incomplete_risk_state");
 });
});
