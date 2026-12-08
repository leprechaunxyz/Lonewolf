import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({executeCopy:vi.fn(),buildRisk:vi.fn()}));
vi.mock("../src/paper/copy-execution-service.js",()=>({executePaperCopyPlan:mocks.executeCopy}));
vi.mock("../src/paper/risk-snapshot-service.js",()=>({buildPaperRiskSnapshot:mocks.buildRisk}));
import {processPaperCopySignals} from "../src/paper/signal-processor.js";
import type {WalletActivityEvent} from "../src/ingestion/events.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";
import type {PaperRuntimeContext} from "../src/paper/runtime-factory.js";
const nowSeconds=1_700_000_200;
function event(side:"buy"|"sell"="buy"):WalletActivityEvent{
 return {eventId:"signature:0",signature:"signature",slot:100,eventIndex:0,blockTime:1_700_000_100,walletAddress:"trader",classification:"swap_trade",tokenMint:"TOKEN",side,tokenAmount:2,quoteMint:"USDC",quoteAmount:100,feeQuoteAmount:0};
}
function database(options:{event?:WalletActivityEvent;stop?:string;attempt?:any;sourceRows?:any[];fillExists?:any;traderStatus?:string;qualificationStatus?:string|null;watchlistStatus?:string|null;earlierUnprocessed?:boolean;stopOnSecondRead?:boolean;terminalOrder?:any;riskStateMissing?:boolean}={}){
 const calls:Array<{sql:string;args:unknown[]}>=[];
 const prepared:string[]=[];
 const row=options.event??event();
 let stopReads=0;
 const db={prepare:(sql:string)=>{
  prepared.push(sql);
  let args:unknown[]=[];
  return {
   bind(...values:unknown[]){args=values;return this},
   async first<T>():Promise<T|null>{
    if(sql.includes("FROM risk_configuration WHERE key='mode'"))return {value:"paper",enabled:1} as T;
    if(sql.includes("FROM app_settings")){stopReads++;return {value:options.stopOnSecondRead&&stopReads>=2?"1":options.stop??"0"} as T;}
    if(sql.includes("FROM paper_runtime_baseline"))return {started_at:1_700_000_000} as T;
    if(sql.includes("FROM ingestion_events")&&sql.includes("slot<?"))return options.earlierUnprocessed?{event_id:"earlier-event"} as T:null;
    if(sql.includes("FROM paper_signal_attempts"))return (options.attempt??null) as T|null;
    if(sql.includes("FROM paper_fills"))return (options.fillExists??null) as T|null;
    if(sql.includes("FROM paper_orders"))return (options.terminalOrder??null) as T|null;
    if(sql.includes("FROM trader_base_quote_risk_state"))return options.riskStateMissing?null:{history_complete:1,disqualified:row.side==="sell"?1:0} as T;
    if(sql.includes("FROM wallet_history_integrity"))return null;
    if(sql.includes("FROM position_integrity"))return null;
    if(sql.includes("SELECT trade_id FROM trade_ledger"))return {trade_id:row.eventId} as T;
    return null;
   },
   async all<T>(){
    if(sql.includes("FROM ingestion_events")){if(options.traderStatus==="rejected"&&!sql.includes("'rejected'"))return {results:[] as T[]};return {results:[{event_id:row.eventId,wallet_address:row.walletAddress,slot:row.slot,event_index:row.eventIndex,payload_json:JSON.stringify(row),trader_status:options.traderStatus??(row.side==="sell"?"disqualified":"following"),qualification_status:options.qualificationStatus??(row.side==="sell"?null:"qualified"),watchlist_status:options.watchlistStatus??"active"}] as T[]};}
    if(sql.includes("FROM trade_ledger WHERE trader_address"))return {results:(options.sourceRows??[{side:"buy",quantity:10}]) as T[]};
    return {results:[] as T[]};
   },
   async run(){calls.push({sql,args});return {meta:{changes:1}}}
  };
 }} as unknown as D1QueryBinding;
 return {db,calls,prepared};
}
function context():PaperRuntimeContext{
 const riskLimits={maxDailyLossQuote:100,maxPortfolioDrawdownFraction:0.5,maxTotalOpenExposureQuote:1000,maxTokenExposureQuote:500,maxTraderExposureQuote:500,maxPositionExposureQuote:250,minimumOperatingReserveQuote:10};
 const quote={getReferencePrice:vi.fn(async(request:any)=>({side:request.side,tokenMint:request.tokenMint,quoteMint:request.quoteMint,referencePriceQuotePerToken:2,quoteTimestamp:nowSeconds*1000-100,receivedAt:nowSeconds*1000,priceImpactFraction:0.01,provider:"jupiter"}))};
 const runtime:any={store:{listFilledOrderRequests:vi.fn().mockResolvedValue([{traderAddress:"trader",request:{side:"buy",tokenMint:"TOKEN",quoteMint:"USDC"},fill:{token_quantity:5}}])},poisoned:false};
 return {runtime,configuration:{quoteMint:"USDC",initialCash:{USDC:500},execution:{maxQuoteAgeMs:5000,simulatedSlippageBps:50,feeBps:10,fixedFeeQuote:0.001,maxPriceImpactFraction:0.05},riskLimits,sourceEquityMaxCheckpointAgeSeconds:3600,maxSignalAgeSeconds:900,tokenSafetyPolicy:{} as any},quotes:quote as any,tokenSafety:{evaluate:vi.fn()} as any,quoteConverter:{convert:vi.fn(async(amount:number,from:string,to:string)=>from===to?amount:amount*100)} as any};
}
const sourceEquity={resolve:vi.fn().mockResolvedValue({equityQuote:1000,checkpointAt:1_700_000_000})} as any;
beforeEach(()=>{
 mocks.executeCopy.mockReset();
 mocks.buildRisk.mockReset();
 mocks.buildRisk.mockResolvedValue({snapshot:{equityQuote:500,cashQuote:500,dailyNetPnlQuote:0,peakEquityQuote:500,totalOpenExposureQuote:0,tokenOpenExposureQuote:0,traderOpenExposureQuote:0,positionOpenExposureQuote:0}});
 mocks.executeCopy.mockResolvedValue({status:"filled",fill:{idempotencyKey:"paper",mode:"paper"},quote:{}});
 sourceEquity.resolve.mockReset();
 sourceEquity.resolve.mockResolvedValue({equityQuote:1000,checkpointAt:1_700_000_000});
});
describe("paper source signal processor",()=>{
 it("skips buy signals while the global stop is engaged without spending provider calls",async()=>{
  const memory=database({stop:"1"}),ctx=context();
  const result=await processPaperCopySignals({db:memory.db,context:ctx,sourceEquity,nowMs:nowSeconds*1000});
  expect(result).toMatchObject({enabled:true,scanned:1,skipped:1,filled:0,retried:0});
  expect(sourceEquity.resolve).not.toHaveBeenCalled();
  expect(mocks.executeCopy).not.toHaveBeenCalled();
  expect(memory.calls.some(c=>c.sql.includes("UPDATE ingestion_events SET processed=1"))).toBe(true);
 });
 it("rechecks the global stop immediately before executing a buy",async()=>{
  const memory=database({stopOnSecondRead:true});
  const result=await processPaperCopySignals({db:memory.db,context:context(),sourceEquity,nowMs:nowSeconds*1000});
  expect(result).toMatchObject({enabled:true,scanned:1,skipped:1,filled:0,retried:0});
  expect(mocks.executeCopy).not.toHaveBeenCalled();
  expect(memory.calls.some(c=>c.sql.includes("UPDATE ingestion_events SET processed=1"))).toBe(true);
 });
 it("permanently skips a source event whose earlier paper order was cancelled during restart recovery",async()=>{
  const memory=database({terminalOrder:{status:"cancelled",rejection_reason:"restart_reconciliation_cancelled_unfilled_order"}});
  const result=await processPaperCopySignals({db:memory.db,context:context(),sourceEquity,nowMs:nowSeconds*1000});
  expect(result).toMatchObject({enabled:true,scanned:1,skipped:1,filled:0,retried:0});
  expect(sourceEquity.resolve).not.toHaveBeenCalled();
  expect(mocks.executeCopy).not.toHaveBeenCalled();
  expect(memory.calls.some(c=>c.sql.includes("UPDATE ingestion_events SET processed=1"))).toBe(true);
 });
 it("blocks new buys from paused or rejected watchlist wallets even if profile status is stale",async()=>{
  for(const watchlistStatus of ["paused","rejected"]){
   const memory=database({watchlistStatus});
   const result=await processPaperCopySignals({db:memory.db,context:context(),sourceEquity,nowMs:nowSeconds*1000});
   expect(result).toMatchObject({enabled:true,scanned:1,filled:0,skipped:1,retried:0});
   expect(mocks.executeCopy).not.toHaveBeenCalled();
  }
 });
 it("does not let later events overtake an earlier unprocessed event from the same trader",async()=>{
  const memory=database({earlierUnprocessed:true});
  const result=await processPaperCopySignals({db:memory.db,context:context(),sourceEquity,nowMs:nowSeconds*1000});
  expect(result).toMatchObject({enabled:true,scanned:1,filled:0,skipped:0,retried:0});
  expect(mocks.executeCopy).not.toHaveBeenCalled();
  expect(memory.calls.some(c=>c.sql.includes("UPDATE ingestion_events SET processed=1"))).toBe(false);
  expect(memory.prepared.some(sql=>sql.includes("AND NOT EXISTS (SELECT 1 FROM ingestion_events earlier")&&sql.includes("earlier.slot<e.slot"))).toBe(true);
 });
 it("blocks new buys from a disqualified trader while retaining sell monitoring",async()=>{
  const memory=database({event:event("buy"),traderStatus:"disqualified",qualificationStatus:"unqualified"}),ctx=context();
  const result=await processPaperCopySignals({db:memory.db,context:ctx,sourceEquity,nowMs:nowSeconds*1000});
  expect(result.skipped).toBe(1);
  expect(sourceEquity.resolve).not.toHaveBeenCalled();
  expect(mocks.executeCopy).not.toHaveBeenCalled();
 });
 it("blocks a new buy if the current lifetime risk-state row is missing",async()=>{
  const memory=database({event:event("buy"),riskStateMissing:true}),ctx=context();
  const result=await processPaperCopySignals({db:memory.db,context:ctx,sourceEquity,nowMs:nowSeconds*1000});
  expect(result.skipped).toBe(1);
  expect(sourceEquity.resolve).not.toHaveBeenCalled();
  expect(mocks.executeCopy).not.toHaveBeenCalled();
 });
 it("continues mirroring a disqualified trader's risk-reducing partial sell",async()=>{
  const memory=database({event:event("sell")}),ctx=context();
  const result=await processPaperCopySignals({db:memory.db,context:ctx,sourceEquity,nowMs:nowSeconds*1000});
  expect(result.filled).toBe(1);
  expect(sourceEquity.resolve).not.toHaveBeenCalled();
  expect(mocks.executeCopy).toHaveBeenCalledOnce();
  expect(mocks.executeCopy.mock.calls[0]![3].plan).toMatchObject({action:"sell",tokenQuantity:1,sourceExitFraction:0.2});
 });
 it("retries transient historical-equity failures with backoff and leaves the event unprocessed",async()=>{
  const memory=database(),ctx=context();
  sourceEquity.resolve.mockRejectedValue(new Error("Birdeye temporarily unavailable"));
  const result=await processPaperCopySignals({db:memory.db,context:ctx,sourceEquity,nowMs:nowSeconds*1000});
  expect(result.retried).toBe(1);
  expect(result.errors[0]?.error).toContain("temporarily unavailable");
  expect(memory.calls.some(c=>c.sql.includes("UPDATE ingestion_events SET processed=1"))).toBe(false);
  expect(memory.calls.some(c=>c.sql.includes("INSERT INTO paper_signal_attempts")&&c.sql.includes("status='retry'")&&String(c.args[3]).includes("temporarily unavailable"))).toBe(true);
 });

 it("recovers a durable fill after a crash before the source event was acknowledged",async()=>{
  const memory=database({attempt:{attempts:1,status:"retry",reason:"worker restarted"},fillExists:{idempotency_key:"paper:signature:0:attempt:1"}});
  const result=await processPaperCopySignals({db:memory.db,context:context(),sourceEquity,nowMs:nowSeconds*1000});
  expect(result).toMatchObject({filled:1,skipped:0,retried:0});
  expect(sourceEquity.resolve).not.toHaveBeenCalled();
  expect(mocks.executeCopy).not.toHaveBeenCalled();
  expect(memory.calls.some(c=>c.sql.includes("UPDATE ingestion_events SET processed=1"))).toBe(true);
  expect(memory.calls.some(c=>c.sql.includes("status=excluded.status")&&c.args[2]==="filled")).toBe(true);
 });
 it("permanently skips stale source events rather than catching up old entries",async()=>{
  const stale={...event(),blockTime:nowSeconds-6*24*60*60};
  const memory=database({event:stale});
  const result=await processPaperCopySignals({db:memory.db,context:context(),sourceEquity,nowMs:nowSeconds*1000});
  expect(result.skipped).toBe(1);
  expect(sourceEquity.resolve).not.toHaveBeenCalled();
  expect(mocks.executeCopy).not.toHaveBeenCalled();
 });

 it("permanently skips source signals older than the configured freshness window",async()=>{
  const delayed={...event(),blockTime:nowSeconds-901};
  const memory=database({event:delayed});
  const result=await processPaperCopySignals({db:memory.db,context:context(),sourceEquity,nowMs:nowSeconds*1000});
  expect(result.skipped).toBe(1);
  expect(sourceEquity.resolve).not.toHaveBeenCalled();
  expect(mocks.executeCopy).not.toHaveBeenCalled();
 });

 it("quarantines malformed normalized swap payloads instead of retrying them indefinitely",async()=>{
  const invalid={...event(),tokenAmount:0};
  const memory=database({event:invalid});
  const result=await processPaperCopySignals({db:memory.db,context:context(),sourceEquity,nowMs:nowSeconds*1000});
  expect(result).toMatchObject({skipped:1,retried:0,filled:0});
  expect(result.errors[0]?.error).toContain("invalid or inconsistent");
  expect(memory.calls.some(c=>c.sql.includes("INSERT INTO paper_signal_attempts")&&c.args[2]==="skipped")).toBe(true);
  expect(memory.calls.some(c=>c.sql.includes("UPDATE ingestion_events SET processed=1"))).toBe(true);
 });

 it("continues mirroring risk-reducing exits after a trader is rejected",async()=>{
  const memory=database({event:event("sell"),traderStatus:"rejected"});
  const result=await processPaperCopySignals({db:memory.db,context:context(),sourceEquity,nowMs:nowSeconds*1000});
  expect(result.filled).toBe(1);
  expect(mocks.executeCopy).toHaveBeenCalledOnce();
  expect(mocks.executeCopy.mock.calls[0]![3].plan).toMatchObject({action:"sell"});
 });

 it("converts a non-base source quote into the configured base quote before proportional sizing",async()=>{
  const sourceEvent={...event("buy"),quoteMint:"SOL",quoteAmount:0.5};
  const memory=database({event:sourceEvent});
  const runtimeContext=context();
  const result=await processPaperCopySignals({db:memory.db,context:runtimeContext,sourceEquity,nowMs:nowSeconds*1000});
  expect(result.filled).toBe(1);
  expect(runtimeContext.quoteConverter.convert).toHaveBeenCalledWith(0.5,"SOL","USDC",nowSeconds-100);
  expect(sourceEquity.resolve).toHaveBeenCalledWith(expect.objectContaining({quoteMint:"USDC"}),nowSeconds);
  expect(mocks.executeCopy).toHaveBeenCalledWith(expect.anything(),expect.anything(),expect.anything(),expect.objectContaining({
   quoteMint:"USDC",plan:expect.objectContaining({action:"buy",requestedNotionalQuote:25,allowedNotionalQuote:25})
  }),expect.anything());
 });
});
