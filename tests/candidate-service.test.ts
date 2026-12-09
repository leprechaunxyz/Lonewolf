import {describe,expect,it} from "vitest";
import {refreshCandidateProfiles} from "../src/worker/candidate-service.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";

const quote="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const settings=[
 ["base_quote_mint",quote],["scoring_weight_return","0.2"],["scoring_weight_win_rate","0.2"],
 ["scoring_weight_profit_factor","0.2"],["scoring_weight_drawdown","0.2"],["scoring_weight_sample_reliability","0.2"],
 ["target_return_fraction","0.1"],["target_profit_factor","2"],["target_maximum_drawdown_fraction","0.2"],
 ["minimum_trade_sample","5"],["minimum_completed_trades","5"],["minimum_net_profit_quote","0"],
 ["minimum_win_rate","0.6"],["minimum_profit_factor","1.2"],["maximum_drawdown_fraction","0.3"]
].map(([key,value])=>({key,value}));

function makeDb(configured=true,riskState:any={history_complete:1,disqualified:0,disqualification_reasons:"[]"},performanceAgeSeconds=0,valuationComplete=1,performanceMissing=false,invalidScoring=false,invalidThreshold=false,backfillComplete=true,backfillAgeSeconds=0,performanceWindowSeconds=5*24*60*60,performanceDrawdownFraction=0.1){
 const writes:Array<{sql:string;values:unknown[]}>=[],queries:string[]=[],windowEnd=Math.floor(Date.now()/1000)-performanceAgeSeconds,performance={wallet_address:"wallet",base_quote_mint:quote,valuation_complete:valuationComplete,unpriced_quote_mints_json:valuationComplete?"[]":JSON.stringify(["So11111111111111111111111111111111111111112"]),window_start:windowEnd-performanceWindowSeconds,window_end:windowEnd,completed_trades:10,wins:7,losses:3,win_rate:0.7,gross_pnl_quote:15,net_pnl_quote:12,fees_quote:3,profit_factor:2,max_drawdown_quote:2,max_drawdown_fraction:performanceDrawdownFraction,consecutive_losses:0,average_return_fraction:0.15};
 const db={prepare:(sql:string)=>{
  queries.push(sql);
  let values:unknown[]=[];const stmt={
   bind(...args:unknown[]){values=args;return stmt;},
   async all(){if(sql.includes("wallet_watchlist"))return {results:[{wallet_address:"wallet"}]};if(sql.includes("risk_configuration"))return {results:configured?settings.map(row=>invalidScoring&&row.key==="scoring_weight_return"?{...row,value:"not-a-number"}:invalidThreshold&&row.key==="minimum_win_rate"?{...row,value:"not-a-number"}:row):[]};return {results:[]};},
   async first(){if(sql.includes("ingestion_checkpoints"))return backfillComplete?{completed:1,window_end:Math.floor(Date.now()/1000)-backfillAgeSeconds}:null;if(sql.includes("trader_base_quote_risk_state"))return riskState;if(sql.includes("trader_base_quote_performance"))return configured&&!performanceMissing?performance:null;return null;},
   async run(){writes.push({sql,values});return {meta:{changes:1}};}
  };return stmt;
 }} as unknown as D1QueryBinding;
 return {db,writes,queries};
}
describe("refreshCandidateProfiles",()=>{
 it("leaves candidates unscored until all operator settings are configured",async()=>{
  const {db,writes}=makeDb(false);
  const result=await refreshCandidateProfiles(db);
  expect(result.unscored).toBe(1);
  expect(writes.some(w=>w.values.some(value=>value==="risk_configuration_incomplete"))).toBe(true);
  const update=writes.find(w=>w.values.some(value=>value==="risk_configuration_incomplete"));
  expect(update?.sql).toContain("status=CASE WHEN status='following' THEN 'candidate' ELSE status END");
  expect(update?.sql).toContain("score=NULL,score_components_json=NULL");
 });
 it("demotes a previously followed wallet when scoring weights are invalid",async()=>{
  const {db,writes}=makeDb(true,{history_complete:1,disqualified:0,disqualification_reasons:"[]"},0,1,false,true);
  const result=await refreshCandidateProfiles(db);
  expect(result.unscored).toBe(1);
  const update=writes.find(w=>w.sql.includes("invalid_scoring_configuration"));
  expect(update?.sql).toContain("status=CASE WHEN status='following' THEN 'candidate' ELSE status END");
 });
 it("demotes a previously followed wallet when a qualification threshold is invalid",async()=>{
  const {db,writes}=makeDb(true,{history_complete:1,disqualified:0,disqualification_reasons:"[]"},0,1,false,false,true);
  const result=await refreshCandidateProfiles(db);
  expect(result.unscored).toBe(1);
  const update=writes.find(w=>w.values.some(v=>v==="invalid_scoring_configuration"));
  expect(update?.sql).toContain("status=CASE WHEN status='following' THEN 'candidate' ELSE status END");
 });
 it("scores and qualifies a wallet against its configured base quote",async()=>{
  const {db,writes,queries}=makeDb(true);
  const result=await refreshCandidateProfiles(db);
  expect(queries.some(sql=>sql.includes("ingestion_checkpoints")&&sql.includes("ORDER BY window_end DESC,updated_at DESC"))).toBe(true);
  expect(result.scored).toBe(1);
  expect(result.qualified).toBe(1);
  const update=writes.find(w=>w.sql.includes("qualification_status=?"));
  expect(update?.values[6]).toBe("qualified");
  const components=JSON.parse(String(update?.values[1]));
  expect(components).toHaveProperty("return");
  expect(components).toHaveProperty("winRate");
  expect(components).toHaveProperty("profitFactor");
  expect(components).toHaveProperty("drawdown");
  expect(components).toHaveProperty("sampleReliability");
  expect(update?.values[8]).toBe(quote);
 });

 it("demotes a previously followed wallet when its Helius ingestion checkpoint is incomplete",async()=>{
  const {db,writes}=makeDb(true,{history_complete:1,disqualified:0,disqualification_reasons:"[]"},0,1,false,false,false,false);
  const result=await refreshCandidateProfiles(db);
  expect(result.unscored).toBe(1);
  const update=writes.find(w=>w.sql.includes("ingestion_history_incomplete_or_stale"));
  expect(update?.sql).toContain("status=CASE WHEN status='following' THEN 'candidate' ELSE status END");
 });
 it("does not qualify from a stale Helius ingestion checkpoint",async()=>{
  const {db,writes}=makeDb(true,{history_complete:1,disqualified:0,disqualification_reasons:"[]"},0,1,false,false,false,true,3600);
  const result=await refreshCandidateProfiles(db);
  expect(result.unscored).toBe(1);
  expect(writes.some(w=>w.sql.includes("ingestion_history_incomplete_or_stale"))).toBe(true);
 });
 it("does not cap a greater-than-100-percent drawdown at the qualification threshold",async()=>{
  const {db,writes}=makeDb(true,{history_complete:1,disqualified:0,disqualification_reasons:"[]"},0,1,false,false,false,true,0,5*24*60*60,2);
  const result=await refreshCandidateProfiles(db);
  expect(result.unqualified).toBe(1);
  expect(result.unscored).toBe(0);
  expect(writes.some(w=>w.values.includes("drawdown_above_threshold"))).toBe(true);
 });
 it("does not qualify a trader when lifetime risk history is incomplete",async()=>{
  const {db,writes}=makeDb(true,{history_complete:0,disqualified:0,disqualification_reasons:"[]"});
  const result=await refreshCandidateProfiles(db);
  expect(result.unscored).toBe(1);
  expect(writes.some(w=>w.sql.includes("trader_risk_history_incomplete"))).toBe(true);
 });
 it("permanently disqualifies a trader when the lifetime risk state triggers",async()=>{
  const {db,writes}=makeDb(true,{history_complete:1,disqualified:1,disqualification_reasons:'["profit_protection_giveback"]'});
  const result=await refreshCandidateProfiles(db);
  expect(result.unqualified).toBe(1);
  const update=writes.find(w=>w.sql.includes("status='disqualified'"));
  expect(update?.values[0]).toBe("profit_protection_giveback");
 });

 it("rejects a performance row that does not cover the full five-day window",async()=>{
  const {db,writes}=makeDb(true,{history_complete:1,disqualified:0,disqualification_reasons:"[]"},0,1,false,false,false,true,0,4*24*60*60);
  const result=await refreshCandidateProfiles(db);
  expect(result.unscored).toBe(1);
  expect(writes.some(w=>w.sql.includes("invalid_five_day_evaluation_window"))).toBe(true);
 });
 it("does not qualify from stale five-day performance snapshots",async()=>{
  const {db,writes}=makeDb(true,{history_complete:1,disqualified:0,disqualification_reasons:"[]"},3600);
  const result=await refreshCandidateProfiles(db);
  expect(result.unscored).toBe(1);
  expect(writes.some(w=>w.sql.includes("performance_snapshot_stale"))).toBe(true);
 });

 it("demotes a previously followed wallet when its latest performance row is missing",async()=>{
  const {db,writes}=makeDb(true,{history_complete:1,disqualified:0,disqualification_reasons:"[]"},0,1,true);
  const result=await refreshCandidateProfiles(db);
  expect(result.unscored).toBe(1);
  const update=writes.find(w=>w.sql.includes("no_complete_cross_quote_performance"));
  expect(update?.sql).toContain("status=CASE WHEN status='following' THEN 'candidate' ELSE status END");
 });
 it("does not score a wallet when any quote asset lacks historical conversion coverage",async()=>{
  const {db,writes}=makeDb(true,{history_complete:1,disqualified:0,disqualification_reasons:"[]"},0,0);
  const result=await refreshCandidateProfiles(db);
  expect(result.unscored).toBe(1);
  const update=writes.find(w=>w.values.some(v=>String(v).includes("cross_quote_valuation_incomplete")));
  expect(update).toBeDefined();
 });
});
