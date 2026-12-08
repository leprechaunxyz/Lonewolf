import {describe,expect,it,vi} from "vitest";
import {getSourceEquityAtEventTime} from "../src/paper/source-equity-service.js";
import type {PortfolioSnapshotDatabase} from "../src/storage/d1-portfolio-snapshot-store.js";
function database(row:any){
 const db={prepare:vi.fn(()=>({bind:vi.fn().mockReturnThis(),first:vi.fn().mockResolvedValue(row)}))} as unknown as PortfolioSnapshotDatabase;
 return db;
}
const snapshot={wallet_address:"trader",quote_mint:"USDC",snapshot_at:900,equity_quote:250,native_sol:1,holdings_json:"[]",valuation_complete:1};
describe("event-time source equity",()=>{
 it("uses a complete checkpoint at or before the source trade",async()=>{
  const result=await getSourceEquityAtEventTime(database(snapshot),{traderAddress:"trader",quoteMint:"USDC",eventTimeSeconds:1000,maxCheckpointAgeSeconds:300});
  expect(result).toEqual({traderAddress:"trader",quoteMint:"USDC",eventTimeSeconds:1000,checkpointAt:900,ageSeconds:100,equityQuote:250});
 });
 it("does not use a later, incomplete, or stale checkpoint",async()=>{
  const db=database({...snapshot,snapshot_at:1001});
  await expect(getSourceEquityAtEventTime(db,{traderAddress:"trader",quoteMint:"USDC",eventTimeSeconds:1000,maxCheckpointAgeSeconds:300})).rejects.toThrow("No complete source-equity checkpoint");
  const incomplete=database({...snapshot,valuation_complete:0});
  await expect(getSourceEquityAtEventTime(incomplete,{traderAddress:"trader",quoteMint:"USDC",eventTimeSeconds:1000,maxCheckpointAgeSeconds:300})).rejects.toThrow("No complete source-equity checkpoint");
  const stale=database({...snapshot,snapshot_at:600});
  await expect(getSourceEquityAtEventTime(stale,{traderAddress:"trader",quoteMint:"USDC",eventTimeSeconds:1000,maxCheckpointAgeSeconds:300})).rejects.toThrow("No complete source-equity checkpoint");
 });
});
