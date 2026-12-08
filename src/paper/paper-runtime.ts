import { PaperExecutor, type PaperFill, type PaperOrderRequest } from "../paper/paper-executor.js";
import { D1PaperStore, type PaperD1Database } from "../storage/d1-paper-store.js";

export interface PaperRuntime {
  executor:PaperExecutor;
  store:D1PaperStore;
  restoredFills:number;
  cancelledOrphanedOrders:number;
}

/** Rebuilds the deterministic in-memory simulator from its immutable D1 fill ledger. */
export async function restorePaperRuntime(db:PaperD1Database,initialCash:Record<string,number>):Promise<PaperRuntime>{
 const store=new D1PaperStore(db);
 const executor=new PaperExecutor(initialCash);
 const records=await store.listFilledOrderRequests();
 for(const record of records){
  const replayed=executor.execute(record.request);
  const persisted=record.fill;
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
 const cancelledOrphanedOrders=await store.rejectOrphanedPlannedOrders();
 return {executor,store,restoredFills:records.length,cancelledOrphanedOrders};
}

export async function executePersistentPaperOrder(
 runtime:PaperRuntime,traderAddress:string,request:PaperOrderRequest
):Promise<PaperFill>{
 const order=await runtime.store.createOrder(request.idempotencyKey,traderAddress,request);
 if(order.status==="filled"){
  const fill=runtime.executor.execute(request);
  return fill;
 }
 if(order.status!=="planned")throw new Error("Paper order is not in a fillable state: "+order.status);
 try{
  const fill=runtime.executor.execute(request);
  await runtime.store.recordFill(fill);
  return fill;
 }catch(error){
  await runtime.store.rejectOrder(request.idempotencyKey,error instanceof Error?error.message:"Paper execution failed");
  throw error;
 }
}
