import {planCopyBuy,planCopySell,type CopyPlan} from "../copy-trading/copy-planner.js";
import {evaluatePaperBuyRisk} from "../risk/paper-risk-gate.js";
import {buildPaperRiskSnapshot} from "./risk-snapshot-service.js";
import {executePaperCopyPlan} from "./copy-execution-service.js";
import {getPaperTraderPosition,getSourcePositionBeforeEvent} from "./position-mirror-service.js";
import type {PaperRuntimeContext} from "./runtime-factory.js";
import type {D1QueryBinding} from "../worker/helius-service.js";
import type {WalletActivityEvent} from "../ingestion/events.js";
import type {BirdeyeEventTimeSourceEquityService} from "./event-time-source-equity-service.js";
interface PendingEventRow {event_id:string;wallet_address:string;slot:number;event_index:number;payload_json:string;trader_status:string;qualification_status:string|null;watchlist_status:string|null}
interface AttemptRow {attempts:number;status:"retry"|"filled"|"skipped";reason:string|null}
interface RiskStateRow {history_complete:number;disqualified:number}
interface GlobalStopRow {value:string}
export interface PaperSignalProcessorResult {
 enabled:boolean;scanned:number;filled:number;skipped:number;retried:number;errors:Array<{eventId:string;error:string}>;
}
export interface PaperSignalProcessorOptions {
 db:D1QueryBinding;context:PaperRuntimeContext;sourceEquity:BirdeyeEventTimeSourceEquityService;
 nowMs?:number;maxEvents?:number;
}
/** Consumes normalized source swaps in event order. Only explicit paper mode can reach this path. */
export async function processPaperCopySignals(options:PaperSignalProcessorOptions):Promise<PaperSignalProcessorResult>{
 const {db,context,sourceEquity}=options,nowMs=options.nowMs??Date.now(),nowSeconds=Math.floor(nowMs/1000),maxEvents=options.maxEvents??20;
 if(!Number.isSafeInteger(nowMs)||nowMs<=0)throw new RangeError("nowMs must be a positive safe integer");
 if(!Number.isInteger(maxEvents)||maxEvents<1||maxEvents>100)throw new RangeError("maxEvents must be between 1 and 100");
 const mode=await db.prepare("SELECT value,enabled FROM risk_configuration WHERE key='mode'").first<{value:string;enabled:number}>();
 if(!mode||mode.enabled!==1||mode.value!=="paper")return {enabled:false,scanned:0,filled:0,skipped:0,retried:0,errors:[]};
 const baseline=await db.prepare("SELECT CAST(strftime('%s',created_at) AS INTEGER) AS started_at FROM paper_runtime_baseline WHERE singleton_id=1").first<{started_at:number}>();
 if(!baseline||!Number.isSafeInteger(baseline.started_at)||baseline.started_at<=0)throw new Error("Paper runtime baseline is missing; paper signal processing is blocked");
 const stop=await db.prepare("SELECT value FROM app_settings WHERE key='trading_paused'").first<GlobalStopRow>();
 const globalStopEngaged=stop?.value!=="0";
 const pending=(await db.prepare(
  "SELECT e.event_id,e.wallet_address,e.slot,e.event_index,e.payload_json,p.status AS trader_status,p.qualification_status,w.status AS watchlist_status FROM ingestion_events e JOIN trader_profiles p ON p.address=e.wallet_address LEFT JOIN wallet_watchlist w ON w.wallet_address=p.address LEFT JOIN paper_signal_attempts a ON a.event_id=e.event_id WHERE e.provider='helius' AND e.classification='swap_trade' AND e.processed=0 AND p.status IN ('following','candidate','disqualified','rejected') AND (a.event_id IS NULL OR (a.status='retry' AND a.next_attempt_at<=?) OR a.status IN ('filled','skipped')) AND NOT EXISTS (SELECT 1 FROM ingestion_events earlier WHERE earlier.wallet_address=e.wallet_address AND earlier.provider='helius' AND earlier.classification='swap_trade' AND earlier.processed=0 AND (earlier.slot<e.slot OR (earlier.slot=e.slot AND earlier.event_index<e.event_index))) ORDER BY e.slot,e.event_index LIMIT ?"
 ).bind(nowSeconds,maxEvents).all<PendingEventRow>()).results??[];
 const result:PaperSignalProcessorResult={enabled:true,scanned:pending.length,filled:0,skipped:0,retried:0,errors:[]};
 for(const row of pending){
  let attempts=0;
  try{
   const earlierUnprocessed=await db.prepare("SELECT event_id FROM ingestion_events WHERE wallet_address=? AND provider='helius' AND classification='swap_trade' AND processed=0 AND (slot<? OR (slot=? AND event_index<?)) LIMIT 1")
   .bind(row.wallet_address,row.slot,row.slot,row.event_index).first<{event_id:string}>();
  if(earlierUnprocessed)continue;
  const priorAttempt=await db.prepare("SELECT attempts,status,reason FROM paper_signal_attempts WHERE event_id=?").bind(row.event_id).first<AttemptRow>();
   attempts=priorAttempt?.attempts??0;
   if(priorAttempt?.status==="filled"||priorAttempt?.status==="skipped"){
    await markProcessed(db,row.event_id);continue;
   }
   const fillExists=await db.prepare("SELECT idempotency_key FROM paper_fills WHERE idempotency_key LIKE ? LIMIT 1")
    .bind("paper:"+row.event_id+":attempt:%").first<{idempotency_key:string}>();
   if(fillExists){await saveStatus(db,row.event_id,priorAttempt?.attempts??1,"filled","durable_fill_recovered");await markProcessed(db,row.event_id);result.filled++;continue;}
   const terminalOrder=await db.prepare("SELECT status,rejection_reason FROM paper_orders WHERE idempotency_key LIKE ? AND status IN ('rejected','cancelled') ORDER BY created_at DESC LIMIT 1")
    .bind("paper:"+row.event_id+":attempt:%").first<{status:string;rejection_reason:string|null}>();
   if(terminalOrder){await skip(db,row.event_id,attempts+1,"prior_paper_order_"+terminalOrder.status+":"+(terminalOrder.rejection_reason??"unfilled_order_reconciled"));result.skipped++;continue;}
   const attempt=attempts+1;
   const event=decodeEvent(row);
   if(event.blockTime<baseline.started_at){await skip(db,row.event_id,attempt,"source_event_predates_paper_runtime_baseline");result.skipped++;continue;}
   if(event.blockTime<nowSeconds-context.configuration.maxSignalAgeSeconds){await skip(db,row.event_id,attempt,"source_signal_expired");result.skipped++;continue;}
   if(event.blockTime>nowSeconds+30){await skip(db,row.event_id,attempt,"source_event_timestamp_in_future");result.skipped++;continue;}
   const baseQuoteMint=context.configuration.quoteMint;
   const riskState=await db.prepare("SELECT history_complete,disqualified FROM trader_base_quote_risk_state WHERE wallet_address=? AND base_quote_mint=?")
    .bind(row.wallet_address,context.configuration.quoteMint).first<RiskStateRow>();
   if(event.side==="buy"&&(!riskState||riskState.history_complete!==1)){await retry(db,row.event_id,attempt,"source_trader_cross_quote_risk_history_incomplete",nowSeconds);result.retried++;continue;}
   if(event.side==="buy"&&globalStopEngaged){await skip(db,row.event_id,attempt,"global_stop_engaged");result.skipped++;continue;}
   const walletIntegrity=await db.prepare("SELECT reason FROM wallet_history_integrity WHERE wallet_address=? AND status='incomplete'")
    .bind(row.wallet_address).first<{reason:string}>();
   if(walletIntegrity){await skip(db,row.event_id,attempt,"source_wallet_history_incomplete:"+walletIntegrity.reason);result.skipped++;continue;}
   const tokenIntegrity=await db.prepare("SELECT reason FROM position_integrity WHERE wallet_address=? AND token_mint=? AND status='incomplete'")
    .bind(row.wallet_address,event.tokenMint).first<{reason:string}>();
   if(tokenIntegrity){await skip(db,row.event_id,attempt,"source_token_history_incomplete:"+tokenIntegrity.reason);result.skipped++;continue;}
   const normalized=await db.prepare("SELECT trade_id FROM trade_ledger WHERE trade_id=?").bind(event.eventId).first<{trade_id:string}>();
   if(!normalized){await retry(db,row.event_id,attempt,"source_trade_ledger_not_rebuilt_yet",nowSeconds);result.retried++;continue;}
   let plan:CopyPlan;
   let riskSnapshot:Awaited<ReturnType<typeof buildPaperRiskSnapshot>>["snapshot"]|undefined;
   if(event.side==="buy"){
    if(row.watchlist_status!=="active"||row.trader_status!=="following"||row.qualification_status!=="qualified"||!riskState||riskState.history_complete!==1||riskState.disqualified===1){
     await skip(db,row.event_id,attempt,"source_trader_not_eligible_for_new_buys");result.skipped++;continue;
    }
    const snapshot=await buildPaperRiskSnapshot(context.runtime,db,context.quotes,{
     traderAddress:row.wallet_address,tokenMint:event.tokenMint,quoteMint:baseQuoteMint,
     maxQuoteAgeMs:context.configuration.execution.maxQuoteAgeMs,
     simulatedSlippageBps:context.configuration.execution.simulatedSlippageBps,
     feeBps:context.configuration.execution.feeBps,
     fixedFeeQuote:context.configuration.execution.fixedFeeQuote,
     maxPriceImpactFraction:context.configuration.execution.maxPriceImpactFraction
    },nowMs);
    riskSnapshot=snapshot.snapshot;
    const risk=evaluatePaperBuyRisk(riskSnapshot,context.configuration.riskLimits,globalStopEngaged);
    if(!risk.allowed){
     plan={action:"skip",reason:risk.reasons.join(",")};
    }else{
     const equity=await sourceEquity.resolve({
      walletAddress:row.wallet_address,quoteMint:baseQuoteMint,signature:event.signature,eventTime:event.blockTime,
      maxCheckpointAgeSeconds:context.configuration.sourceEquityMaxCheckpointAgeSeconds
     },nowSeconds);
     const sourceTradeNotionalBase=await context.quoteConverter.convert(event.quoteAmount!,event.quoteMint,baseQuoteMint,event.blockTime);
     const requestedNotional=(sourceTradeNotionalBase/equity.equityQuote)*riskSnapshot.equityQuote;
     if(!Number.isFinite(requestedNotional)||requestedNotional<=0)throw new Error("Source proportional allocation is invalid");
     const sizingQuote=await context.quotes.getReferencePrice({side:"buy",tokenMint:event.tokenMint,quoteMint:baseQuoteMint,amount:requestedNotional});
     plan=planCopyBuy({
      sourceTradeNotionalQuote:sourceTradeNotionalBase,sourcePortfolioEquityQuote:equity.equityQuote,
      ourPortfolioEquityQuote:riskSnapshot.equityQuote,executionPriceQuotePerToken:sizingQuote.referencePriceQuotePerToken,
      maxAllowedNotionalQuote:risk.maximumAdditionalNotionalQuote,traderDisqualified:false,
      portfolioAllowsNewExposure:true,tokenSafetyApproved:true
     });
    }
   }else{
    const sourceBefore=await getSourcePositionBeforeEvent(db,row.wallet_address,event.tokenMint,event.quoteMint,event.slot,event.eventIndex);
    if(event.tokenAmount!>sourceBefore+1e-9){await skip(db,row.event_id,attempt,"source_sell_exceeds_reconstructed_position");result.skipped++;continue;}
    const ourPosition=await getPaperTraderPosition(context.runtime,row.wallet_address,event.tokenMint,baseQuoteMint);
    plan=planCopySell({sourcePositionBefore:sourceBefore,sourceQuantitySold:event.tokenAmount!,ourCurrentPosition:ourPosition});
   }
   if(plan.action==="skip"){await skip(db,row.event_id,attempt,plan.reason);result.skipped++;continue;}
   let executionStopEngaged=globalStopEngaged;
   if(plan.action==="buy"){
    const latestStop=await db.prepare("SELECT value FROM app_settings WHERE key='trading_paused'").first<GlobalStopRow>();
    executionStopEngaged=latestStop?.value!=="0";
    if(executionStopEngaged){await skip(db,row.event_id,attempt,"global_stop_engaged");result.skipped++;continue;}
   }
   const idempotencyKey="paper:"+row.event_id+":attempt:"+attempt;
   const executed=await executePaperCopyPlan(context.runtime,context.quotes,context.tokenSafety,{
    traderAddress:row.wallet_address,idempotencyKey,tokenMint:event.tokenMint,quoteMint:baseQuoteMint,plan,
    ...(riskSnapshot?{riskSnapshot,riskLimits:context.configuration.riskLimits,globalStopEngaged:executionStopEngaged,readGlobalStop:async()=>{
     const latest=await db.prepare("SELECT value FROM app_settings WHERE key='trading_paused'").first<GlobalStopRow>();
     return latest?.value!=="0";
    }}:{})
   },context.configuration.execution);
   if(executed.status==="skipped"){await skip(db,row.event_id,attempt,executed.reason);result.skipped++;continue;}
   await saveStatus(db,row.event_id,attempt,"filled",null);await markProcessed(db,row.event_id);result.filled++;
  }catch(error){
   const message=error instanceof Error?error.message:"Unknown paper signal error";
   if(error instanceof NonRetryablePaperSignalError){
    try{
     await skip(db,row.event_id,attempts+1,message);result.skipped++;
    }catch(persistError){
     const persistMessage=persistError instanceof Error?persistError.message:"Could not persist invalid-event quarantine";
     await retry(db,row.event_id,attempts+1,persistMessage,nowSeconds);result.retried++;
     result.errors.push({eventId:row.event_id,error:persistMessage});continue;
    }
    result.errors.push({eventId:row.event_id,error:message});continue;
   }
   const storedAttempts=(await db.prepare("SELECT attempts FROM paper_signal_attempts WHERE event_id=?").bind(row.event_id).first<{attempts:number}>())?.attempts??attempts;
   const nextAttempt=storedAttempts+1;
   await retry(db,row.event_id,nextAttempt,message,nowSeconds);
   result.retried++;result.errors.push({eventId:row.event_id,error:message});
  }
 }
 return result;
}
type SwapEvent=WalletActivityEvent&{classification:"swap_trade";tokenMint:string;quoteMint:string;side:"buy"|"sell";tokenAmount:number;quoteAmount:number};
class NonRetryablePaperSignalError extends Error{}
function decodeEvent(row:PendingEventRow):SwapEvent{
 let event:WalletActivityEvent;
 try{event=JSON.parse(row.payload_json) as WalletActivityEvent;}
 catch{throw new NonRetryablePaperSignalError("Normalized source swap payload is not valid JSON");}
 if(!event||event.eventId!==row.event_id||event.walletAddress!==row.wallet_address||
  event.slot!==row.slot||event.eventIndex!==row.event_index||event.classification!=="swap_trade"||
  typeof event.signature!=="string"||!event.signature||typeof event.tokenMint!=="string"||!event.tokenMint||
  typeof event.quoteMint!=="string"||!event.quoteMint||event.tokenMint===event.quoteMint||
  (event.side!=="buy"&&event.side!=="sell")||!Number.isFinite(event.tokenAmount)||event.tokenAmount!<=0||
  !Number.isFinite(event.quoteAmount)||event.quoteAmount!<=0||
  !Number.isSafeInteger(event.slot)||event.slot<=0||!Number.isSafeInteger(event.eventIndex)||event.eventIndex<0||
  !Number.isSafeInteger(event.blockTime)||event.blockTime<=0){
  throw new NonRetryablePaperSignalError("Normalized source swap event is invalid or inconsistent with its ingestion row");
 }
 return event as SwapEvent;
}
async function skip(db:D1QueryBinding,eventId:string,attempt:number,reason:string):Promise<void>{await saveStatus(db,eventId,attempt,"skipped",reason);await markProcessed(db,eventId);}
async function saveStatus(db:D1QueryBinding,eventId:string,attempts:number,status:"filled"|"skipped"|"retry",reason:string|null):Promise<void>{
 await db.prepare("INSERT INTO paper_signal_attempts(event_id,attempts,next_attempt_at,status,reason,updated_at) VALUES(?,?,0,?,?,datetime('now')) ON CONFLICT(event_id) DO UPDATE SET attempts=excluded.attempts,next_attempt_at=0,status=excluded.status,reason=excluded.reason,updated_at=datetime('now')")
  .bind(eventId,attempts,status,reason).run();
}
async function retry(db:D1QueryBinding,eventId:string,attempts:number,reason:string,nowSeconds:number):Promise<void>{
 const delay=Math.min(3600,60*2**Math.min(6,Math.max(0,attempts-1)));
 await db.prepare("INSERT INTO paper_signal_attempts(event_id,attempts,next_attempt_at,status,reason,updated_at) VALUES(?,?,?,'retry',?,datetime('now')) ON CONFLICT(event_id) DO UPDATE SET attempts=excluded.attempts,next_attempt_at=excluded.next_attempt_at,status='retry',reason=excluded.reason,updated_at=datetime('now')")
  .bind(eventId,attempts,nowSeconds+delay,reason.slice(0,240)).run();
}
async function markProcessed(db:D1QueryBinding,eventId:string):Promise<void>{
 await db.prepare("UPDATE ingestion_events SET processed=1,processed_at=datetime('now') WHERE event_id=? AND processed=0").bind(eventId).run();
}
