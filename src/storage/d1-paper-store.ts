import type { PaperFill, PaperOrderRequest } from "../paper/paper-executor.js";

interface Statement {
  bind(...values: unknown[]): Statement;
  run(): Promise<{meta?: {changes?: number}}>;
  first<T = Record<string, unknown>>(): Promise<T | null>;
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

/** Persistent order/fill idempotency boundary for a D1-backed paper executor. */
export class D1PaperStore {
  constructor(private readonly db: PaperD1Database) {}

  async createOrder(
    idempotencyKey: string,
    traderAddress: string,
    request: PaperOrderRequest
  ): Promise<PaperOrderRecord> {
    if (!idempotencyKey || !traderAddress) throw new Error("Order and trader identities are required");
    await this.db.prepare(
      "INSERT OR IGNORE INTO paper_orders(idempotency_key,trader_address,token_mint,quote_mint,side,requested_quantity,status) VALUES(?,?,?,?,?,?,'planned')"
    ).bind(idempotencyKey,traderAddress,request.tokenMint,request.quoteMint,request.side,request.tokenQuantity).run();
    const existing = await this.db.prepare("SELECT * FROM paper_orders WHERE idempotency_key=?")
      .bind(idempotencyKey).first<PaperOrderRecord>();
    if (!existing) throw new Error("Paper order was not persisted");
    if (existing.trader_address !== traderAddress || existing.token_mint !== request.tokenMint ||
        existing.quote_mint !== request.quoteMint || existing.side !== request.side ||
        existing.requested_quantity !== request.tokenQuantity) {
      throw new Error("Idempotency key was reused with a different paper order");
    }
    return existing;
  }

  async recordFill(fill: PaperFill): Promise<"inserted" | "duplicate"> {
    const existing = await this.db.prepare("SELECT * FROM paper_fills WHERE idempotency_key=?")
      .bind(fill.idempotencyKey).first<PaperFillRecord>();
    if (existing) {
      if (existing.token_quantity !== fill.tokenQuantity ||
          existing.execution_price_quote !== fill.executionPriceQuote ||
          existing.notional_quote !== fill.notionalQuote ||
          existing.fee_quote !== fill.feeQuote ||
          existing.realized_pnl_quote !== fill.realizedPnlQuote ||
          existing.filled_at !== fill.filledAt) {
        throw new Error("Idempotency key was reused with a different paper fill");
      }
      return "duplicate";
    }
    await this.db.prepare(
      "INSERT OR IGNORE INTO paper_fills(idempotency_key,token_quantity,execution_price_quote,notional_quote,fee_quote,realized_pnl_quote,filled_at) VALUES(?,?,?,?,?,?,?)"
    ).bind(fill.idempotencyKey,fill.tokenQuantity,fill.executionPriceQuote,fill.notionalQuote,fill.feeQuote,fill.realizedPnlQuote,fill.filledAt).run();
    await this.db.prepare(
      "UPDATE paper_orders SET status='filled',updated_at=datetime('now') WHERE idempotency_key=? AND status='planned'"
    ).bind(fill.idempotencyKey).run();
    return "inserted";
  }

  async rejectOrder(idempotencyKey: string, reason: string): Promise<void> {
    await this.db.prepare(
      "UPDATE paper_orders SET status='rejected',rejection_reason=?,updated_at=datetime('now') WHERE idempotency_key=? AND status='planned'"
    ).bind(reason.slice(0,240),idempotencyKey).run();
  }
}
