import type { CopySizingInput, CopySizingResult } from "./types.js";

/** Proportional sizing with explicit caller-supplied risk caps; no limits are invented here. */
export function calculateCopyNotional(input: CopySizingInput): CopySizingResult {
  const entries = Object.entries(input) as Array<[keyof CopySizingInput, number]>;
  for (const [key, value] of entries) {
    if (!Number.isFinite(value) || value < 0) throw new RangeError(String(key) + " must be finite and non-negative");
  }
  if (input.sourceAllocationFraction > 1) throw new RangeError("sourceAllocationFraction cannot exceed 1");
  const requestedNotional = input.sourceAllocationFraction * input.ourPortfolioEquity;
  const caps: Array<{ name: CopySizingResult["limitingCap"]; value: number }> = [
    { name: "position", value: input.maxPositionNotional },
    { name: "portfolio", value: input.remainingPortfolioCapacity },
    { name: "token", value: input.remainingTokenCapacity },
    { name: "trader", value: input.remainingTraderCapacity }
  ];
  let limiting: { name: CopySizingResult["limitingCap"]; value: number } = { name: "none", value: requestedNotional };
  for (const cap of caps) if (cap.value < limiting.value) limiting = cap;
  const allowedNotional = Math.min(requestedNotional, limiting.value);
  return { requestedNotional, allowedNotional, limitingCap: allowedNotional < requestedNotional ? limiting.name : "none" };
}
