import type {PaperRuntime} from "./paper-runtime.js";
import type {PaperD1Database,PaperReplayRecord} from "../storage/d1-paper-store.js";
interface SourceTradeRow {side:"buy"|"sell";quantity:number}
export async function getSourcePositionBeforeEvent(
 db:PaperD1Database,traderAddress:string,tokenMint:string,quoteMint:string,slot:number,eventIndex:number
):Promise<number>{
 if(!traderAddress.trim()||!tokenMint.trim()||!quoteMint.trim())throw new Error("Source position identity is required");
 if(!Number.isSafeInteger(slot)||slot<0||!Number.isSafeInteger(eventIndex)||eventIndex<0)throw new RangeError("Source event ordering fields are invalid");
 const rows=(await db.prepare("SELECT side,quantity FROM trade_ledger WHERE trader_address=? AND token_mint=? AND quote_mint=? AND (slot<? OR (slot=? AND event_index<?)) ORDER BY slot,event_index")
  .bind(traderAddress,tokenMint,quoteMint,slot,slot,eventIndex).all<SourceTradeRow>()).results??[];
 let quantity=0;
 for(const row of rows){
  if(!Number.isFinite(row.quantity)||row.quantity<=0)throw new Error("Source trade ledger contains an invalid quantity");
  quantity+=row.side==="buy"?row.quantity:-row.quantity;
  if(quantity< -1e-9)throw new Error("Source trade ledger contains an oversell before the event");
 }
 return Math.max(0,quantity);
}
export async function getPaperTraderPosition(
 runtime:PaperRuntime,traderAddress:string,tokenMint:string,quoteMint:string
):Promise<number>{
 if(runtime.poisoned)throw new Error("Paper runtime is halted; source position mirroring is unavailable");
 const records:PaperReplayRecord[]=await runtime.store.listFilledOrderRequests();
 let quantity=0;
 for(const record of records){
  if(record.traderAddress!==traderAddress||record.request.tokenMint!==tokenMint||record.request.quoteMint!==quoteMint)continue;
  quantity+=record.request.side==="buy"?record.fill.token_quantity:-record.fill.token_quantity;
  if(quantity< -1e-9)throw new Error("Paper trader fill ledger contains an oversell");
 }
 return Math.max(0,quantity);
}
