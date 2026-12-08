import { PositionLedger } from "../portfolio/position-ledger.js";
import type { WalletActivityEvent } from "../ingestion/events.js";
import type { D1QueryBinding } from "./helius-service.js";

interface EventRow { payload_json: string }
interface RebuildPositionResult {
  walletsProcessed: number;
  eventsRead: number;
  positionsWritten: number;
  tradeEventsWritten: number;
  incompleteTokens: number;
  errors: Array<{walletAddress:string;error:string}>;
}

/**
 * Rebuilds source-wallet positions from the full normalized event history.
 * Tokens touched by transfers, liquidity, airdrops, ambiguous events, or
 * oversells are marked incomplete and excluded from trusted positions/PnL.
 */
export async function rebuildWalletPositions(db:D1QueryBinding):Promise<RebuildPositionResult>{
 const rows=(await db.prepare("SELECT payload_json FROM ingestion_events WHERE provider='helius' ORDER BY slot,event_index").all<EventRow>()).results??[];
 const byWallet=new Map<string,WalletActivityEvent[]>();
 for(const row of rows){
  try{
   const event=JSON.parse(row.payload_json) as WalletActivityEvent;
   if(!event.walletAddress)continue;
   const list=byWallet.get(event.walletAddress)??[];
   list.push(event);byWallet.set(event.walletAddress,list);
  }catch{}
 }
 const result:RebuildPositionResult={walletsProcessed:0,eventsRead:rows.length,positionsWritten:0,tradeEventsWritten:0,incompleteTokens:0,errors:[]};
 for(const [wallet,events] of byWallet){
  try{
   const incomplete=new Map<string,string>();
   for(const event of events){
    if(event.classification!=="swap_trade"){
     for(const mint of event.affectedMints??[]) incomplete.set(mint,"non_swap_activity:"+event.classification);
    }
   }
   const ledger=new PositionLedger();
   const tradeRows:Array<{event:WalletActivityEvent;realizedPnlQuote:number|null}>=[];
   for(const event of events){
    if(event.classification!=="swap_trade"||!event.tokenMint)continue;
    if(incomplete.has(event.tokenMint))continue;
    const before=ledger.snapshot().realizedPnlQuote;
    try{
     const status=ledger.apply(event);
     if(status!=="applied")continue;
     const after=ledger.snapshot().realizedPnlQuote;
     tradeRows.push({event,realizedPnlQuote:event.side==="sell"?after-before:null});
    }catch(error){
     incomplete.set(event.tokenMint,error instanceof Error?error.message:"position_reconstruction_error");
    }
   }
   const snapshot=ledger.snapshot();
   const positions=snapshot.positions.filter(position=>position.quantity>0&&!incomplete.has(position.tokenMint));
   const cleanTrades=tradeRows.filter(row=>!incomplete.has(row.event.tokenMint!));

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
