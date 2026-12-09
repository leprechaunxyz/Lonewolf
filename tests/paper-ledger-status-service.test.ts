import {describe,expect,it} from "vitest";
import {getPaperLedgerStatus} from "../src/paper/ledger-status-service.js";
import {PaperExecutor,type PaperOrderRequest} from "../src/paper/paper-executor.js";
import type {PaperD1Database,PaperReplayRecord} from "../src/storage/d1-paper-store.js";
const buy:PaperOrderRequest={idempotencyKey:"buy-1",side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",tokenQuantity:2,referencePriceQuote:10,quoteTimestamp:1000,now:1000,maxQuoteAgeMs:1000,simulatedSlippageBps:0,feeQuote:0.1};
const sell:PaperOrderRequest={...buy,idempotencyKey:"sell-1",side:"sell",tokenQuantity:1,referencePriceQuote:12,now:1100,feeQuote:0.1};
function replayRecords():PaperReplayRecord[]{
 const executor=new PaperExecutor({USDC:100});
 const fills=[executor.execute(buy,"trader"),executor.execute(sell,"trader")];
 return [buy,sell].map((request,i)=>{const fill=fills[i]!;return {traderAddress:"trader",request,fill:{
  idempotency_key:fill.idempotencyKey,token_quantity:fill.tokenQuantity,execution_price_quote:fill.executionPriceQuote,
  notional_quote:fill.notionalQuote,fee_quote:fill.feeQuote,realized_pnl_quote:fill.realizedPnlQuote,filled_at:fill.filledAt
 }}});
}
function database(options:{baseline?:any;records?:PaperReplayRecord[];fillCount?:number;planned?:number;state?:any}={}){
 const records=options.records??[],baseline=Object.prototype.hasOwnProperty.call(options,"baseline")?options.baseline:{quote_mint:"USDC",initial_capital_quote:100};
 return {prepare:(sql:string)=>{
  const statement:any={
   bind(){return statement},
   async first(){if(sql.includes("paper_runtime_baseline"))return baseline;if(sql.includes("paper_portfolio_state"))return options.state??null;if(sql.includes("paper_fills"))return {count:options.fillCount??records.length};if(sql.includes("paper_orders"))return {count:options.planned??0};return null;},
   async all(){if(sql.includes("FROM paper_orders o JOIN paper_fills"))return {results:records.map(r=>({trader_address:r.traderAddress,order_token_mint:r.request.tokenMint,order_quote_mint:r.request.quoteMint,order_side:r.request.side,requested_quantity:r.request.tokenQuantity,request_json:JSON.stringify(r.request),...r.fill}))};return {results:[]};},
   async run(){return {meta:{changes:0}}}
  };return statement;
 }} as unknown as PaperD1Database;
}
describe("paper ledger status",()=>{
 it("reports an empty uninitialized paper ledger without inventing capital",async()=>{
  const status=await getPaperLedgerStatus(database({baseline:null,records:[],fillCount:0}));
  expect(status).toMatchObject({configured:false,quoteMint:null,initialCapitalQuote:null,fillCount:0,cashQuote:null,integrity:"ok"});
 });
 it("reconstructs cash, trader inventory, realized PnL and fees from immutable fills",async()=>{
  const records=replayRecords();
  const status=await getPaperLedgerStatus(database({baseline:{quote_mint:"USDC",initial_capital_quote:100},records,planned:1}));
  expect(status).toMatchObject({configured:true,quoteMint:"USDC",initialCapitalQuote:100,fillCount:2,plannedOrders:1,lastFillAt:1100});
  expect(status.cashQuote).toBeCloseTo(91.8);
  expect(status.realizedPnlQuote).toBeCloseTo(1.85);
  expect(status.feesQuote).toBeCloseTo(0.2);
  expect(status.openPositions).toHaveLength(1);
  expect(status.openPositions[0]).toMatchObject({traderAddress:"trader",tokenMint:"TOKEN",quantity:1});
 });
 it("fails closed when fill rows cannot be replayed exactly",async()=>{
  const records=replayRecords();records[0]!.fill.notional_quote+=1;
  await expect(getPaperLedgerStatus(database({records}))).rejects.toThrow("deterministic replay verification");
 });
 it("fails closed when fills exist without the frozen baseline",async()=>{
  await expect(getPaperLedgerStatus(database({baseline:null,records:replayRecords(),fillCount:2}))).rejects.toThrow("baseline is missing");
 });

 it("reports the most recent liquidation mark and daily net PnL",async()=>{
  const status=await getPaperLedgerStatus(database({state:{daily_date:"2026-12-08",daily_start_equity_quote:100,peak_equity_quote:115,last_equity_quote:112,updated_at:"2026-12-08 12:00:00"}}));
  expect(status).toMatchObject({lastEquityQuote:112,dailyNetPnlQuote:12,netPnlQuote:12,unrealizedPnlQuote:12,peakEquityQuote:115,dailyDate:"2026-12-08",riskMarkUpdatedAt:"2026-12-08 12:00:00"});
 });
});
