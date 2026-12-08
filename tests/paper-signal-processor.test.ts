import {beforeEach,describe,expect,it,vi} from "vitest";
const {buildRisk,executeCopy}=vi.hoisted(()=>({buildRisk:vi.fn(),executeCopy:vi.fn()}));
vi.mock("../src/paper/risk-snapshot-service.js",()=>({buildPaperRiskSnapshot:buildRisk}));
vi.mock("../src/paper/copy-execution-service.js",()=>({executePaperCopyPlan:executeCopy}));
import {processPaperCopySignals} from "../src/paper/signal-processor.js";
import type {WalletActivityEvent} from "../src/ingestion/events.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";
import type {PaperRuntimeContext} from "../src/paper/runtime-factory.js";
const nowSeconds=1_700_000_200;
function event(side:"buy"|"sell"="buy"):WalletActivityEvent{
 return {eventId:"signature:0",signature:"signature",slot:100,eventIndex:0,blockTime:1_700_000_100,walletAddress:"trader",classification:"swap_trade",tokenMint:"TOKEN",side,tokenAmount:side==="buy"?2:2,quoteMint:"USDC",quoteAmount:100,feeQuoteAmount:0};
}
function database(options:{event?:WalletActivityEvent;stop?:string;attempt?:any;sourceRows?:any[]}={}){
 const calls:Array<{sql:string;args:unknown[]}>=[];
 const row=options.event??event();
 const db={prepare:(sql:string)=>{
  let args:unknown[]=[];
  return {
   bind(...values:unknown[]){args=values;return this},
   async first<T>():Promise<T|null>{
    if(sql.includes("FROM risk_configuration WHERE key='mode'"))return {value:"paper",enabled:1} as T;
    if(sql.includes("FROM app_settings"))return {value:options.stop??"0"} as T;
    if(sql.includes("FROM paper_signal_attempts"))return (options.attempt??null) as T|null;
    if(sql.includes("FROM paper_fills"))return null;
    if(sql.includes("FROM trader_risk_state"))return {history_complete:1,disqualified:row.side==="sell"?1:0} as T;
    if(sql.includes("FROM wallet_history_integrity"))return null;
    if(sql.includes("FROM position_integrity"))return null;
    if(sql.includes("SELECT trade_id FROM trade_ledger"))return {trade_id:row.eventId} as T;
    return null;
   },
   async all<T>(){
    if(sql.includes("FROM ingestion_events"))return {results:[{event_id:row.eventId,wallet_address:row.walletAddress,slot:row.slot,event_index:row.eventIndex,payload_json:JSON.stringify(row),trader_status:row.side==="sell"?"disqualified":"following",qualification_status:row.side==="sell"?null:"qualified"}] as T[]};
    if(sql.includes("FROM trade_ledger WHERE trader_address"))return {results:(options.sourceRows??[{side:"buy",quantity:10}]) as T[]};
    return {results:[] as T[]};
   },
   async run(){calls.push({sql,args});return {meta:{changes:1}}}
  };
 }} as unknown as D1QueryBinding;
 return {db,calls};
}
function context():PaperRuntimeContext{
 const riskSnapshot={equityQuote:500,cashQuote:500,dailyNetPnlQuote:0,peakEquityQuote:500,totalOpenExposureQuote:0,tokenOpenExposureQuote:0,traderOpenExposureQuote:0,positionOpenExposureQuote:0};
 const riskLimits={maxDailyLossQuote:100,maxPortfolioDrawdownFraction:0.5,maxTotalOpenExposureQuote:1000,maxTokenExposureQuote:500,maxTraderExposureQuote:500,maxPositionExposureQuote:250,minimumOperatingReserveQuote:10};
 const quote={getReferencePrice:vi.fn(async(request:any)=>({side:request.side,tokenMint:request.tokenMint,quoteMint:request.quoteMint,referencePriceQuotePerToken:2,quoteTimestamp:nowSeconds*1000-100,receivedAt:nowSeconds*1000,priceImpactFraction:0.01,provider:"jupiter"}))};
 const runtime:any={store:{listFilledOrderRequests:vi.fn().mockResolvedValue([{traderAddress:"trader",request:{side:"buy",tokenMint:"TOKEN",quoteMint:"USDC"},fill:{token_quantity:5}}])},poisoned:false};
 return {runtime,configuration:{quoteMint:"USDC",initialCash:{USDC:500},execution:{maxQuoteAgeMs:5000,simulatedSlippageBps:50,feeBps:10,fixedFeeQuote:0.001,maxPriceImpactFraction:0.05},riskLimits,sourceEquityMaxCheckpointAgeSeconds:3600,tokenSafetyPolicy:{} as any},quotes:quote as any,tokenSafety:{evaluate:vi.fn()} as any};
}
const sourceEquity={resolve:vi.fn().mockResolvedValue({equityQuote:1000,checkpointAt:1_700_000_000})} as any;
beforeEach(()=>{
 buildRisk.mockReset();executeCopy.mockReset();sourceEquity.resolve.mockReset();
 buildRisk.mockResolvedValue({snapshot:{equityQuote:500,cashQuote:500,dailyNetPnlQuote:0,peakEquityQuote:500,totalOpenExposureQuote:0,tokenOpenExposureQuote:0,traderOpenExposureQuote:0,positionOpenExposureQuote:0}});
 executeCopy.mockResolvedValue({status:"filled",fill:{idempotencyKey:"paper",mode:"paper"},quote:{}});
 sourceEquity.resolve.mockResolvedValue({equityQuote:1000,checkpointAt:1_700_000_000});
});
describe("paper source signal processor",()=>{
 it("mirrors a proportional buy only after source equity and portfolio-risk checks",async()=>{
  const memory=database(),ctx=context();
  const result=await processPaperCopySignals({db:memory.db,context:ctx,sourceEquity,nowMs:nowSeconds*1000,maxEvents:10});
  expect(result).toMatchObject({enabled:true,scanned:1,filled:1,skipped:0,retried:0});
  expect(sourceEquity.resolve).toHaveBeenCalledWith({walletAddress:"trader",quoteMint:"USDC",signature:"signature",eventTime:1_700_000_100,maxCheckpointAgeSeconds:3600},nowSeconds);
  expect(executeCopy).toHaveBeenCalledOnce();
  const input=executeCopy.mock.calls[0]![3];
  expect(input.plan).toMatchObject({action:"buy",requestedNotionalQuote:50});
  expect(input.riskSnapshot.equityQuote).toBe(500);
  expect(memory.calls.some(c=>c.sql.includes("UPDATE ingestion_events SET processed=1"))).toBe(true);
 });
 it("skips buy signals while the global stop is engaged without spending provider calls",async()=>{
  const memory=database({stop:"1"}),ctx=context();
  const result=await processPaperCopySignals({db:memory.db,context:ctx,sourceEquity,nowMs:nowSeconds*1000});
  expect(result.skipped).toBe(1);
  expect(sourceEquity.resolve).not.toHaveBeenCalled();
  expect(buildRisk).not.toHaveBeenCalled();
  expect(executeCopy).not.toHaveBeenCalled();
 });
 it("continues mirroring a disqualified trader's risk-reducing partial sell",async()=>{
  const memory=database({event:event("sell")}),ctx=context();
  const result=await processPaperCopySignals({db:memory.db,context:ctx,sourceEquity,nowMs:nowSeconds*1000});
  expect(result.filled).toBe(1);
  expect(sourceEquity.resolve).not.toHaveBeenCalled();
  expect(buildRisk).not.toHaveBeenCalled();
  expect(executeCopy).toHaveBeenCalledOnce();
  expect(executeCopy.mock.calls[0]![3].plan).toMatchObject({action:"sell",tokenQuantity:1,sourceExitFraction:0.2});
 });
 it("retries transient historical-equity failures with backoff and leaves the event unprocessed",async()=>{
  const memory=database(),ctx=context();
  sourceEquity.resolve.mockRejectedValue(new Error("Birdeye temporarily unavailable"));
  const result=await processPaperCopySignals({db:memory.db,context:ctx,sourceEquity,nowMs:nowSeconds*1000});
  expect(result.retried).toBe(1);
  expect(result.errors[0]?.error).toContain("temporarily unavailable");
  expect(memory.calls.some(c=>c.sql.includes("UPDATE ingestion_events SET processed=1"))).toBe(false);
  expect(memory.calls.some(c=>c.sql.includes("INSERT INTO paper_signal_attempts")&&c.args[3]==="retry")).toBe(true);
 });
});
