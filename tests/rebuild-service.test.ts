import {describe,expect,it,vi} from "vitest";
import {rebuildWalletPositions} from "../src/worker/rebuild-service.js";
import type {WalletActivityEvent} from "../src/ingestion/events.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";

function event(id:string,mint:string,side:"buy"|"sell",slot:number,qty:number,quote:number,extra:Partial<WalletActivityEvent>={}):WalletActivityEvent{
 return {eventId:id,signature:id,slot,eventIndex:0,blockTime:1_700_000_000,walletAddress:"wallet",
  classification:"swap_trade",tokenMint:mint,side,tokenAmount:qty,quoteMint:"USDC",quoteAmount:quote,
  feeQuoteAmount:1,sourceTraderAddress:"wallet",...extra};
}
function dbFor(events:WalletActivityEvent[],walletIntegrityReason?:string){
 const calls:Array<{sql:string;values:unknown[]}>=[];
 const db={prepare:(sql:string)=>{
  let values:unknown[]=[];
  const stmt={
   bind(...args:unknown[]){values=args;return stmt;},
   async all(){return sql.includes("SELECT payload_json")?{results:events.map(e=>({payload_json:JSON.stringify(e)}))}:sql.includes("wallet_watchlist")?{results:[{wallet_address:"wallet"}]}:{results:[]};},
   async first(){if(sql.includes("wallet_history_integrity"))return walletIntegrityReason?{reason:walletIntegrityReason}:null;if(sql.includes("trader_risk_state"))return null;return null;},
   async run(){calls.push({sql,values});return {meta:{changes:1}};}
  };
  return stmt;
 }} as unknown as D1QueryBinding;
 return {db,calls};
}
describe("rebuildWalletPositions",()=>{
 it("rebuilds open positions and writes realized sell PnL",async()=>{
  const events=[
   event("a-buy","TOKEN-A","buy",1,10,100),
   event("a-sell","TOKEN-A","sell",2,10,150),
   event("d-buy","TOKEN-D","buy",3,2,20)
  ];
  const {db,calls}=dbFor(events);
  const result=await rebuildWalletPositions(db);
  expect(result.walletsProcessed).toBe(1);
  expect(result.positionsWritten).toBe(1);
  expect(result.tradeEventsWritten).toBe(3);
  expect(calls.some(c=>c.sql.includes("INSERT INTO positions"))).toBe(true);
  const sell=calls.find(c=>c.sql.includes("INSERT INTO trade_ledger")&&c.values[0]==="a-sell");
  expect(sell?.values[8]).toBe(48);
 });

 it("excludes tokens touched by transfers or oversells from trusted positions",async()=>{
  const events=[
   {eventId:"b-transfer",signature:"b-transfer",slot:1,eventIndex:0,blockTime:1_700_000_000,walletAddress:"wallet",classification:"transfer" as const,affectedMints:["TOKEN-B"]},
   event("b-buy","TOKEN-B","buy",2,5,10),
   event("c-buy","TOKEN-C","buy",3,2,10),
   event("c-over","TOKEN-C","sell",4,3,20)
  ];
  const {db,calls}=dbFor(events);
  const result=await rebuildWalletPositions(db);
  expect(result.positionsWritten).toBe(0);
  expect(result.incompleteTokens).toBe(2);
  expect(calls.filter(c=>c.sql.includes("INSERT INTO position_integrity"))).toHaveLength(2);
 });
 it("excludes every token when the provider reports a wallet-wide parser gap",async()=>{
  const {db,calls}=dbFor([event("d-buy","TOKEN-D","buy",1,2,20)],"parser_error");
  const result=await rebuildWalletPositions(db);
  expect(result.positionsWritten).toBe(0);
  expect(result.incompleteTokens).toBe(1);
  expect(calls.some(c=>c.sql.includes("INSERT INTO position_integrity")&&c.values[1]==="*")).toBe(true);
 });

 it("persists lifetime realized-PnL high-water and giveback disqualification",async()=>{
  const events=[
   event("a-buy","TOKEN-A","buy",1,10,100),
   event("a-sell","TOKEN-A","sell",2,10,150),
   event("b-buy","TOKEN-B","buy",3,10,100),
   event("b-sell","TOKEN-B","sell",4,10,75)
  ];
  const {db,calls}=dbFor(events);
  await rebuildWalletPositions(db);
  const risk=calls.find(c=>c.sql.includes("INSERT INTO trader_risk_state"));
  expect(risk?.values[2]).toBe(21);
  expect(risk?.values[3]).toBe(48);
  expect(risk?.values[5]).toBe(1);
  expect(risk?.values[6]).toBe(1);
  expect(risk?.values[7]).toContain("profit_protection_giveback");
 });

 it("normalizes completed cycles and lifetime risk into the configured base quote",async()=>{
  const nowSeconds=Math.floor(Date.now()/1000);
  const events=[
   event("cross-buy","TOKEN-X","buy",1,10,100,{quoteMint:"SOL",blockTime:nowSeconds-120}),
   event("cross-sell","TOKEN-X","sell",2,10,150,{quoteMint:"SOL",blockTime:nowSeconds-60})
  ];
  const {db,calls}=dbFor(events);
  const historicalPriceProvider={getHistoricalPriceUsd:vi.fn(async(mint:string,requestedAt:number)=>({mint,requestedAt,priceUsd:mint==="SOL"?100:1}))};
  const result=await rebuildWalletPositions(db,undefined,{baseQuoteMint:"USDC",historicalPriceProvider});
  expect(result.performanceRowsWritten).toBe(2);
  const performance=calls.find(c=>c.sql.includes("INSERT INTO trader_base_quote_performance"));
  expect(performance?.values[1]).toBe("USDC");
  expect(performance?.values[4]).toBe(1);
  expect(performance?.values[9]).toBeCloseTo(4800);
  expect(performance?.values[16]).toBe(1);
  const risk=calls.find(c=>c.sql.includes("INSERT INTO trader_base_quote_risk_state"));
  expect(risk?.values[1]).toBe("USDC");
  expect(risk?.values[2]).toBeCloseTo(4800);
  expect(risk?.values[3]).toBeCloseTo(4800);
  expect(risk?.values[5]).toBe(1);
  expect(historicalPriceProvider.getHistoricalPriceUsd).toHaveBeenCalled();
 });
});
