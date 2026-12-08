import { PaperExecutor, type PaperFill, type PaperOrderRequest } from "../paper/paper-executor.js";
import { D1PaperStore, type PaperD1Database, type PaperReplayRecord } from "../storage/d1-paper-store.js";

export interface PaperRuntime {
 executor:PaperExecutor;
 store:D1PaperStore;
 initialCash:Record<string,number>;
 restoredFills:number;
 cancelledOrphanedOrders:number;
 poisoned:boolean;
 poisonReason?:string;
}

/** Rebuilds the deterministic in-memory simulator from its immutable D1 fill ledger. */
export async function restorePaperRuntime(db:PaperD1Database,initialCash:Record<string,number>):Promise<PaperRuntime>{
 const store=new D1PaperStore(db),cash={...initialCash},executor=new PaperExecutor(cash);
 const records=await store.listFilledOrderRequests();
 replayRecords(executor,records);
 const cancelledOrphanedOrders=await store.rejectOrphanedPlannedOrders();
 return {executor,store,initialCash:cash,restoredFills:records.length,cancelledOrphanedOrders,poisoned:false};
}

export class PaperExecutionBlockedError extends Error { constructor(reason:string){super(reason);this.name="PaperExecutionBlockedError";} }

export async function executePersistentPaperOrder(
 runtime:PaperRuntime,traderAddress:string,request:PaperOrderRequest,beforeFill?:()=>Promise<boolean>
):Promise<PaperFill>{
 if(runtime.poisoned)throw new Error("Paper runtime is halted after a persistence/replay failure: "+(runtime.poisonReason??"restart required"));
 const order=await runtime.store.createOrder(request.idempotencyKey,traderAddress,request);
 if(order.status==="filled"){
  if(!runtime.executor.snapshot().fills.some(fill=>fill.idempotencyKey===request.idempotencyKey)){
   try{await restoreExecutorFromDurableLedger(runtime);}
   catch(error){runtime.poisoned=true;runtime.poisonReason=error instanceof Error?error.message:"filled order recovery failed";throw new Error("Paper runtime halted: filled order is missing from the in-memory ledger and durable replay failed");}
  }
  try{return runtime.executor.execute(request,traderAddress);}
  catch(error){runtime.poisoned=true;runtime.poisonReason=error instanceof Error?error.message:"filled order replay failed";throw new Error("Paper runtime halted: persisted fill does not match the in-memory ledger");}
 }
 if(order.status!=="planned")throw new Error("Paper order is not in a fillable state: "+order.status);
 if(beforeFill&&await beforeFill()){
  try{await runtime.store.rejectOrder(request.idempotencyKey,"global_stop_engaged_before_paper_fill");}
  catch(error){
   runtime.poisoned=true;
   runtime.poisonReason=error instanceof Error?error.message:"Could not persist stop-blocked order rejection";
   throw new PaperExecutionBlockedError("stop-blocked planned order could not be rejected: global_stop_engaged_order_rejection_persistence_failed: "+(error instanceof Error?error.message:"unknown rejection persistence failure"));
  }
  throw new PaperExecutionBlockedError("global_stop_engaged");
 }
 let fill:PaperFill;
 try{fill=runtime.executor.execute(request,traderAddress);}
 catch(error){
  await runtime.store.rejectOrder(request.idempotencyKey,error instanceof Error?error.message:"Paper execution failed");
  throw error;
 }
 try{
  await runtime.store.recordFill(fill);
  return fill;
 }catch(error){
  try{
   await restoreExecutorFromDurableLedger(runtime);
  }catch(replayError){
   runtime.poisoned=true;
   runtime.poisonReason=replayError instanceof Error?replayError.message:"durable ledger recovery failed";
   throw new Error("Paper runtime halted because fill persistence failed and the durable ledger could not be replayed");
  }
  throw error;
 }
}

async function restoreExecutorFromDurableLedger(runtime:PaperRuntime):Promise<void>{
 const records=await runtime.store.listFilledOrderRequests();
 const executor=new PaperExecutor(runtime.initialCash);
 replayRecords(executor,records);
 await runtime.store.rejectOrphanedPlannedOrders();
 runtime.executor=executor;
}
function replayRecords(executor:PaperExecutor,records:PaperReplayRecord[]):void{
 for(const record of records){
  const replayed=executor.execute(record.request,record.traderAddress),persisted=record.fill;
  if(replayed.idempotencyKey!==persisted.idempotency_key||
   replayed.tokenQuantity!==persisted.token_quantity||
   replayed.executionPriceQuote!==persisted.execution_price_quote||
   replayed.notionalQuote!==persisted.notional_quote||
   replayed.feeQuote!==persisted.fee_quote||
   replayed.realizedPnlQuote!==persisted.realized_pnl_quote||
   replayed.filledAt!==persisted.filled_at){
   throw new Error("Paper ledger replay mismatch; new paper orders are blocked");
  }
 }
}
