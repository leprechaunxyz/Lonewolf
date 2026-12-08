import {describe,expect,it,vi} from "vitest";
import {D1PortfolioSnapshotStore,type PortfolioSnapshotDatabase} from "../src/storage/d1-portfolio-snapshot-store.js";
import type {PortfolioEquitySnapshot} from "../src/portfolio/portfolio-equity.js";
const snapshot:PortfolioEquitySnapshot={
 walletAddress:"wallet",quoteMint:"USDC",equityQuote:150,nativeSol:1,snapshotAt:1000,
 valuationComplete:true,holdings:[{mint:"USDC",amount:50,valueQuote:50,priceUsd:1},{mint:"SOL",amount:1,valueQuote:100,priceUsd:100}]
};
function database(row:any,changes=1){
 const statements:string[]=[];
 const db={prepare:(sql:string)=>{
  statements.push(sql);
  const statement={bind:vi.fn().mockReturnThis(),run:vi.fn().mockResolvedValue({meta:{changes}}),first:vi.fn().mockResolvedValue(row)};
  return statement;
 }} as unknown as PortfolioSnapshotDatabase;
 return {db,statements};
}
const row={wallet_address:"wallet",quote_mint:"USDC",snapshot_at:1,equity_quote:150,native_sol:1,holdings_json:JSON.stringify(snapshot.holdings),valuation_complete:1};
describe("D1 portfolio snapshot store",()=>{
 it("persists a complete snapshot immutably",async()=>{
  const {db,statements}=database(row);
  const store=new D1PortfolioSnapshotStore(db);
  expect(await store.save(snapshot)).toBe("inserted");
  expect(statements[0]).toContain("INSERT OR IGNORE");
 });
 it("returns existing identical snapshots and rejects conflicting writes",async()=>{
  const {db}=database(row,0);
  const store=new D1PortfolioSnapshotStore(db);
  expect(await store.save(snapshot)).toBe("existing");
  const conflict={...snapshot,equityQuote:151};
  await expect(store.save(conflict)).rejects.toThrow("different valuation data");
 });
 it("loads latest and enforces maximum snapshot age",async()=>{
  const {db}=database(row);
  const store=new D1PortfolioSnapshotStore(db);
  expect(await store.getLatest("wallet","USDC")).toEqual(snapshot);
  expect(await store.getAtOrBefore("wallet","USDC",1500,600)).toEqual(snapshot);
  expect(await store.getAtOrBefore("wallet","USDC",1700,600)).toBeNull();
 });
 it("rejects incomplete snapshots and corrupt stored rows",async()=>{
  const {db}=database({...row,holdings_json:"{}"});
  const store=new D1PortfolioSnapshotStore(db);
  await expect(store.save({...snapshot,valuationComplete:false} as unknown as PortfolioEquitySnapshot)).rejects.toThrow("Only complete");
  await expect(store.getLatest("wallet","USDC")).rejects.toThrow("corrupt or incomplete");
 });
});
