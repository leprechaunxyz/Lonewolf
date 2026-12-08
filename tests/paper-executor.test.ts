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

  it("keeps inventory and average cost basis isolated by source trader",()=>{
    const paper=new PaperExecutor({USDC:1000});
    paper.execute({...base,idempotencyKey:"trader-a-buy",tokenQuantity:10,referencePriceQuote:2,feeQuote:0,simulatedSlippageBps:0},"trader-a");
    paper.execute({...base,idempotencyKey:"trader-b-buy",tokenQuantity:10,referencePriceQuote:4,feeQuote:0,simulatedSlippageBps:0},"trader-b");
    const aSell=paper.execute({...base,idempotencyKey:"trader-a-sell",side:"sell",tokenQuantity:5,referencePriceQuote:3,feeQuote:0,simulatedSlippageBps:0},"trader-a");
    expect(aSell.realizedPnlQuote).toBe(5);
    expect(()=>paper.execute({...base,idempotencyKey:"trader-b-oversell",side:"sell",tokenQuantity:11,referencePriceQuote:5,feeQuote:0,simulatedSlippageBps:0},"trader-b")).toThrow(/exceeds open position/);
    const aggregate=paper.snapshot().positions[0]!;
    expect(aggregate.quantity).toBe(15);
    expect(aggregate.costBasisQuote).toBe(50);
    expect(aggregate.averageCostQuote).toBeCloseTo(50/15);
    const aFinal=paper.execute({...base,idempotencyKey:"trader-a-final",side:"sell",tokenQuantity:5,referencePriceQuote:3,feeQuote:0,simulatedSlippageBps:0},"trader-a");
    expect(aFinal.realizedPnlQuote).toBe(5);
    const bFinal=paper.execute({...base,idempotencyKey:"trader-b-final",side:"sell",tokenQuantity:10,referencePriceQuote:5,feeQuote:0,simulatedSlippageBps:0},"trader-b");
    expect(bFinal.realizedPnlQuote).toBe(10);
    expect(paper.snapshot().positions[0]?.quantity).toBe(0);
  });

  it("rejects fees above gross buy notional before changing cash or inventory",()=>{
    const paper=new PaperExecutor({USDC:100});
    expect(()=>paper.execute({...base,idempotencyKey:"fee-heavy-buy",feeQuote:25})).toThrow(/fees exceed gross proceeds or notional/);
    expect(paper.snapshot().cashByMint.USDC).toBe(100);
    expect(paper.snapshot().positions).toHaveLength(0);
  });

  it("rejects invalid sides, identical mints and arithmetic overflow",()=>{
    const paper=new PaperExecutor({USDC:100});
    expect(()=>paper.execute({...base,side:"swap" as "buy"})).toThrow(/side must be buy or sell/);
    expect(()=>paper.execute({...base,tokenMint:"USDC"})).toThrow(/Distinct order identity/);
    expect(()=>paper.execute({...base,idempotencyKey:"overflow",tokenQuantity:Number.MAX_VALUE,referencePriceQuote:2,feeQuote:0,simulatedSlippageBps:0})).toThrow(/finite and positive/);
    expect(paper.snapshot().cashByMint.USDC).toBe(100);
    expect(paper.snapshot().fills).toHaveLength(0);
  });
});
