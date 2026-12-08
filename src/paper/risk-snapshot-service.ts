import type {PaperPortfolioRiskSnapshot} from "../risk/paper-risk-gate.js";
import {PaperExecutor} from "./paper-executor.js";
import type {PaperRuntime} from "./paper-runtime.js";
import type {JupiterPaperQuoteProvider} from "./jupiter-quote-provider.js";
import type {PaperD1Database,PaperReplayRecord} from "../storage/d1-paper-store.js";
interface PaperPortfolioStateRow {daily_date:string;daily_start_equity_quote:number;peak_equity_quote:number}
interface PositionState {quantity:number;costBasisQuote:number;averageCostQuote:number}
export interface PaperRiskSnapshotRequest {traderAddress:string;tokenMint:string;quoteMint:string;maxQuoteAgeMs:number;simulatedSlippageBps:number;feeBps:number;fixedFeeQuote:number;maxPriceImpactFraction:number}
export interface PaperRiskSnapshotResult {snapshot:PaperPortfolioRiskSnapshot;markPrices:Record<string,number>;asOf:number}
/** Builds portfolio-, token-, trader-, and position-level risk from the durable fill ledger and fresh liquidation-side quotes. */
export async function buildPaperRiskSnapshot(
 runtime:PaperRuntime,db:PaperD1Database,provider:JupiterPaperQuoteProvider,
 request:PaperRiskSnapshotRequest,nowMs=Date.now()
):Promise<PaperRiskSnapshotResult>{
 if(runtime.poisoned)throw new Error("Paper runtime is halted; risk snapshot is unavailable until durable replay succeeds");
 if(!request.traderAddress.trim()||!request.tokenMint.trim()||!request.quoteMint.trim())throw new Error("Risk snapshot identity fields are required");
 if(!Number.isSafeInteger(request.maxQuoteAgeMs)||request.maxQuoteAgeMs<=0)throw new RangeError("maxQuoteAgeMs must be a positive integer");
 if(!Number.isFinite(nowMs)||nowMs<=0)throw new RangeError("nowMs must be a positive timestamp");
 const portfolio=runtime.executor.snapshot();
 const otherCash=Object.entries(portfolio.cashByMint).filter(([mint,balance])=>mint!==request.quoteMint&&Math.abs(balance)>1e-9);
 if(otherCash.length)throw new Error("Paper portfolio contains cash in a non-base quote asset");
 const positions=portfolio.positions.filter(position=>position.quantity>1e-12);
 if(positions.some(position=>position.quoteMint!==request.quoteMint))throw new Error("Paper portfolio contains positions outside the configured base quote");
 const records=await runtime.store.listFilledOrderRequests();
 if(records.length!==portfolio.fills.length)throw new Error("Durable paper fill count does not match the in-memory simulator");
 const replayExecutor=new PaperExecutor(runtime.initialCash);
 for(const record of records){
  const replayed=replayExecutor.execute(record.request,record.traderAddress),persisted=record.fill;
  if(replayed.idempotencyKey!==persisted.idempotency_key||replayed.tokenQuantity!==persisted.token_quantity||
   replayed.executionPriceQuote!==persisted.execution_price_quote||replayed.notionalQuote!==persisted.notional_quote||
   replayed.feeQuote!==persisted.fee_quote||replayed.realizedPnlQuote!==persisted.realized_pnl_quote||replayed.filledAt!==persisted.filled_at){
   throw new Error("Durable paper fill does not match deterministic request replay");
  }
 }
 const replayedPortfolio=replayExecutor.snapshot();
 assertNumericMapsMatch(replayedPortfolio.cashByMint,portfolio.cashByMint,"cash balance");
 assertNumericMapsMatch(replayedPortfolio.realizedPnlByQuoteMint,portfolio.realizedPnlByQuoteMint,"realized PnL");
 const perTrader=new Map<string,PositionState>();
 for(const record of records)applyReplayRecord(perTrader,record,request.quoteMint);
 const executorTraderPositions=new Map(portfolio.traderPositions.map(position=>[position.traderAddress+"|"+position.tokenMint,position]));
 const traderKeys=new Set([...perTrader.keys(),...executorTraderPositions.keys()]);
 for(const key of traderKeys){
  const ledger=perTrader.get(key)??{quantity:0,costBasisQuote:0,averageCostQuote:0};
  const executor=executorTraderPositions.get(key)??{quantity:0,costBasisQuote:0,averageCostQuote:0};
  const tolerance=(a:number,b:number)=>1e-8*Math.max(1,Math.abs(a),Math.abs(b));
  if(Math.abs(ledger.quantity-executor.quantity)>tolerance(ledger.quantity,executor.quantity)||
   Math.abs(ledger.costBasisQuote-executor.costBasisQuote)>tolerance(ledger.costBasisQuote,executor.costBasisQuote)||
   Math.abs(ledger.averageCostQuote-executor.averageCostQuote)>tolerance(ledger.averageCostQuote,executor.averageCostQuote)){
   throw new Error("Paper trader-attributed inventory or cost basis does not reconcile with the durable fill ledger");
  }
 }
 const aggregateByToken=new Map<string,number>();
 for(const [key,position] of perTrader){
  const separator=key.indexOf("|"),tokenMint=key.slice(separator+1);
  aggregateByToken.set(tokenMint,(aggregateByToken.get(tokenMint)??0)+position.quantity);
 }
 const executorByToken=new Map(positions.map(position=>[position.tokenMint,position.quantity]));
 const tokenMints=new Set([...aggregateByToken.keys(),...executorByToken.keys()]);
 for(const mint of tokenMints){
  const ledgerQuantity=aggregateByToken.get(mint)??0,executorQuantity=executorByToken.get(mint)??0;
  if(Math.abs(ledgerQuantity-executorQuantity)>1e-8*Math.max(1,ledgerQuantity,executorQuantity))throw new Error("Paper per-trader position ledger does not reconcile with simulator inventory");
 }
 const markPrices:Record<string,number>={},grossExposureByToken=new Map<string,number>(),netLiquidationByToken=new Map<string,number>();
 const traderCountByToken=new Map<string,number>();
 for(const [key,position] of perTrader)if(position.quantity>1e-12){
  const token=splitPositionKey(key)[1];
  traderCountByToken.set(token,(traderCountByToken.get(token)??0)+1);
 }
 for(const [tokenMint,quantity] of aggregateByToken){
  if(quantity<=1e-12)continue;
  const quote=await provider.getReferencePrice({side:"sell",tokenMint,quoteMint:request.quoteMint,amount:quantity});
  const age=quote.receivedAt-quote.quoteTimestamp;
  if(quote.side!=="sell"||quote.tokenMint!==tokenMint||quote.quoteMint!==request.quoteMint)throw new Error("Paper mark quote identity mismatch");
  if(quote.receivedAt>nowMs+1000)throw new Error("Paper mark quote is from the future");
  if(!Number.isFinite(quote.referencePriceQuotePerToken)||quote.referencePriceQuotePerToken<=0||quote.priceImpactFraction===null)throw new Error("Paper position mark quote is incomplete");
  if(quote.priceImpactFraction>request.maxPriceImpactFraction)throw new Error("Paper position mark price impact exceeds the configured limit");
  if(age<0||age>request.maxQuoteAgeMs)throw new Error("Paper position mark quote is stale");
  const gross=quantity*quote.referencePriceQuotePerToken;
  const executionNotional=gross*(1-request.simulatedSlippageBps/10_000);
  const estimatedFee=executionNotional*request.feeBps/10_000+(traderCountByToken.get(tokenMint)??1)*request.fixedFeeQuote;
  if(!Number.isFinite(executionNotional)||executionNotional<=0||estimatedFee>=executionNotional)throw new Error("Paper position cannot be valued at a positive net liquidation amount");
  markPrices[tokenMint]=quote.referencePriceQuotePerToken;
  grossExposureByToken.set(tokenMint,gross);
  netLiquidationByToken.set(tokenMint,executionNotional-estimatedFee);
 }
 const totalOpenExposureQuote=[...grossExposureByToken.values()].reduce((sum,value)=>sum+value,0);
 const tokenOpenExposureQuote=grossExposureByToken.get(request.tokenMint)??0;
 let traderOpenExposureQuote=0,positionOpenExposureQuote=0;
 for(const [key,position] of perTrader){
  const [traderAddress,tokenMint]=splitPositionKey(key),value=position.quantity*(markPrices[tokenMint]??0);
  if(traderAddress===request.traderAddress)traderOpenExposureQuote+=value;
  if(traderAddress===request.traderAddress&&tokenMint===request.tokenMint)positionOpenExposureQuote=value;
 }
 const cashQuote=portfolio.cashByMint[request.quoteMint]??0,equityQuote=cashQuote+[...netLiquidationByToken.values()].reduce((sum,value)=>sum+value,0);
 const state=await db.prepare("SELECT daily_date,daily_start_equity_quote,peak_equity_quote FROM paper_portfolio_state WHERE quote_mint=?")
  .bind(request.quoteMint).first<PaperPortfolioStateRow>();
 const today=new Date(nowMs).toISOString().slice(0,10);
 const dailyStartEquity=state?.daily_date===today?state.daily_start_equity_quote:equityQuote;
 const peakEquityQuote=Math.max(state?.peak_equity_quote??0,equityQuote);
 const dailyNetPnlQuote=equityQuote-dailyStartEquity;
 await db.prepare("INSERT INTO paper_portfolio_state(quote_mint,daily_date,daily_start_equity_quote,peak_equity_quote,last_equity_quote,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(quote_mint) DO UPDATE SET daily_date=excluded.daily_date,daily_start_equity_quote=excluded.daily_start_equity_quote,peak_equity_quote=MAX(paper_portfolio_state.peak_equity_quote,excluded.peak_equity_quote),last_equity_quote=excluded.last_equity_quote,updated_at=CURRENT_TIMESTAMP")
  .bind(request.quoteMint,today,dailyStartEquity,peakEquityQuote,equityQuote).run();
 return {snapshot:{equityQuote,cashQuote,dailyNetPnlQuote,peakEquityQuote,totalOpenExposureQuote,tokenOpenExposureQuote,traderOpenExposureQuote,positionOpenExposureQuote},markPrices,asOf:nowMs};
}
function assertNumericMapsMatch(expected:Record<string,number>,actual:Record<string,number>,label:string):void{
 const keys=new Set([...Object.keys(expected),...Object.keys(actual)]);
 for(const key of keys){const a=expected[key]??0,b=actual[key]??0;const tolerance=1e-8*Math.max(1,Math.abs(a),Math.abs(b));if(!Number.isFinite(a)||!Number.isFinite(b)||Math.abs(a-b)>tolerance)throw new Error("Paper "+label+" does not reconcile with deterministic durable replay");}
}
function applyReplayRecord(positions:Map<string,PositionState>,record:PaperReplayRecord,quoteMint:string):void{
 if(!record.traderAddress||record.request.quoteMint!==quoteMint)throw new Error("Paper replay contains an unexpected trader or quote asset");
 const key=record.traderAddress+"|"+record.request.tokenMint;
 const current=positions.get(key)??{quantity:0,costBasisQuote:0,averageCostQuote:0};
 if(record.request.side==="buy"){
  const cost=record.fill.notional_quote+record.fill.fee_quote,quantity=current.quantity+record.fill.token_quantity;
  positions.set(key,{quantity,costBasisQuote:current.costBasisQuote+cost,averageCostQuote:(current.costBasisQuote+cost)/quantity});
 }else{
  if(record.fill.token_quantity>current.quantity+1e-9)throw new Error("Paper trader position replay contains an oversell");
  const quantity=Math.max(0,current.quantity-record.fill.token_quantity),costBasisQuote=quantity*current.averageCostQuote;
  positions.set(key,{quantity,costBasisQuote,averageCostQuote:quantity>0?current.averageCostQuote:0});
 }
}
function splitPositionKey(key:string):[string,string]{
 const separator=key.indexOf("|");
 if(separator<1)throw new Error("Invalid paper position key");
 return [key.slice(0,separator),key.slice(separator+1)];
}

/** Periodically marks the whole paper portfolio so daily loss and high-water drawdown do not depend on buy signals arriving. */
export async function refreshPaperPortfolioRiskSnapshot(
 runtime:PaperRuntime,db:PaperD1Database,provider:JupiterPaperQuoteProvider,
 request:Omit<PaperRiskSnapshotRequest,"traderAddress"|"tokenMint">,nowMs=Date.now()
):Promise<PaperRiskSnapshotResult>{
 return buildPaperRiskSnapshot(runtime,db,provider,{
  ...request,traderAddress:"__portfolio_mark__",tokenMint:"__portfolio_mark__"
 },nowMs);
}
