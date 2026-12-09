import {selectFollowingTraders} from "../analytics/following-selection.js";
import type {D1QueryBinding} from "./helius-service.js";
interface Settings {value:string}
interface CandidateRow {
 address:string;status:string;qualification_status:string|null;score:number|null;
 rolling_net_pnl:number|null;completed_trades:number|null;
 disqualified:number|null;history_complete:number|null;
}
export interface FollowingRebalanceResult {
 configured:boolean;reason?:string;quoteMint:string|null;maximum:number|null;
 eligible:number;selected:string[];demoted:string[];
}
/** Keeps the following set bounded and only promotes fully qualified, reconstructable wallets. */
export async function rebalanceFollowingTraders(db:D1QueryBinding):Promise<FollowingRebalanceResult>{
 const [quote,limit]=await Promise.all([
  db.prepare("SELECT value FROM risk_configuration WHERE key='base_quote_mint' AND enabled=1").first<Settings>(),
  db.prepare("SELECT value FROM risk_configuration WHERE key='max_active_traders' AND enabled=1").first<Settings>()
 ]);
 if(!quote?.value||!limit?.value){
  const followed=(await db.prepare("SELECT address FROM trader_profiles WHERE status='following'").all<{address:string}>()).results??[];
  await db.prepare("UPDATE trader_profiles SET status='candidate',updated_at=datetime('now') WHERE status='following'").run();
  return {configured:false,reason:"base_quote_mint_or_max_active_traders_not_configured",quoteMint:quote?.value??null,maximum:null,eligible:0,selected:[],demoted:followed.map(row=>row.address)};
 }
 const maximum=Number(limit.value);
 if(!Number.isInteger(maximum)||maximum<1||maximum>20){
  const followed=(await db.prepare("SELECT address FROM trader_profiles WHERE status='following'").all<{address:string}>()).results??[];
  await db.prepare("UPDATE trader_profiles SET status='candidate',updated_at=datetime('now') WHERE status='following'").run();
  return {configured:false,reason:"max_active_traders_is_invalid",quoteMint:quote.value,maximum:null,eligible:0,selected:[],demoted:followed.map(row=>row.address)};
 }
 const staleFollowing=(await db.prepare("SELECT p.address FROM trader_profiles p WHERE p.status='following' AND (p.quote_mint IS NULL OR p.quote_mint!=? OR NOT EXISTS(SELECT 1 FROM wallet_watchlist w WHERE w.wallet_address=p.address AND w.status='active'))").bind(quote.value).all<{address:string}>()).results??[];
 await db.prepare("UPDATE trader_profiles SET status='candidate',score=NULL,score_components_json=NULL,qualification_status='unscored',qualification_reason='watchlist_inactive_or_quote_changed',updated_at=datetime('now') WHERE status='following' AND (quote_mint IS NULL OR quote_mint!=? OR NOT EXISTS(SELECT 1 FROM wallet_watchlist w WHERE w.wallet_address=trader_profiles.address AND w.status='active'))").bind(quote.value).run();
 const rows=(await db.prepare("SELECT p.address,p.status,p.qualification_status,p.score,p.rolling_net_pnl,p.completed_trades,r.disqualified,r.history_complete FROM trader_profiles p JOIN wallet_watchlist w ON w.wallet_address=p.address AND w.status='active' LEFT JOIN trader_base_quote_risk_state r ON r.wallet_address=p.address AND r.base_quote_mint=? WHERE p.quote_mint=? AND p.status IN ('candidate','following')").bind(quote.value,quote.value).all<CandidateRow>()).results??[];
 const selection=selectFollowingTraders(rows.map(row=>({
  address:row.address,status:row.status,qualification_status:row.qualification_status,
  score:row.score,rolling_net_pnl:row.rolling_net_pnl,completed_trades:row.completed_trades,
  disqualified:row.disqualified??1,history_complete:row.history_complete??0
 })),maximum);
 for(const address of selection.demoted){
  await db.prepare("UPDATE trader_profiles SET status='candidate',updated_at=datetime('now') WHERE address=? AND status='following'").bind(address).run();
 }
 for(const address of selection.selected){
  await db.prepare("UPDATE trader_profiles SET status='following',updated_at=datetime('now') WHERE address=? AND status IN ('candidate','following') AND qualification_status='qualified'").bind(address).run();
 }
 return {configured:true,quoteMint:quote.value,maximum,eligible:selection.eligible,selected:selection.selected,demoted:[...new Set([...staleFollowing.map(row=>row.address),...selection.demoted])]};
}
