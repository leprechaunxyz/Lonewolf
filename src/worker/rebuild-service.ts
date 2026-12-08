import { PositionLedger } from "../portfolio/position-ledger.js";
import { analyzeRollingPerformance, type CompletedTrade } from "../analytics/rolling-performance.js";
import type { WalletActivityEvent } from "../ingestion/events.js";
import type { D1QueryBinding } from "./helius-service.js";

interface EventRow { payload_json: string }
interface RebuildPositionResult {
  walletsProcessed: number;
  eventsRead: number;
  positionsWritten: number;
  tradeEventsWritten: number;
  incompleteTokens: number;
  performanceRowsWritten: number;
  errors: Array<{walletAddress:string;error:string}>;
}

/**
 * Rebuilds source-wallet positions from the full normalized event history.
 * Tokens touched by transfers, liquidity, airdrops, ambiguous events, or
 * oversells are marked incomplete and excluded from trusted positions/PnL.
 */
export async function rebuildWalletPositions(db:D1QueryBinding,walletAddresses?:string[]):Promise<RebuildPositionResult>{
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
 const result:RebuildPositionResult={walletsProcessed:0,eventsRead:rows.length,positionsWritten:0,tradeEventsWritten:0,incompleteTokens:0,performanceRowsWritten:0,errors:[]};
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
     "INSERT INTO trade_ledger(trade_id,trader_address,token_mint,side,quantity,quote_amount,fee_quote,realized_pnl_quote,signature,slot,event_index,block_time) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)"
    ).bind(
     event.eventId,wallet,event.tokenMint!,event.side!,event.tokenAmount!,event.quoteAmount!,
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
