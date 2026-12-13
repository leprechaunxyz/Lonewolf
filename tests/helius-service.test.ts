import {afterEach,describe,expect,it,vi} from "vitest";
import {runWatchlistBackfill} from "../src/worker/helius-service.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";

afterEach(()=>vi.unstubAllGlobals());

describe("watchlist backfill exit monitoring",()=>{
 it("continues ingesting paused wallets so risk-reducing source exits are not lost",async()=>{
  const queries:string[]=[];
  const walletLimitBindings:unknown[][]=[];
  const db={prepare:(sql:string)=>{
   queries.push(sql);
   const statement:any={
    bind(...values:unknown[]){if(sql.includes("wallet_watchlist"))walletLimitBindings.push(values);return statement;},
    async all(){return sql.includes("wallet_watchlist")?{results:[{wallet_address:"paused-wallet"},{wallet_address:"rejected-wallet"}]}:{results:[]};},
    async first(){return sql.includes("ingestion_checkpoints")?{window_start:1700000000,window_end:1700000100,pagination_token:null,completed:1}:null;},
    async run(){return {meta:{changes:0}};}
   };
   return statement;
  }} as unknown as D1QueryBinding;
  const fetchMock=vi.fn<typeof fetch>().mockImplementation(async()=>new Response(JSON.stringify({data:[],paginationToken:null}),{status:200}));
  vi.stubGlobal("fetch",fetchMock);
  const result=await runWatchlistBackfill(db,"test-key",1700000200,1,undefined,2);
  expect(queries.some(sql=>sql.includes("wallet_watchlist")&&sql.includes("status IN ('active','paused','rejected')"))).toBe(true);
  expect(queries.some(sql=>sql.includes("latest_window_end")&&sql.includes("c.wallet_address IS NULL")&&sql.includes("has_incomplete=1"))).toBe(true);
  expect(walletLimitBindings).toEqual([[2]]);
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
 it("converts SOL network fees into stablecoin quote amounts before accepting a swap",async()=>{
  const savedEvents:any[]=[];
  const clearedIntegrity:string[]=[];
  const db={prepare:(sql:string)=>{
   let values:unknown[]=[];
   const statement:any={
    bind(...args:unknown[]){values=args;return statement;},
    async all(){return sql.includes("wallet_watchlist")?{results:[{wallet_address:"wallet"}]}:{results:[]};},
    async first(){return sql.includes("wallet_history_integrity")?{reason:"historical_fee_conversion_failed: temporary pricing outage"}:null;},
    async run(){
     if(sql.includes("INSERT INTO ingestion_events"))savedEvents.push(JSON.parse(String(values[6])));
     if(sql.includes("DELETE FROM wallet_history_integrity"))clearedIntegrity.push(sql);
     return {meta:{changes:1}};
    }
   };
   return statement;
  }} as unknown as D1QueryBinding;
  const transaction={
   signature:"swap-signature",slot:123,blockTime:1_800_000_000,fee:5000,summary:{type:"swap"},
   tokenTransfers:[
    {fromUserAccount:"wallet",mint:"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",tokenAmount:1},
    {toUserAccount:"wallet",mint:"TOKEN",tokenAmount:2}
   ]
  };
  const fetchMock=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({data:[transaction],paginationToken:null}),{status:200}));
  vi.stubGlobal("fetch",fetchMock);
  const historicalPriceProvider={getHistoricalPriceUsd:vi.fn(async(mint:string)=>({priceUsd:mint==="So11111111111111111111111111111111111111112"?200:1}))};
  const result=await runWatchlistBackfill(db,"test-key",1_800_000_100,1,historicalPriceProvider);
  expect(result.acceptedTrades).toBe(1);
  expect(savedEvents[0]).toMatchObject({classification:"swap_trade",quoteMint:"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",feeQuoteAmount:0.001});
  expect(historicalPriceProvider.getHistoricalPriceUsd).toHaveBeenCalledTimes(2);
  expect(clearedIntegrity).toHaveLength(1);
 });

 it("does not checkpoint or store a stablecoin swap when historical fee conversion is unavailable",async()=>{
  const savedEvents:any[]=[];
  const checkpointWrites:string[]=[];
  const db={prepare:(sql:string)=>{
   let values:unknown[]=[];
   const statement:any={
    bind(...args:unknown[]){values=args;return statement;},
    async all(){return sql.includes("wallet_watchlist")?{results:[{wallet_address:"wallet"}]}:{results:[]};},
    async first(){return null;},
    async run(){
     if(sql.includes("INSERT INTO ingestion_events"))savedEvents.push(JSON.parse(String(values[6])));
     if(sql.includes("INSERT INTO ingestion_checkpoints"))checkpointWrites.push(sql);
     return {meta:{changes:1}};
    }
   };
   return statement;
  }} as unknown as D1QueryBinding;
  const transaction={
   signature:"swap-signature",slot:123,blockTime:1_800_000_000,fee:5000,summary:{type:"swap"},
   tokenTransfers:[
    {fromUserAccount:"wallet",mint:"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",tokenAmount:1},
    {toUserAccount:"wallet",mint:"TOKEN",tokenAmount:2}
   ]
  };
  vi.stubGlobal("fetch",vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({data:[transaction],paginationToken:null}),{status:200})));
  const result=await runWatchlistBackfill(db,"test-key",1_800_000_100,1);
  expect(result.acceptedTrades).toBe(0);
  expect(result.errors[0]?.error).toContain("historical_fee_conversion_failed");
  expect(savedEvents).toHaveLength(0);
  expect(checkpointWrites).toHaveLength(0);
 });

 it("starts a new wallet history window at the five-day evaluation boundary",async()=>{
  const db={prepare:(sql:string)=>{
   const statement:any={
    bind(){return statement;},
    async all(){return sql.includes("wallet_watchlist")?{results:[{wallet_address:"new-wallet"}]}:{results:[]};},
    async first(){return null;},
    async run(){return {meta:{changes:1}};}
   };
   return statement;
  }} as unknown as D1QueryBinding;
  const fetchMock=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({data:[],paginationToken:null}),{status:200}));
  vi.stubGlobal("fetch",fetchMock);
  const now=1_800_000_000;
  await runWatchlistBackfill(db,"test-key",now,1);
  const body=JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
  expect(body.time).toEqual({gte:now-5*24*60*60,lte:now});
 });

});
