import {BirdeyeWalletNetWorthClient,type BirdeyeWalletNetWorthSnapshot} from "../providers/birdeye/wallet-net-worth-client.js";
import {BirdeyeHistoricalPriceClient,type BirdeyeHistoricalPrice} from "../providers/birdeye/historical-price-client.js";
import type {D1QueryBinding} from "../worker/helius-service.js";
interface CachedEventEquity {event_time:number;checkpoint_at:number;total_value_usd:number;quote_price_usd:number;equity_quote:number;asset_count:number}
interface CachedPrice {price_usd:number}
interface SnapshotMeta {total_value_usd:number;asset_count:number;holdings_complete:number}
interface SnapshotHolding {token_mint:string;quantity:number;price_usd_at_checkpoint:number;value_usd:number}
export interface EventTimeSourceEquityRequest {walletAddress:string;quoteMint:string;signature:string;eventTime:number;maxCheckpointAgeSeconds:number}
export interface EventTimeSourceEquityResult {walletAddress:string;quoteMint:string;signature:string;eventTime:number;checkpointAt:number;checkpointAgeSeconds:number;totalValueUsd:number;quotePriceUsd:number;equityQuote:number;assetCount:number;resolution:"hourly_balances_repriced_at_event";provider:"birdeye"}
interface NetWorthReader {getHourlyNetWorthUsd(wallet:string,time:number,now?:number):Promise<BirdeyeWalletNetWorthSnapshot>}
interface HistoricalPriceReader {getHistoricalPriceUsd(mint:string,time:number):Promise<BirdeyeHistoricalPrice>}
export class BirdeyeEventTimeSourceEquityService {
 constructor(private readonly db:D1QueryBinding,private readonly netWorth:NetWorthReader,private readonly prices:HistoricalPriceReader){}
 static fromApiKey(db:D1QueryBinding,apiKey:string):BirdeyeEventTimeSourceEquityService{
  if(!apiKey.trim())throw new Error("Birdeye API key is required");
  return new BirdeyeEventTimeSourceEquityService(db,new BirdeyeWalletNetWorthClient({apiKey}),new BirdeyeHistoricalPriceClient({apiKey}));
 }
 async resolve(request:EventTimeSourceEquityRequest,now=Math.floor(Date.now()/1000)):Promise<EventTimeSourceEquityResult>{
  if(!request.walletAddress.trim()||!request.quoteMint.trim()||!request.signature.trim())throw new Error("Wallet, quote mint and source signature are required");
  if(!Number.isSafeInteger(request.eventTime)||request.eventTime<=0||!Number.isSafeInteger(request.maxCheckpointAgeSeconds)||request.maxCheckpointAgeSeconds<1)throw new RangeError("Event time and checkpoint age must be valid positive integers");
  const checkpointAt=Math.floor(request.eventTime/3600)*3600,checkpointAgeSeconds=request.eventTime-checkpointAt;
  if(checkpointAgeSeconds>request.maxCheckpointAgeSeconds)throw new Error("Hourly source-equity checkpoint exceeds the configured maximum age");
  const cached=await this.db.prepare("SELECT event_time,checkpoint_at,total_value_usd,quote_price_usd,equity_quote,asset_count FROM historical_event_time_equity WHERE wallet_address=? AND quote_mint=? AND signature=?")
   .bind(request.walletAddress,request.quoteMint,request.signature).first<CachedEventEquity>();
  if(cached){
   if(cached.event_time!==request.eventTime||cached.checkpoint_at!==checkpointAt||!Number.isFinite(cached.total_value_usd)||cached.total_value_usd<=0||!Number.isFinite(cached.quote_price_usd)||cached.quote_price_usd<=0||!Number.isFinite(cached.equity_quote)||cached.equity_quote<=0||!Number.isSafeInteger(cached.asset_count)||cached.asset_count<1)throw new Error("Cached event-time source equity is corrupt or conflicts with this source event");
   return resultFrom(request,cached,checkpointAgeSeconds);
  }
  const snapshot=await this.netWorth.getHourlyNetWorthUsd(request.walletAddress,request.eventTime,now);
  if(snapshot.checkpointAt!==checkpointAt)throw new Error("Birdeye returned an unexpected hourly source-equity checkpoint");
  if(!snapshot.holdingsComplete)throw new Error("Historical source-wallet inventory is incomplete; event-time equity cannot be trusted");
  const uniqueAssetCount=snapshot.holdings.length;
  const meta=await this.db.prepare("SELECT total_value_usd,asset_count,holdings_complete FROM historical_wallet_snapshot_meta WHERE wallet_address=? AND checkpoint_at=?")
   .bind(request.walletAddress,checkpointAt).first<SnapshotMeta>();
  if(meta){
   if(meta.total_value_usd!==snapshot.totalValueUsd||meta.asset_count!==uniqueAssetCount||meta.holdings_complete!==1)throw new Error("Stored hourly source-wallet snapshot conflicts with provider inventory");
  }else{
   await this.db.prepare("INSERT OR IGNORE INTO historical_wallet_snapshot_meta(wallet_address,checkpoint_at,total_value_usd,asset_count,holdings_complete,provider) VALUES(?,?,?,?,1,'birdeye')")
    .bind(request.walletAddress,checkpointAt,snapshot.totalValueUsd,uniqueAssetCount).run();
   const insertedMeta=await this.db.prepare("SELECT total_value_usd,asset_count,holdings_complete FROM historical_wallet_snapshot_meta WHERE wallet_address=? AND checkpoint_at=?").bind(request.walletAddress,checkpointAt).first<SnapshotMeta>();
   if(!insertedMeta||insertedMeta.total_value_usd!==snapshot.totalValueUsd||insertedMeta.asset_count!==uniqueAssetCount||insertedMeta.holdings_complete!==1)throw new Error("Hourly source-wallet snapshot metadata conflicts with immutable data");
  }
  for(const holding of snapshot.holdings){
   const stored=await this.db.prepare("SELECT token_mint,quantity,price_usd_at_checkpoint,value_usd FROM historical_wallet_holdings WHERE wallet_address=? AND checkpoint_at=? AND token_mint=?")
    .bind(request.walletAddress,checkpointAt,holding.mint).first<SnapshotHolding>();
   if(stored){
    if(stored.quantity!==holding.quantity||stored.price_usd_at_checkpoint!==holding.priceUsdAtCheckpoint||stored.value_usd!==holding.valueUsd)throw new Error("Stored hourly wallet holding conflicts with provider inventory");
   }else{
    await this.db.prepare("INSERT OR IGNORE INTO historical_wallet_holdings(wallet_address,checkpoint_at,token_mint,quantity,price_usd_at_checkpoint,value_usd,provider) VALUES(?,?,?,?,?,?,'birdeye')")
     .bind(request.walletAddress,checkpointAt,holding.mint,holding.quantity,holding.priceUsdAtCheckpoint,holding.valueUsd).run();
    const insertedHolding=await this.db.prepare("SELECT token_mint,quantity,price_usd_at_checkpoint,value_usd FROM historical_wallet_holdings WHERE wallet_address=? AND checkpoint_at=? AND token_mint=?").bind(request.walletAddress,checkpointAt,holding.mint).first<SnapshotHolding>();
    if(!insertedHolding||insertedHolding.quantity!==holding.quantity||insertedHolding.price_usd_at_checkpoint!==holding.priceUsdAtCheckpoint||insertedHolding.value_usd!==holding.valueUsd)throw new Error("Hourly source-wallet holding conflicts with immutable data");
   }
  }
  const quotePriceUsd=await this.getHistoricalPrice(request.quoteMint,request.eventTime);
  let totalValueUsd=0;
  for(const holding of snapshot.holdings){
   const price=holding.mint===request.quoteMint?quotePriceUsd:await this.getHistoricalPrice(holding.mint,request.eventTime);
   const value=holding.quantity*price;
   if(!Number.isFinite(value)||value<0)throw new Error("Historical holding value is invalid at source trade time");
   totalValueUsd+=value;
  }
  if(!Number.isFinite(totalValueUsd)||totalValueUsd<=0)throw new Error("Historical source-wallet equity is not positive");
  const equityQuote=totalValueUsd/quotePriceUsd;
  if(!Number.isFinite(equityQuote)||equityQuote<=0)throw new Error("Historical source-wallet quote equity is invalid");
  await this.db.prepare("INSERT OR IGNORE INTO historical_event_time_equity(wallet_address,quote_mint,signature,event_time,checkpoint_at,total_value_usd,quote_price_usd,equity_quote,asset_count,resolution,provider) VALUES(?,?,?,?,?,?,?,?,?,'hourly_balances_repriced_at_event','birdeye')")
   .bind(request.walletAddress,request.quoteMint,request.signature,request.eventTime,checkpointAt,totalValueUsd,quotePriceUsd,equityQuote,uniqueAssetCount).run();
  const saved=await this.db.prepare("SELECT event_time,checkpoint_at,total_value_usd,quote_price_usd,equity_quote,asset_count FROM historical_event_time_equity WHERE wallet_address=? AND quote_mint=? AND signature=?")
   .bind(request.walletAddress,request.quoteMint,request.signature).first<CachedEventEquity>();
  if(!saved||saved.event_time!==request.eventTime||saved.checkpoint_at!==checkpointAt||saved.total_value_usd!==totalValueUsd||saved.quote_price_usd!==quotePriceUsd||saved.equity_quote!==equityQuote||saved.asset_count!==uniqueAssetCount)throw new Error("Event-time source-equity record conflicts with existing immutable data");
  return resultFrom(request,saved,checkpointAgeSeconds);
 }
 private async getHistoricalPrice(mint:string,eventTime:number):Promise<number>{
  const cached=await this.db.prepare("SELECT price_usd FROM historical_token_prices WHERE token_mint=? AND unix_time=?")
   .bind(mint,eventTime).first<CachedPrice>();
  if(cached){if(!Number.isFinite(cached.price_usd)||cached.price_usd<=0)throw new Error("Cached historical token price is corrupt");return cached.price_usd;}
  const quote=await this.prices.getHistoricalPriceUsd(mint,eventTime);
  if(quote.mint!==mint||quote.requestedAt!==eventTime||!Number.isFinite(quote.priceUsd)||quote.priceUsd<=0)throw new Error("Birdeye historical token price identity or value is invalid");
  await this.db.prepare("INSERT OR IGNORE INTO historical_token_prices(token_mint,unix_time,price_usd,provider) VALUES(?,?,?,'birdeye')")
   .bind(mint,eventTime,quote.priceUsd).run();
  const saved=await this.db.prepare("SELECT price_usd FROM historical_token_prices WHERE token_mint=? AND unix_time=?").bind(mint,eventTime).first<CachedPrice>();
  if(!saved||saved.price_usd!==quote.priceUsd)throw new Error("Historical token price conflicts with immutable cached data");
  return saved.price_usd;
 }
}
function resultFrom(request:EventTimeSourceEquityRequest,row:CachedEventEquity,age:number):EventTimeSourceEquityResult{
 return {walletAddress:request.walletAddress,quoteMint:request.quoteMint,signature:request.signature,eventTime:request.eventTime,
  checkpointAt:row.checkpoint_at,checkpointAgeSeconds:age,totalValueUsd:row.total_value_usd,quotePriceUsd:row.quote_price_usd,
  equityQuote:row.equity_quote,assetCount:row.asset_count,resolution:"hourly_balances_repriced_at_event",provider:"birdeye"};
}
