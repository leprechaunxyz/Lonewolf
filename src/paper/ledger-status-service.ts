import {PaperExecutor} from "./paper-executor.js";
import {D1PaperStore,type PaperD1Database,type PaperReplayRecord} from "../storage/d1-paper-store.js";
interface BaselineRow {quote_mint:string;initial_capital_quote:number}
interface CountRow {count:number}
export interface PaperLedgerStatus {
 configured:boolean;
 quoteMint:string|null;
 initialCapitalQuote:number|null;
 fillCount:number;
 realizedPnlQuote:number;
 feesQuote:number;
 cashQuote:number|null;
 openPositions:Array<{traderAddress:string;tokenMint:string;quantity:number;costBasisQuote:number;averageCostQuote:number}>;
 aggregatePositions:Array<{tokenMint:string;quoteMint:string;quantity:number;costBasisQuote:number;averageCostQuote:number}>;
 lastFillAt:number|null;
 plannedOrders:number;
 integrity:"ok";
}
/** Read-only reconstruction of the paper ledger for the operator dashboard. */
export async function getPaperLedgerStatus(db:PaperD1Database):Promise<PaperLedgerStatus>{
 const [baseline,fillsCount,planned]=await Promise.all([
  db.prepare("SELECT quote_mint,initial_capital_quote FROM paper_runtime_baseline WHERE singleton_id=1").first<BaselineRow>(),
  db.prepare("SELECT COUNT(*) AS count FROM paper_fills").first<CountRow>(),
  db.prepare("SELECT COUNT(*) AS count FROM paper_orders WHERE status='planned'").first<CountRow>()
 ]);
 const fillCount=fillsCount?.count??0;
 if(!baseline){
  if(fillCount>0)throw new Error("Paper fills exist but the frozen runtime baseline is missing");
  return {configured:false,quoteMint:null,initialCapitalQuote:null,fillCount:0,realizedPnlQuote:0,feesQuote:0,cashQuote:null,openPositions:[],aggregatePositions:[],lastFillAt:null,plannedOrders:planned?.count??0,integrity:"ok"};
 }
 if(!baseline.quote_mint||!Number.isFinite(baseline.initial_capital_quote)||baseline.initial_capital_quote<=0)throw new Error("Paper runtime baseline is corrupt");
 const records=await new D1PaperStore(db).listFilledOrderRequests();
 if(records.length!==fillCount)throw new Error("Paper fill count does not reconcile with the durable order ledger");
 const executor=new PaperExecutor({[baseline.quote_mint]:baseline.initial_capital_quote});
 replayAndVerify(executor,records);
 const snapshot=executor.snapshot();
 const feesQuote=snapshot.fills.reduce((sum,fill)=>sum+fill.feeQuote,0);
 const lastFillAt=snapshot.fills.reduce<number|null>((latest,fill)=>latest===null?fill.filledAt:Math.max(latest,fill.filledAt),null);
 return {
  configured:true,quoteMint:baseline.quote_mint,initialCapitalQuote:baseline.initial_capital_quote,
  fillCount,realizedPnlQuote:snapshot.realizedPnlByQuoteMint[baseline.quote_mint]??0,feesQuote,
  cashQuote:snapshot.cashByMint[baseline.quote_mint]??0,
  openPositions:snapshot.traderPositions.filter(position=>position.quantity>1e-12).map(position=>({
   traderAddress:position.traderAddress,tokenMint:position.tokenMint,quantity:position.quantity,
   costBasisQuote:position.costBasisQuote,averageCostQuote:position.averageCostQuote
  })),
  aggregatePositions:snapshot.positions.filter(position=>position.quantity>1e-12),
  lastFillAt,plannedOrders:planned?.count??0,integrity:"ok"
 };
}
function replayAndVerify(executor:PaperExecutor,records:PaperReplayRecord[]):void{
 for(const record of records){
  const fill=executor.execute(record.request,record.traderAddress),saved=record.fill;
  if(fill.idempotencyKey!==saved.idempotency_key||fill.tokenQuantity!==saved.token_quantity||
   fill.executionPriceQuote!==saved.execution_price_quote||fill.notionalQuote!==saved.notional_quote||
   fill.feeQuote!==saved.fee_quote||fill.realizedPnlQuote!==saved.realized_pnl_quote||fill.filledAt!==saved.filled_at){
   throw new Error("Paper fill ledger failed deterministic replay verification");
  }
 }
}
