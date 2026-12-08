import {describe,expect,it} from "vitest";
import {convertHistoricalNetWorthToQuote} from "../src/portfolio/historical-equity.js";
describe("convertHistoricalNetWorthToQuote",()=>{
 it("converts historical USD net worth into the historical quote asset",()=>expect(convertHistoricalNetWorthToQuote(250,2)).toBe(125));
 it("rejects a missing or invalid quote price",()=>expect(()=>convertHistoricalNetWorthToQuote(250,0)).toThrow());
 it("rejects non-finite wallet values",()=>expect(()=>convertHistoricalNetWorthToQuote(Number.NaN,1)).toThrow());
});
