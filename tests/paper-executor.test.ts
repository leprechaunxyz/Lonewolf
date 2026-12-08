import { describe, expect, it } from "vitest";
import { PaperExecutor, type PaperOrderRequest } from "../src/paper/paper-executor.js";
const base: PaperOrderRequest = {
  idempotencyKey: "buy-1", side: "buy", tokenMint: "TOKEN", quoteMint: "USDC",
  tokenQuantity: 10, referencePriceQuote: 2, quoteTimestamp: 1000, now: 1100,
  maxQuoteAgeMs: 1000, simulatedSlippageBps: 100, feeQuote: 0.1
};
describe("PaperExecutor", () => {
  it("simulates adverse buy and sell slippage and tracks realized PnL", () => {
    const paper = new PaperExecutor({ USDC: 100 });
    const buy = paper.execute(base);
    expect(buy.executionPriceQuote).toBeCloseTo(2.02);
    const sell = paper.execute({
      ...base, idempotencyKey: "sell-1", side: "sell", referencePriceQuote: 3,
      tokenQuantity: 5, feeQuote: 0.1, now: 1200
    });
    expect(sell.executionPriceQuote).toBeCloseTo(2.97);
    expect(sell.realizedPnlQuote).toBeCloseTo(4.6);
    expect(paper.snapshot().positions[0]?.quantity).toBe(5);
  });

  it("is idempotent for repeated order keys", () => {
    const paper = new PaperExecutor({ USDC: 100 });
    paper.execute(base);
    paper.execute(base);
    expect(paper.snapshot().fills).toHaveLength(1);
    expect(() => paper.execute({ ...base, tokenQuantity: 9 })).toThrow(/different order request/);
  });

  it("rejects stale prices and insufficient paper cash", () => {
    const paper = new PaperExecutor({ USDC: 1 });
    expect(() => paper.execute(base)).toThrow(/Insufficient/);
    const funded = new PaperExecutor({ USDC: 100 });
    expect(() => funded.execute({ ...base, now: 5000 })).toThrow(/stale/);
  });

  it("rejects sells beyond the simulated position", () => {
    const paper = new PaperExecutor({ USDC: 100 });
    expect(() => paper.execute({ ...base, side: "sell" })).toThrow(/exceeds/);
  });

  it("rejects a sell when simulated fees exceed gross proceeds",()=>{
    const paper=new PaperExecutor({USDC:100});
    paper.execute(base);
    expect(()=>paper.execute({...base,idempotencyKey:"fee-heavy-sell",side:"sell",tokenQuantity:1,referencePriceQuote:0.01,simulatedSlippageBps:0,feeQuote:1,now:1200})).toThrow(/fees exceed gross proceeds/);
    expect(paper.snapshot().positions[0]?.quantity).toBe(10);
  });
});
