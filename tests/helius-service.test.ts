import {afterEach,describe,expect,it,vi} from "vitest";
import {runWatchlistBackfill} from "../src/worker/helius-service.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";

afterEach(()=>vi.unstubAllGlobals());

describe("watchlist backfill exit monitoring",()=>{
 it("continues ingesting paused wallets so risk-reducing source exits are not lost",async()=>{
  const queries:string[]=[];
  const db={prepare:(sql:string)=>{
   queries.push(sql);
   const statement:any={
    bind(){return statement;},
    async all(){return sql.includes("wallet_watchlist")?{results:[{wallet_address:"paused-wallet"},{wallet_address:"rejected-wallet"}]}:{results:[]};},
    async first(){return sql.includes("ingestion_checkpoints")?{window_start:1700000000,window_end:1700000100,pagination_token:null,completed:1}:null;},
    async run(){return {meta:{changes:0}};}
   };
   return statement;
  }} as unknown as D1QueryBinding;
  const fetchMock=vi.fn<typeof fetch>().mockImplementation(async()=>new Response(JSON.stringify({data:[],paginationToken:null}),{status:200}));
  vi.stubGlobal("fetch",fetchMock);
  const result=await runWatchlistBackfill(db,"test-key",1700000200,1);
  expect(queries.some(sql=>sql.includes("wallet_watchlist")&&sql.includes("status IN ('active','paused','rejected')"))).toBe(true);
  expect(queries.some(sql=>sql.includes("latest_window_end")&&sql.includes("c.wallet_address IS NULL")&&sql.includes("has_incomplete=1"))).toBe(true);
  expect(result.walletsScanned).toBe(2);
  expect(result.completedWallets).toEqual(["paused-wallet","rejected-wallet"]);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  const firstBody=JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
  expect(firstBody.time).toEqual({gte:1700000100,lte:1700000200});
  expect(firstBody.sortOrder).toBe("asc");
  expect(firstBody.limit).toBe(100);
  expect(firstBody).not.toHaveProperty("blockTimeGte");
  expect(firstBody).not.toHaveProperty("blockTimeLte");
  expect(firstBody).not.toHaveProperty("tokenAccounts");
  expect(firstBody).not.toHaveProperty("status");
 });
});
