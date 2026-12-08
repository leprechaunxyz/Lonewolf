import { describe, expect, it } from "vitest";
import { calculateCopyNotional } from "../src/domain/copy-sizing.js";
const base = { sourceAllocationFraction: 0.1, ourPortfolioEquity: 1000, maxPositionNotional: 500, remainingPortfolioCapacity: 400, remainingTokenCapacity: 300, remainingTraderCapacity: 200 };
describe("calculateCopyNotional", () => {
  it("preserves proportional allocation when no cap binds", () => {
    const r = calculateCopyNotional({ ...base, remainingTraderCapacity: 500 });
    expect(r.requestedNotional).toBe(100);
    expect(r.allowedNotional).toBe(100);
    expect(r.limitingCap).toBe("none");
  });
  it("limits notional to the tightest capacity", () => {
    const r = calculateCopyNotional({ ...base, sourceAllocationFraction: 0.5, remainingTokenCapacity: 120 });
    expect(r.requestedNotional).toBe(500);
    expect(r.allowedNotional).toBe(120);
    expect(r.limitingCap).toBe("token");
  });
  it("returns zero if no portfolio capacity remains", () => {
    const r = calculateCopyNotional({ ...base, remainingPortfolioCapacity: 0 });
    expect(r.allowedNotional).toBe(0);
    expect(r.limitingCap).toBe("portfolio");
  });
  it("rejects invalid inputs", () => {
    expect(() => calculateCopyNotional({ ...base, maxPositionNotional: -1 })).toThrow();
    expect(() => calculateCopyNotional({ ...base, sourceAllocationFraction: 1.1 })).toThrow();
  });
});
