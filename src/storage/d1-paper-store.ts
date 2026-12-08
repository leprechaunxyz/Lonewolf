import type { PaperFill, PaperOrderRequest } from "../paper/paper-executor.js";

interface Statement {
  bind(...values: unknown[]): Statement;
  run(): Promise<{meta?: {changes?: number}}>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{results?:T[]}>;
}
export interface PaperD1Database { prepare(sql: string): Statement }
export interface PaperOrderRecord {
  idempotency_key: string;
  trader_address: string;
  token_mint: string;
  quote_mint: string;
  side: "buy" | "sell";
  requested_quantity: number;
  status: "planned" | "filled" | "rejected" | "cancelled";
  rejection_reason: string | null;
  request_json: string;
}
export interface PaperFillRecord {
  idempotency_key: string;
  token_quantity: number;
  execution_price_quote: number;
  notional_quote: number;
  fee_quote: number;
  realized_pnl_quote: number;
  filled_at: number;
}
export interface PaperReplayRecord {
  traderAddress:string;
  request: PaperOrderRequest;
  fill: PaperFillRecord;
}

/** Persistent order/fill idempotency boundary for a D1-backed paper executor. */
export class D1PaperStore {
  constructor(private readonly db: PaperD1Database) {}

  async createOrder(idempotencyKey:string,traderAddress:string,request:PaperOrderRequest):Promise<PaperOrderRecord>{
    if(!idempotencyKey||!traderAddress)throw new Error("Order and trader identities are required");
    await this.db.prepare(
      "INSERT OR IGNORE INTO paper_orders(idempotency_key,trader_address,token_mint,quote_mint,side,requested_quantity,status,request_json) VALUES(?,?,?,?,?,?,'planned',?)"
    ).bind(idempotencyKey,traderAddress,request.tokenMint,request.quoteMint,request.side,request.tokenQuantity,JSON.stringify(request)).run();
    const existing=await this.db.prepare("SELECT * FROM paper_orders WHERE idempotency_key=?").bind(idempotencyKey).first<PaperOrderRecord>();
    if(!existing)throw new Error("Paper order was not persisted");
    if(existing.trader_address!==traderAddress||existing.token_mint!==request.tokenMint||
      existing.quote_mint!==request.quoteMint||existing.side!==request.side||
      existing.requested_quantity!==request.tokenQuantity||existing.request_json!==JSON.stringify(request)){
      throw new Error("Idempotency key was reused with a different paper order");
    }
    return existing;
  }

  async recordFill(fill:PaperFill):Promise<"inserted"|"duplicate">{
    const existing=await this.db.prepare("SELECT * FROM paper_fills WHERE idempotency_key=?")
      .bind(fill.idempotencyKey).first<PaperFillRecord>();
    if(existing){
      if(existing.token_quantity!==fill.tokenQuantity||existing.execution_price_quote!==fill.executionPriceQuote||
        existing.notional_quote!==fill.notionalQuote||existing.fee_quote!==fill.feeQuote||
        existing.realized_pnl_quote!==fill.realizedPnlQuote||existing.filled_at!==fill.filledAt){
        throw new Error("Idempotency key was reused with a different paper fill");
      }
      return "duplicate";
    }
    await this.db.prepare(
      "INSERT OR IGNORE INTO paper_fills(idempotency_key,token_quantity,execution_price_quote,notional_quote,fee_quote,realized_pnl_quote,filled_at) VALUES(?,?,?,?,?,?,?)"
    ).bind(fill.idempotencyKey,fill.tokenQuantity,fill.executionPriceQuote,fill.notionalQuote,fill.feeQuote,fill.realizedPnlQuote,fill.filledAt).run();
    await this.db.prepare("UPDATE paper_orders SET status='filled',updated_at=datetime('now') WHERE idempotency_key=? AND status='planned'")
      .bind(fill.idempotencyKey).run();
    return "inserted";
  }

  async listFilledOrderRequests():Promise<PaperReplayRecord[]>{
    const result=await this.db.prepare(
      "SELECT o.trader_address,o.token_mint AS order_token_mint,o.quote_mint AS order_quote_mint,o.side AS order_side,o.requested_quantity,o.request_json,f.idempotency_key,f.token_quantity,f.execution_price_quote,f.notional_quote,f.fee_quote,f.realized_pnl_quote,f.filled_at FROM paper_orders o JOIN paper_fills f ON f.idempotency_key=o.idempotency_key ORDER BY f.rowid ASC"
    ).all<{trader_address:string;order_token_mint:string;order_quote_mint:string;order_side:"buy"|"sell";requested_quantity:number;request_json:string}&PaperFillRecord>();
    return (result.results??[]).map(row=>{
      const request=JSON.parse(row.request_json) as PaperOrderRequest;
      if(!request||request.idempotencyKey!==row.idempotency_key||request.tokenMint!==row.order_token_mint||
        request.quoteMint!==row.order_quote_mint||request.side!==row.order_side||
        request.tokenQuantity!==row.requested_quantity||request.tokenQuantity!==row.token_quantity){
        throw new Error("Paper order request does not reconcile with its persisted order and fill columns");
      }
      return {
        traderAddress:row.trader_address,
        request,
        fill:{
          idempotency_key:row.idempotency_key,token_quantity:row.token_quantity,
          execution_price_quote:row.execution_price_quote,notional_quote:row.notional_quote,
          fee_quote:row.fee_quote,realized_pnl_quote:row.realized_pnl_quote,filled_at:row.filled_at
        }
      };
    });
  }

  async rejectOrphanedPlannedOrders():Promise<number>{
    // A fill row is the durable execution fact. Repair the order status first:
    // a process may have stopped after inserting the fill but before updating
    // its parent order. Never cancel or omit a fill-backed order on restart.
    await this.db.prepare(
      "UPDATE paper_orders SET status='filled',rejection_reason=NULL,updated_at=datetime('now') WHERE status='planned' AND EXISTS (SELECT 1 FROM paper_fills WHERE paper_fills.idempotency_key=paper_orders.idempotency_key)"
    ).run();
    const result=await this.db.prepare(
      "UPDATE paper_orders SET status='cancelled',rejection_reason='restart_reconciliation_cancelled_unfilled_order',updated_at=datetime('now') WHERE status='planned' AND NOT EXISTS (SELECT 1 FROM paper_fills WHERE paper_fills.idempotency_key=paper_orders.idempotency_key)"
    ).run();
    return result.meta?.changes??0;
  }

  async rejectOrder(idempotencyKey:string,reason:string):Promise<void>{
    await this.db.prepare("UPDATE paper_orders SET status='rejected',rejection_reason=?,updated_at=datetime('now') WHERE idempotency_key=? AND status='planned'")
      .bind(reason.slice(0,240),idempotencyKey).run();
  }
}
