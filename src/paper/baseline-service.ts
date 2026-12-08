import type {PaperD1Database} from "../storage/d1-paper-store.js";
export interface PaperRuntimeBaseline {quoteMint:string;initialCapitalQuote:number}
interface BaselineRow {quote_mint:string;initial_capital_quote:number}
interface FillCountRow {count:number}
/** Locks the replay seed capital and quote mint once the paper ledger begins. */
export async function ensurePaperRuntimeBaseline(db:PaperD1Database,requested:PaperRuntimeBaseline):Promise<void>{
 if(!requested.quoteMint.trim()||!Number.isFinite(requested.initialCapitalQuote)||requested.initialCapitalQuote<=0)throw new Error("Paper runtime baseline must contain a valid quote mint and positive initial capital");
 const existing=await db.prepare("SELECT quote_mint,initial_capital_quote FROM paper_runtime_baseline WHERE singleton_id=1").first<BaselineRow>();
 if(existing){
  if(existing.quote_mint!==requested.quoteMint||existing.initial_capital_quote!==requested.initialCapitalQuote)throw new Error("Paper base quote and initial capital are frozen after the first paper runtime baseline");
  return;
 }
 const fills=await db.prepare("SELECT COUNT(*) AS count FROM paper_fills").first<FillCountRow>();
 if((fills?.count??0)>0)throw new Error("Paper fills exist but the original runtime baseline is missing; refusing unsafe ledger replay");
 await db.prepare("INSERT OR IGNORE INTO paper_runtime_baseline(singleton_id,quote_mint,initial_capital_quote) VALUES(1,?,?)")
  .bind(requested.quoteMint,requested.initialCapitalQuote).run();
 const saved=await db.prepare("SELECT quote_mint,initial_capital_quote FROM paper_runtime_baseline WHERE singleton_id=1").first<BaselineRow>();
 if(!saved||saved.quote_mint!==requested.quoteMint||saved.initial_capital_quote!==requested.initialCapitalQuote)throw new Error("Paper runtime baseline could not be persisted consistently");
}
