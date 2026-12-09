import type {D1QueryBinding} from "../worker/helius-service.js";
import type {PaperRuntimeContext} from "./runtime-factory.js";
import {executePaperCopyPlan} from "./copy-execution-service.js";

interface DisqualifiedTraderRow {wallet_address:string}
interface ExitRow {trader_address:string;token_mint:string;quote_mint:string;attempts:number;status:"retry"|"completed"}
export interface DisqualificationExitResult {
 enabled:boolean;scanned:number;filled:number;alreadyClosed:number;retried:number;
 errors:Array<{traderAddress:string;tokenMint:string;error:string}>;
}
export interface DisqualificationExitOptions {
 db:D1QueryBinding;context:PaperRuntimeContext;nowMs?:number;maxPositions?:number;
}

/**
 * Closes paper positions belonging to disqualified traders. Every exit is quote-only,
 * durable and idempotent; failed/unquotable exits remain visible and retry with backoff.
 * This module has no signer or transaction-broadcast capability.
 */
export async function processDisqualificationExits(options:DisqualificationExitOptions):Promise<DisqualificationExitResult>{
 const {db,context}=options,nowMs=options.nowMs??Date.now(),nowSeconds=Math.floor(nowMs/1000),maxPositions=options.maxPositions??20;
 if(!Number.isSafeInteger(nowMs)||nowMs<=0)throw new RangeError("nowMs must be a positive safe integer");
 if(!Number.isInteger(maxPositions)||maxPositions<1||maxPositions>100)throw new RangeError("maxPositions must be between 1 and 100");
 const mode=await db.prepare("SELECT value,enabled FROM risk_configuration WHERE key='mode'").first<{value:string;enabled:number}>();
 if(!mode||mode.enabled!==1||mode.value!=="paper")return {enabled:false,scanned:0,filled:0,alreadyClosed:0,retried:0,errors:[]};
 if(context.runtime.poisoned)throw new Error("Paper runtime is halted; disqualification exits cannot be trusted");
 const quoteMint=context.configuration.quoteMint;
 const disqualified=(await db.prepare("SELECT wallet_address FROM trader_base_quote_risk_state WHERE base_quote_mint=? AND history_complete=1 AND disqualified=1 ORDER BY wallet_address").bind(quoteMint).all<DisqualifiedTraderRow>()).results??[];
 const addresses=new Set(disqualified.map(row=>row.wallet_address));
 const positions=context.runtime.executor.snapshot().traderPositions.filter(position=>addresses.has(position.traderAddress)&&position.quoteMint===quoteMint&&position.quantity>1e-12);
 for(const position of positions){
  await db.prepare("INSERT OR IGNORE INTO paper_disqualification_exits(trader_address,token_mint,quote_mint,status,attempts,next_attempt_at) VALUES(?,?,?,'retry',0,?)")
   .bind(position.traderAddress,position.tokenMint,quoteMint,nowSeconds).run();
 }
 const pending=(await db.prepare("SELECT trader_address,token_mint,quote_mint,attempts,status FROM paper_disqualification_exits WHERE status='retry' AND next_attempt_at<=? ORDER BY updated_at,trader_address,token_mint LIMIT ?")
  .bind(nowSeconds,maxPositions).all<ExitRow>()).results??[];
 const result:DisqualificationExitResult={enabled:true,scanned:pending.length,filled:0,alreadyClosed:0,retried:0,errors:[]};
 for(const row of pending){
  const position=context.runtime.executor.snapshot().traderPositions.find(item=>item.traderAddress===row.trader_address&&item.tokenMint===row.token_mint&&item.quoteMint===row.quote_mint&&item.quantity>1e-12);
  if(!position){
   await db.prepare("UPDATE paper_disqualification_exits SET status='completed',reason='position_already_closed',updated_at=datetime('now') WHERE trader_address=? AND token_mint=? AND quote_mint=?")
    .bind(row.trader_address,row.token_mint,row.quote_mint).run();
   result.alreadyClosed++;continue;
  }
  const attempt=row.attempts+1;
  try{
   const execution=await executePaperCopyPlan(context.runtime,context.quotes,context.tokenSafety,{
    traderAddress:row.trader_address,
    idempotencyKey:"paper:disqualification-exit:"+row.trader_address+":"+row.token_mint+":"+row.quote_mint+":attempt:"+attempt,
    tokenMint:row.token_mint,quoteMint:row.quote_mint,
    plan:{action:"sell",tokenQuantity:position.quantity,sourceExitFraction:1}
   },context.configuration.execution);
   if(execution.status!=="filled")throw new Error("disqualification_exit_skipped:"+execution.reason);
   await db.prepare("UPDATE paper_disqualification_exits SET status='completed',attempts=?,next_attempt_at=0,reason=NULL,updated_at=datetime('now') WHERE trader_address=? AND token_mint=? AND quote_mint=?")
    .bind(attempt,row.trader_address,row.token_mint,row.quote_mint).run();
   result.filled++;
  }catch(error){
   const message=error instanceof Error?error.message:"Unknown disqualification exit error";
   const delaySeconds=Math.min(3600,30*2**Math.min(attempt-1,7));
   await db.prepare("UPDATE paper_disqualification_exits SET attempts=?,next_attempt_at=?,reason=?,updated_at=datetime('now') WHERE trader_address=? AND token_mint=? AND quote_mint=?")
    .bind(attempt,nowSeconds+delaySeconds,message.slice(0,500),row.trader_address,row.token_mint,row.quote_mint).run();
   result.retried++;result.errors.push({traderAddress:row.trader_address,tokenMint:row.token_mint,error:message});
  }
 }
 return result;
}
