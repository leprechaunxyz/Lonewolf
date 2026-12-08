import { PositionLedger } from "../portfolio/position-ledger.js";
import { analyzeRollingPerformance, type CompletedTrade } from "../analytics/rolling-performance.js";
import { analyzeCumulativeTraderRisk, type RealizedPnlEvent } from "../analytics/cumulative-trader-risk.js";
import { HistoricalQuoteConverter, type HistoricalUsdPriceProvider } from "../analytics/historical-quote-converter.js";
import { normalizeQuoteHistory } from "../analytics/base-quote-performance.js";
import type { WalletActivityEvent } from "../ingestion/events.js";
import type { D1QueryBinding } from "./helius-service.js";

interface EventRow { payload_json: string }
interface RiskStateRow {profit_high_water_mark_quote:number;disqualified:number;disqualification_reasons:string}
interface BaseQuoteRiskStateRow {current_net_pnl_quote:number;profit_high_water_mark_quote:number;consecutive_losses:number;disqualified:number;disqualification_reasons:string}
export interface RebuildOptions {baseQuoteMint?:string;historicalPriceProvider?:HistoricalUsdPriceProvider;}
interface RebuildPositionResult {
  walletsProcessed: number;
  eventsRead: number;
  positionsWritten: number;
  tradeEventsWritten: number;
  incompleteTokens: number;
  performanceRowsWritten: number;
  riskRowsWritten: number;
  errors: Array<{walletAddress:string;error:string}>;
}

/**
 * Rebuilds source-wallet positions from the full normalized event history.
 * Tokens touched by transfers, liquidity, airdrops, ambiguous events, or
 * oversells are marked incomplete and excluded from trusted positions/PnL.
 */
export async function rebuildWalletPositions(db:D1QueryBinding,walletAddresses?:string[],options:RebuildOptions={}):Promise<RebuildPositionResult>{
 const configuredBaseQuote=options.baseQuoteMint??(await db.prepare("SELECT value FROM risk_configuration WHERE key='base_quote_mint' AND enabled=1").first<{value:string}>())?.value;
 const quoteConverter=configuredBaseQuote&&options.historicalPriceProvider?new HistoricalQuoteConverter(db,options.historicalPriceProvider):undefined;
 const watched=walletAddresses !== undefined
  ? [...new Set(walletAddresses)].map(wallet_address=>({wallet_address}))
  : (await db.prepare("SELECT wallet_address FROM wallet_watchlist WHERE status='active'").all<{wallet_address:string}>()).results??[];
 const targets=watched.map(row=>row.wallet_address);
 const placeholders=targets.map(()=>"?").join(",");
 const rows=targets.length
  ? (await db.prepare("SELECT payload_json FROM ingestion_events WHERE provider='helius' AND wallet_address IN ("+placeholders+") ORDER BY wallet_address,slot,event_index").bind(...targets).all<EventRow>()).results??[]
  : [];
 const byWallet=new Map<string,WalletActivityEvent[]>();
 for(const row of watched)byWallet.set(row.wallet_address,[]);
 for(const row of rows){
  try{
   const event=JSON.parse(row.payload_json) as WalletActivityEvent;
   if(!event.walletAddress)continue;
   const list=byWallet.get(event.walletAddress)??[];
   list.push(event);byWallet.set(event.walletAddress,list);
  }catch{}
 }
 const result:RebuildPositionResult={walletsProcessed:0,eventsRead:rows.length,positionsWritten:0,tradeEventsWritten:0,incompleteTokens:0,performanceRowsWritten:0,riskRowsWritten:0,errors:[]};
 for(const [wallet,events] of byWallet){
  try{
   const incomplete=new Map<string,string>();
   const walletIntegrity=await db.prepare("SELECT reason FROM wallet_history_integrity WHERE wallet_address=? AND status='incomplete'").bind(wallet).first<{reason:string}>();
   if(walletIntegrity)incomplete.set("*",walletIntegrity.reason);
   for(const event of events){
    if(event.classification!=="swap_trade"){
     for(const mint of event.affectedMints??[]) incomplete.set(mint,"non_swap_activity:"+event.classification);
    }
   }
   const ledger=new PositionLedger();
   const tradeRows:Array<{event:WalletActivityEvent;realizedPnlQuote:number|null}>=[];
   type Cycle = {openedAt:number;entryNotionalQuote:number;netPnlQuote:number;feesQuote:number};
   const cycles=new Map<string,Cycle>();
   const completedByQuote=new Map<string,Array<CompletedTrade & {tokenMint:string}>>();
   const realizedByQuote=new Map<string,Array<RealizedPnlEvent & {tokenMint:string}>>();
   for(const event of events){
    if(event.classification!=="swap_trade"||!event.tokenMint)continue;
    if(incomplete.has("*")||incomplete.has(event.tokenMint))continue;
    const before=ledger.snapshot().realizedPnlQuote;
    try{
     const status=ledger.apply(event);
     if(status!=="applied")continue;
     const afterSnapshot=ledger.snapshot();
     const realizedPnlQuote=event.side==="sell"?afterSnapshot.realizedPnlQuote-before:null;
     tradeRows.push({event,realizedPnlQuote});
     if(event.side==="sell"&&realizedPnlQuote!==null){
      const realized=realizedByQuote.get(event.quoteMint!)??[];
      realized.push({eventId:event.eventId,closedAt:event.blockTime*1000,netPnlQuote:realizedPnlQuote,tokenMint:event.tokenMint!});
      realizedByQuote.set(event.quoteMint!,realized);
     }
     const cycleKey=event.tokenMint+":"+event.quoteMint;
     if(event.side==="buy"){
      const cycle=cycles.get(cycleKey)??{openedAt:event.blockTime*1000,entryNotionalQuote:0,netPnlQuote:0,feesQuote:0};
      cycle.entryNotionalQuote+=event.quoteAmount!+(event.feeQuoteAmount??0);
      cycle.feesQuote+=event.feeQuoteAmount??0;
      cycles.set(cycleKey,cycle);
     }else{
      const cycle=cycles.get(cycleKey);
      if(!cycle)throw new Error("Sell has no known opening buy; position history is incomplete");
      const fee=event.feeQuoteAmount??0;
      cycle.netPnlQuote+=realizedPnlQuote??0;
      cycle.feesQuote+=fee;
      const current=afterSnapshot.positions.find(position=>position.tokenMint===event.tokenMint&&position.quoteMint===event.quoteMint);
      if(!current||current.quantity<=1e-12){
       const list=completedByQuote.get(event.quoteMint!)??[];
       list.push({tradeId:event.eventId,traderAddress:wallet,closedAt:event.blockTime*1000,
        netPnlQuote:cycle.netPnlQuote,grossPnlQuote:cycle.netPnlQuote+cycle.feesQuote,
        feesQuote:cycle.feesQuote,entryNotionalQuote:cycle.entryNotionalQuote,tokenMint:event.tokenMint!});
       completedByQuote.set(event.quoteMint!,list);
       cycles.delete(cycleKey);
      }
     }
    }catch(error){
     incomplete.set(event.tokenMint,error instanceof Error?error.message:"position_reconstruction_error");
    }
   }
   const snapshot=ledger.snapshot();
   const positions=snapshot.positions.filter(position=>position.quantity>0&&!incomplete.has("*")&&!incomplete.has(position.tokenMint));
   const cleanTrades=tradeRows.filter(row=>!incomplete.has("*")&&!incomplete.has(row.event.tokenMint!));

   await db.prepare("DELETE FROM positions WHERE trader_address=?").bind(wallet).run();
   for(const position of positions){
    await db.prepare(
     "INSERT INTO positions(position_id,trader_address,token_mint,quote_mint,quantity,average_cost_quote,cost_basis_quote,unrealized_pnl_quote,updated_at) VALUES(?,?,?,?,?,?,?,?,datetime('now'))"
    ).bind(
     [wallet,position.tokenMint,position.quoteMint].join(":"),
     wallet,position.tokenMint,position.quoteMint,position.quantity,
     position.averageCostQuote,position.costBasisQuote,null
    ).run();
   }

   await db.prepare("DELETE FROM trade_ledger WHERE trader_address=?").bind(wallet).run();
   for(const row of cleanTrades){
    const event=row.event;
    await db.prepare(
     "INSERT INTO trade_ledger(trade_id,trader_address,token_mint,quote_mint,side,quantity,quote_amount,fee_quote,realized_pnl_quote,signature,slot,event_index,block_time) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(
     event.eventId,wallet,event.tokenMint!,event.quoteMint!,event.side!,event.tokenAmount!,event.quoteAmount!,
     event.feeQuoteAmount??0,row.realizedPnlQuote,event.signature,event.slot,event.eventIndex,event.blockTime
    ).run();
   }

   await db.prepare("DELETE FROM position_integrity WHERE wallet_address=?").bind(wallet).run();
   for(const [mint,reason] of incomplete){
    await db.prepare("INSERT INTO position_integrity(wallet_address,token_mint,status,reason,updated_at) VALUES(?,?,'incomplete',?,datetime('now'))")
     .bind(wallet,mint,reason.slice(0,200)).run();
   }
   await db.prepare("DELETE FROM trader_quote_performance WHERE wallet_address=?").bind(wallet).run();
   const asOf=Date.now();
   for(const [quoteMint,allTrades] of completedByQuote){
    const trades=allTrades.filter(trade=>!incomplete.has("*")&&!incomplete.has(trade.tokenMint));
    if(trades.length===0)continue;
    const performance=analyzeRollingPerformance(trades,wallet,asOf);
    await db.prepare("INSERT INTO trader_quote_performance(wallet_address,quote_mint,window_start,window_end,completed_trades,wins,losses,win_rate,gross_pnl_quote,net_pnl_quote,fees_quote,profit_factor,max_drawdown_quote,max_drawdown_fraction,consecutive_losses,average_return_fraction,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))")
     .bind(wallet,quoteMint,Math.floor(performance.windowStart/1000),Math.floor(performance.windowEnd/1000),
      performance.completedTrades,performance.wins,performance.losses,performance.winRate,performance.grossPnlQuote,
      performance.netPnlQuote,performance.feesQuote,performance.profitFactor,performance.maxDrawdownQuote,
      performance.maxDrawdownFraction,performance.consecutiveLosses,performance.averageReturnFraction).run();
    result.performanceRowsWritten++;
   }
   const riskQuotes=new Set([...completedByQuote.keys(),...realizedByQuote.keys()]);
   for(const quoteMint of riskQuotes){
    const trusted=(tokenMint:string)=>!incomplete.has("*")&&!incomplete.has(tokenMint);
    const cycles=(completedByQuote.get(quoteMint)??[]).filter(trade=>trusted(trade.tokenMint));
    const realizedEvents=(realizedByQuote.get(quoteMint)??[]).filter(event=>trusted(event.tokenMint));
    const previous=await db.prepare("SELECT profit_high_water_mark_quote,disqualified,disqualification_reasons FROM trader_risk_state WHERE wallet_address=? AND quote_mint=?")
     .bind(wallet,quoteMint).first<RiskStateRow>();
    let previousReasons:string[]=[];
    try{const parsed=previous?JSON.parse(previous.disqualification_reasons):[];if(Array.isArray(parsed))previousReasons=parsed.filter((reason):reason is string=>typeof reason==="string");}catch{previousReasons=[];}
    const risk=analyzeCumulativeTraderRisk(realizedEvents,cycles,previous?.profit_high_water_mark_quote??0,previous?.disqualified===1,previousReasons);
    await db.prepare("INSERT INTO trader_risk_state(wallet_address,quote_mint,current_net_pnl_quote,profit_high_water_mark_quote,consecutive_losses,history_complete,disqualified,disqualification_reasons,updated_at) VALUES(?,?,?,?,?,?,?,?,datetime('now')) ON CONFLICT(wallet_address,quote_mint) DO UPDATE SET current_net_pnl_quote=excluded.current_net_pnl_quote,profit_high_water_mark_quote=MAX(trader_risk_state.profit_high_water_mark_quote,excluded.profit_high_water_mark_quote),consecutive_losses=excluded.consecutive_losses,history_complete=excluded.history_complete,disqualified=CASE WHEN trader_risk_state.disqualified=1 OR excluded.disqualified=1 THEN 1 ELSE 0 END,disqualification_reasons=excluded.disqualification_reasons,updated_at=datetime('now')")
     .bind(wallet,quoteMint,risk.currentNetPnlQuote,risk.profitHighWaterMarkQuote,risk.consecutiveLosses,incomplete.size===0?1:0,risk.disqualified?1:0,JSON.stringify(risk.reasons)).run();
   }
   if(configuredBaseQuote){
    const normalized=await normalizeQuoteHistory(completedByQuote,realizedByQuote,configuredBaseQuote,quoteConverter);
    const valuationComplete=normalized.valuationComplete&&incomplete.size===0;
    const normalizedPerformance=analyzeRollingPerformance(normalized.completedTrades,wallet,asOf);
    await db.prepare("INSERT INTO trader_base_quote_performance(wallet_address,base_quote_mint,window_start,window_end,completed_trades,wins,losses,win_rate,gross_pnl_quote,net_pnl_quote,fees_quote,profit_factor,max_drawdown_quote,max_drawdown_fraction,consecutive_losses,average_return_fraction,valuation_complete,unpriced_quote_mints_json,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now')) ON CONFLICT(wallet_address,base_quote_mint) DO UPDATE SET window_start=excluded.window_start,window_end=excluded.window_end,completed_trades=excluded.completed_trades,wins=excluded.wins,losses=excluded.losses,win_rate=excluded.win_rate,gross_pnl_quote=excluded.gross_pnl_quote,net_pnl_quote=excluded.net_pnl_quote,fees_quote=excluded.fees_quote,profit_factor=excluded.profit_factor,max_drawdown_quote=excluded.max_drawdown_quote,max_drawdown_fraction=excluded.max_drawdown_fraction,consecutive_losses=excluded.consecutive_losses,average_return_fraction=excluded.average_return_fraction,valuation_complete=excluded.valuation_complete,unpriced_quote_mints_json=excluded.unpriced_quote_mints_json,updated_at=datetime('now')")
     .bind(wallet,configuredBaseQuote,Math.floor(normalizedPerformance.windowStart/1000),Math.floor(normalizedPerformance.windowEnd/1000),
      normalizedPerformance.completedTrades,normalizedPerformance.wins,normalizedPerformance.losses,normalizedPerformance.winRate,
      normalizedPerformance.grossPnlQuote,normalizedPerformance.netPnlQuote,normalizedPerformance.feesQuote,
      normalizedPerformance.profitFactor,normalizedPerformance.maxDrawdownQuote,normalizedPerformance.maxDrawdownFraction,
      normalizedPerformance.consecutiveLosses,normalizedPerformance.averageReturnFraction,valuationComplete?1:0,
      JSON.stringify(normalized.unpricedQuoteMints)).run();
    result.performanceRowsWritten++;
    const previousBase=await db.prepare("SELECT current_net_pnl_quote,profit_high_water_mark_quote,consecutive_losses,disqualified,disqualification_reasons FROM trader_base_quote_risk_state WHERE wallet_address=? AND base_quote_mint=?")
     .bind(wallet,configuredBaseQuote).first<BaseQuoteRiskStateRow>();
    let baseReasons:string[]=[];
    try{const parsed=previousBase?JSON.parse(previousBase.disqualification_reasons):[];if(Array.isArray(parsed))baseReasons=parsed.filter((reason):reason is string=>typeof reason==="string");}catch{baseReasons=[];}
    const normalizedRisk=valuationComplete
      ?analyzeCumulativeTraderRisk(normalized.realizedEvents,normalized.completedTrades,previousBase?.profit_high_water_mark_quote??0,previousBase?.disqualified===1,baseReasons)
      :{currentNetPnlQuote:previousBase?.current_net_pnl_quote??0,profitHighWaterMarkQuote:previousBase?.profit_high_water_mark_quote??0,
        consecutiveLosses:previousBase?.consecutive_losses??0,disqualified:previousBase?.disqualified===1,
        reasons:baseReasons as Array<"three_consecutive_losses"|"profit_protection_giveback">};
    await db.prepare("INSERT INTO trader_base_quote_risk_state(wallet_address,base_quote_mint,current_net_pnl_quote,profit_high_water_mark_quote,consecutive_losses,history_complete,disqualified,disqualification_reasons,updated_at) VALUES(?,?,?,?,?,?,?,?,datetime('now')) ON CONFLICT(wallet_address,base_quote_mint) DO UPDATE SET current_net_pnl_quote=excluded.current_net_pnl_quote,profit_high_water_mark_quote=MAX(trader_base_quote_risk_state.profit_high_water_mark_quote,excluded.profit_high_water_mark_quote),consecutive_losses=excluded.consecutive_losses,history_complete=excluded.history_complete,disqualified=CASE WHEN trader_base_quote_risk_state.disqualified=1 OR excluded.disqualified=1 THEN 1 ELSE 0 END,disqualification_reasons=excluded.disqualification_reasons,updated_at=datetime('now')")
     .bind(wallet,configuredBaseQuote,normalizedRisk.currentNetPnlQuote,normalizedRisk.profitHighWaterMarkQuote,
      normalizedRisk.consecutiveLosses,valuationComplete?1:0,normalizedRisk.disqualified?1:0,JSON.stringify(normalizedRisk.reasons)).run();
    result.riskRowsWritten++;
   }
   result.walletsProcessed+=1;
   result.positionsWritten+=positions.length;
   result.tradeEventsWritten+=cleanTrades.length;
   result.incompleteTokens+=incomplete.size;
  }catch(error){
   result.errors.push({walletAddress:wallet,error:error instanceof Error?error.message:"Unknown rebuild error"});
  }
 }
 return result;
}
