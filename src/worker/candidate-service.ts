import { scoreTraderCandidate } from "../analytics/trader-scoring.js";
import type { RollingTraderPerformance } from "../analytics/rolling-performance.js";
import type { D1QueryBinding } from "./helius-service.js";

interface SettingRow {key:string;value:string}
interface TraderRiskStateRow {history_complete:number;disqualified:number;disqualification_reasons:string}
interface PerformanceRow {
 wallet_address:string;base_quote_mint:string;window_start:number;window_end:number;valuation_complete:number;unpriced_quote_mints_json:string;
 completed_trades:number;wins:number;losses:number;win_rate:number;
 gross_pnl_quote:number;net_pnl_quote:number;fees_quote:number;profit_factor:number|null;
 max_drawdown_quote:number;max_drawdown_fraction:number;consecutive_losses:number;average_return_fraction:number;
}
export interface CandidateRefreshResult {scored:number;qualified:number;unqualified:number;unscored:number;quoteMint:string|null}

/** Scores watched source wallets only when all operator-selected quote and scoring settings exist. */
export async function refreshCandidateProfiles(db:D1QueryBinding,walletAddresses?:string[],batchLimit=25):Promise<CandidateRefreshResult>{
 if(!Number.isInteger(batchLimit)||batchLimit<1||batchLimit>100)throw new RangeError("batchLimit must be between 1 and 100");
 const watched=walletAddresses!==undefined
  ? [...new Set(walletAddresses)].slice(0,batchLimit).map(wallet_address=>({wallet_address}))
  : (await db.prepare("SELECT w.wallet_address FROM wallet_watchlist w LEFT JOIN trader_profiles p ON p.address=w.wallet_address WHERE w.status='active' ORDER BY COALESCE(p.updated_at,'1970-01-01'),w.added_at LIMIT ?").bind(batchLimit).all<{wallet_address:string}>()).results??[];
 const addresses=watched.map(row=>row.wallet_address);
 const settingsRows=(await db.prepare("SELECT key,value FROM risk_configuration WHERE enabled=1").all<SettingRow>()).results??[];
 const settings=new Map(settingsRows.map(row=>[row.key,row.value]));
 const quoteMint=settings.get("base_quote_mint")??null;
 const required=[
  "base_quote_mint","scoring_weight_return","scoring_weight_win_rate","scoring_weight_profit_factor",
  "scoring_weight_drawdown","scoring_weight_sample_reliability","target_return_fraction","target_profit_factor",
  "target_maximum_drawdown_fraction","minimum_trade_sample","minimum_completed_trades","minimum_net_profit_quote",
  "minimum_win_rate","minimum_profit_factor","maximum_drawdown_fraction"
 ];
 const configured=required.every(key=>settings.has(key));
 const thresholds={
  minimumCompletedTrades:Number(settings.get("minimum_completed_trades")),
  minimumNetProfitQuote:Number(settings.get("minimum_net_profit_quote")),
  minimumWinRate:Number(settings.get("minimum_win_rate")),
  minimumProfitFactor:Number(settings.get("minimum_profit_factor")),
  maximumDrawdownFraction:Number(settings.get("maximum_drawdown_fraction"))
 };
 const thresholdsValid=Number.isInteger(thresholds.minimumCompletedTrades)&&thresholds.minimumCompletedTrades>=1&&
  Number.isFinite(thresholds.minimumNetProfitQuote)&&thresholds.minimumNetProfitQuote>=0&&
  Number.isFinite(thresholds.minimumWinRate)&&thresholds.minimumWinRate>=0&&thresholds.minimumWinRate<=1&&
  Number.isFinite(thresholds.minimumProfitFactor)&&thresholds.minimumProfitFactor>=0&&
  Number.isFinite(thresholds.maximumDrawdownFraction)&&thresholds.maximumDrawdownFraction>=0&&thresholds.maximumDrawdownFraction<=1;
 const result:CandidateRefreshResult={scored:0,qualified:0,unqualified:0,unscored:0,quoteMint};
 for(const address of addresses){
  await db.prepare("INSERT OR IGNORE INTO trader_profiles(address,status) VALUES(?,'candidate')").bind(address).run();
  if(!configured||!quoteMint||!thresholdsValid){
   const reason=!configured||!quoteMint?"risk_configuration_incomplete":"invalid_scoring_configuration";
   await db.prepare("UPDATE trader_profiles SET status=CASE WHEN status='following' THEN 'candidate' ELSE status END,score=NULL,score_components_json=NULL,qualification_status='unscored',qualification_reason=?,quote_mint=?,updated_at=datetime('now') WHERE address=?")
    .bind(reason,quoteMint,address).run();
   result.unscored++;continue;
  }
  const checkpoint=await db.prepare("SELECT completed,window_end FROM ingestion_checkpoints WHERE wallet_address=? AND provider='helius' ORDER BY window_end DESC,updated_at DESC LIMIT 1")
   .bind(address).first<{completed:number;window_end:number}>();
  const checkpointAgeSeconds=checkpoint?Math.floor(Date.now()/1000)-checkpoint.window_end:Infinity;
  if(!checkpoint||checkpoint.completed!==1||checkpointAgeSeconds>15*60||checkpointAgeSeconds< -60){
   await db.prepare("UPDATE trader_profiles SET status=CASE WHEN status='following' THEN 'candidate' ELSE status END,score=NULL,score_components_json=NULL,qualification_status='unscored',qualification_reason='ingestion_history_incomplete_or_stale',quote_mint=?,updated_at=datetime('now') WHERE address=?")
    .bind(quoteMint,address).run();
   result.unscored++;continue;
  }
  const riskState=await db.prepare("SELECT history_complete,disqualified,disqualification_reasons FROM trader_base_quote_risk_state WHERE wallet_address=? AND base_quote_mint=?")
   .bind(address,quoteMint).first<TraderRiskStateRow>();
  if(!riskState||riskState.history_complete!==1){
   await db.prepare("UPDATE trader_profiles SET status=CASE WHEN status='following' THEN 'candidate' ELSE status END,score=NULL,score_components_json=NULL,qualification_status='unscored',qualification_reason='trader_risk_history_incomplete',quote_mint=?,updated_at=datetime('now') WHERE address=?")
    .bind(quoteMint,address).run();
   result.unscored++;continue;
  }
  if(riskState.disqualified===1){
   let reasons:string[]=[];
   try{const parsed=JSON.parse(riskState.disqualification_reasons);if(Array.isArray(parsed))reasons=parsed.filter((reason):reason is string=>typeof reason==="string");}catch{}
   const reason=reasons.length?reasons.join(","):"trader_risk_disqualified";
   await db.prepare("UPDATE trader_profiles SET status='disqualified',score=NULL,score_components_json=NULL,qualification_status='not_qualified',qualification_reason=?,quote_mint=?,updated_at=datetime('now') WHERE address=?")
    .bind(reason,quoteMint,address).run();
   result.unqualified++;continue;
  }
  const row=await db.prepare("SELECT wallet_address,base_quote_mint,window_start,window_end,completed_trades,wins,losses,win_rate,gross_pnl_quote,net_pnl_quote,fees_quote,profit_factor,max_drawdown_quote,max_drawdown_fraction,consecutive_losses,average_return_fraction,valuation_complete,unpriced_quote_mints_json FROM trader_base_quote_performance WHERE wallet_address=? AND base_quote_mint=? ORDER BY window_end DESC LIMIT 1")
   .bind(address,quoteMint).first<PerformanceRow>();
  if(!row){
   await db.prepare("UPDATE trader_profiles SET status=CASE WHEN status='following' THEN 'candidate' ELSE status END,score=NULL,score_components_json=NULL,qualification_status='unscored',qualification_reason='no_complete_cross_quote_performance',quote_mint=?,updated_at=datetime('now') WHERE address=?")
    .bind(quoteMint,address).run();
   result.unscored++;continue;
  }
  if(!Number.isSafeInteger(row.window_start)||!Number.isSafeInteger(row.window_end)||row.window_end-row.window_start!==5*24*60*60){
   await db.prepare("UPDATE trader_profiles SET status=CASE WHEN status='following' THEN 'candidate' ELSE status END,score=NULL,score_components_json=NULL,qualification_status='unscored',qualification_reason='invalid_five_day_evaluation_window',quote_mint=?,updated_at=datetime('now') WHERE address=?")
    .bind(quoteMint,address).run();
   result.unscored++;continue;
  }
  if(row.valuation_complete!==1){
   let unpriced:string[]=[];
   try{const parsed=JSON.parse(row.unpriced_quote_mints_json);if(Array.isArray(parsed))unpriced=parsed.filter((mint):mint is string=>typeof mint==="string");}catch{}
   const reason=unpriced.length?"cross_quote_valuation_incomplete:"+unpriced.join(","):"cross_quote_valuation_incomplete";
   await db.prepare("UPDATE trader_profiles SET status=CASE WHEN status='following' THEN 'candidate' ELSE status END,score=NULL,score_components_json=NULL,qualification_status='unscored',qualification_reason=?,quote_mint=?,updated_at=datetime('now') WHERE address=?")
    .bind(reason,quoteMint,address).run();
   result.unscored++;continue;
  }
  const snapshotAgeSeconds=Math.floor(Date.now()/1000)-row.window_end;
  if(snapshotAgeSeconds>15*60||snapshotAgeSeconds< -60){
   await db.prepare("UPDATE trader_profiles SET status=CASE WHEN status='following' THEN 'candidate' ELSE status END,score=NULL,score_components_json=NULL,qualification_status='unscored',qualification_reason='performance_snapshot_stale',quote_mint=?,updated_at=datetime('now') WHERE address=?")
    .bind(quoteMint,address).run();
   result.unscored++;continue;
  }
  const performance:RollingTraderPerformance={
   traderAddress:address,windowStart:row.window_start*1000,windowEnd:row.window_end*1000,
   completedTrades:row.completed_trades,wins:row.wins,losses:row.losses,winRate:row.win_rate,
   grossPnlQuote:row.gross_pnl_quote,netPnlQuote:row.net_pnl_quote,feesQuote:row.fees_quote,
   profitFactor:row.profit_factor,maxDrawdownQuote:row.max_drawdown_quote,
   maxDrawdownFraction:row.max_drawdown_fraction,consecutiveLosses:row.consecutive_losses,
   averageReturnFraction:row.average_return_fraction
  };
  let score:ReturnType<typeof scoreTraderCandidate>;
  try{
   score=scoreTraderCandidate(performance,{
    return:Number(settings.get("scoring_weight_return")),winRate:Number(settings.get("scoring_weight_win_rate")),
    profitFactor:Number(settings.get("scoring_weight_profit_factor")),drawdown:Number(settings.get("scoring_weight_drawdown")),
    sampleReliability:Number(settings.get("scoring_weight_sample_reliability"))
   },{
    targetReturnFraction:Number(settings.get("target_return_fraction")),
    targetProfitFactor:Number(settings.get("target_profit_factor")),
    maximumDrawdownFraction:Number(settings.get("target_maximum_drawdown_fraction")),
    minimumTradeSample:Number(settings.get("minimum_trade_sample"))
   });
  }catch{
   await db.prepare("UPDATE trader_profiles SET status=CASE WHEN status='following' THEN 'candidate' ELSE status END,score=NULL,score_components_json=NULL,qualification_status='unscored',qualification_reason='invalid_scoring_configuration',quote_mint=?,updated_at=datetime('now') WHERE address=?")
    .bind(quoteMint,address).run();
   result.unscored++;continue;
  }
  const reasons:string[]=[];
  if(performance.completedTrades<thresholds.minimumCompletedTrades)reasons.push("insufficient_trade_sample");
  if(performance.netPnlQuote<thresholds.minimumNetProfitQuote)reasons.push("net_profit_below_threshold");
  if(performance.winRate<thresholds.minimumWinRate)reasons.push("win_rate_below_threshold");
  const effectiveProfitFactor=performance.profitFactor??(performance.netPnlQuote>0?Number.POSITIVE_INFINITY:0);
  if(effectiveProfitFactor<thresholds.minimumProfitFactor)reasons.push("profit_factor_below_threshold");
  if(performance.maxDrawdownFraction>thresholds.maximumDrawdownFraction)reasons.push("drawdown_above_threshold");
  if(performance.consecutiveLosses>=3)reasons.push("three_consecutive_losses");
  const qualificationStatus=reasons.length===0?"qualified":"not_qualified";
  await db.prepare("UPDATE trader_profiles SET score=?,score_components_json=?,rolling_net_pnl=?,win_rate=?,completed_trades=?,consecutive_losses=?,qualification_status=?,qualification_reason=?,quote_mint=?,updated_at=datetime('now') WHERE address=?")
   .bind(score.score,JSON.stringify(score.components),performance.netPnlQuote,performance.winRate,performance.completedTrades,performance.consecutiveLosses,
    qualificationStatus,reasons.length?reasons.join(","):null,quoteMint,address).run();
  result.scored++;if(qualificationStatus==="qualified")result.qualified++;else result.unqualified++;
 }
 return result;
}
