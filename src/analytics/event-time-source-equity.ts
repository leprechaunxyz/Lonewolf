import type {D1QueryBinding} from "../worker/helius-service.js";
import {BirdeyeWalletNetWorthClient,type BirdeyeWalletHolding} from "../providers/birdeye/wallet-net-worth-client.js";
import {BirdeyeHistoricalPriceClient} from "../providers/birdeye/historical-price-client.js";
interface CountRow {count:number}
interface IntegrityRow {status:string}
interface SnapshotMetaRow {total_value_usd:number;asset_count:number;holdings_complete:number}
interface HoldingRow {token_mint:string;quantity:number;price_usd_at_checkpoint:number;value_usd:number}
interface PriceRow {price_usd:number}
interface EventEquityRow {event_time:number;checkpoint_at:number;total_value_usd:number;quote_price_usd:number;equity_quote:number;asset_count:number}
export interface EventTimeSourceEquityRequest {walletAddress:string;quoteMint:string;signature:string;blockTime:number;maxCheckpointAgeSeconds:number}
export interface EventTimeSourceEquity {
 walletAddress:string;quoteMint:string;signature:string;eventTime:number;checkpointAt:number;checkpointAgeSeconds:number;
 sourcePortfolioEquityQuote:number;sourcePortfolioEquityUsd:number;quotePriceUsd:number;assetCount:number;
 resolution:"hourly_balances_repriced_at_event";provider:"birdeye";
}
/** Reprices a verified hourly balance snapshot at the exact swap timestamp. Any intervening wallet transaction or missing asset price blocks sizing. */
export class BirdeyeEventTimeEquityResolver {
 constructor(private readonly db:D1QueryBinding,private readonly wallets:BirdeyeWalletNetWorthClient,private readonly prices:BirdeyeHistoricalPriceClient){}
 async resolve(request:EventTimeSourceEquityRequest,nowSeconds=Math.floor(Date.now()/1000)):Promise<EventTimeSourceEquity>{
  const {walletAddress,quoteMint,signature,blockTime,maxCheckpointAgeSeconds}=request;
  if(!walletAddress.trim()||!quoteMint.trim()||!signature.trim())throw new Error("Wallet, quote mint and transaction signature are required");
  if(!Number.isSafeInteger(blockTime)||blockTime<=0||!Number.isSafeInteger(nowSeconds)||nowSeconds<blockTime)throw new RangeError("Event time must be a valid past Unix second");
  if(!Number.isSafeInteger(maxCheckpointAgeSeconds)||maxCheckpointAgeSeconds<1||maxCheckpointAgeSeconds>3600)throw new RangeError("Source-equity checkpoint age must be between 1 and 3600 seconds");
  const checkpointAt=Math.floor(blockTime/3600)*3600,checkpointAgeSeconds=blockTime-checkpointAt;
  if(checkpointAgeSeconds>maxCheckpointAgeSeconds)throw new Error("Hourly source-equity checkpoint exceeds the configured age limit");
  const cached=await this.db.prepare("SELECT event_time,checkpoint_at,total_value_usd,quote_price_usd,equity_quote,asset_count FROM historical_event_time_equity WHERE wallet_address=? AND quote_mint=? AND signature=?")
   .bind(walletAddress,quoteMint,signature).first<EventEquityRow>();
  if(cached){
   if(cached.event_time!==blockTime)throw new Error("Cached source-equity signature has a conflicting event timestamp");
   return toResult(walletAddress,quoteMint,signature,cached.event_time,cached.checkpoint_at,cached.total_value_usd,cached.quote_price_usd,cached.equity_quote,cached.asset_count);
  }
  const integrity=await this.db.prepare("SELECT status FROM wallet_history_integrity WHERE wallet_address=?").bind(walletAddress).first<IntegrityRow>();
  if(integrity?.status!=="complete")throw new Error("Wallet transaction history is not verified complete");
  const checkpoint=await this.db.prepare("SELECT COUNT(*) AS count FROM ingestion_checkpoints WHERE wallet_address=? AND provider='helius' AND window_start<=? AND window_end>=? AND completed=1")
   .bind(walletAddress,checkpointAt,blockTime).first<CountRow>();
  if((checkpoint?.count??0)<1)throw new Error("No completed Helius history checkpoint covers the source-equity interval");
  const intervening=await this.db.prepare("SELECT COUNT(*) AS count FROM ingestion_events WHERE json_extract(payload_json,'$.walletAddress')=? AND CAST(json_extract(payload_json,'$.blockTime') AS INTEGER)>=? AND CAST(json_extract(payload_json,'$.blockTime') AS INTEGER)<=? AND signature<>?")
   .bind(walletAddress,checkpointAt,blockTime,signature).first<CountRow>();
  if((intervening?.count??0)>0)throw new Error("Wallet activity between the balance checkpoint and source swap prevents exact event-time equity reconstruction");
  let meta=await this.db.prepare("SELECT total_value_usd,asset_count,holdings_complete FROM historical_wallet_snapshot_meta WHERE wallet_address=? AND checkpoint_at=?")
   .bind(walletAddress,checkpointAt).first<SnapshotMetaRow>();
  if(!meta){
   const snapshot=await this.wallets.getHourlyNetWorthUsd(walletAddress,blockTime,nowSeconds);
   if(snapshot.checkpointAt!==checkpointAt)throw new Error("Birdeye wallet snapshot checkpoint does not match the requested hour");
   await this.db.prepare("INSERT OR IGNORE INTO historical_wallet_snapshot_meta(wallet_address,checkpoint_at,total_value_usd,asset_count,holdings_complete,provider) VALUES(?,?,?,?,?,'birdeye')")
    .bind(walletAddress,checkpointAt,snapshot.totalValueUsd,snapshot.assetCount,snapshot.holdingsComplete?1:0).run();
   if(snapshot.holdingsComplete){
    for(const holding of snapshot.holdings){
     await this.db.prepare("INSERT OR IGNORE INTO historical_wallet_holdings(wallet_address,checkpoint_at,token_mint,quantity,price_usd_at_checkpoint,value_usd,provider) VALUES(?,?,?,?,?,?,'birdeye')")
      .bind(walletAddress,checkpointAt,holding.mint,holding.quantity,holding.priceUsdAtCheckpoint,holding.valueUsd).run();
    }
   }
   meta=await this.db.prepare("SELECT total_value_usd,asset_count,holdings_complete FROM historical_wallet_snapshot_meta WHERE wallet_address=? AND checkpoint_at=?")
    .bind(walletAddress,checkpointAt).first<SnapshotMetaRow>();
  }
  if(!meta||meta.holdings_complete!==1)throw new Error("Birdeye hourly snapshot does not expose complete mint-level holdings");
  if(!Number.isFinite(meta.total_value_usd)||meta.total_value_usd<=0||meta.asset_count<=0)throw new Error("Birdeye hourly wallet snapshot has no positive portfolio value");
  const holdingRows=await this.db.prepare("SELECT token_mint,quantity,price_usd_at_checkpoint,value_usd FROM historical_wallet_holdings WHERE wallet_address=? AND checkpoint_at=?")
   .bind(walletAddress,checkpointAt).all<HoldingRow>();
  const holdings=holdingRows.results??[];
  if(!holdings.length)throw new Error("Birdeye wallet holdings cache is empty");
  const checkpointValue=holdings.reduce((sum,h)=>sum+h.value_usd,0);
  if(Math.abs(checkpointValue-meta.total_value_usd)>Math.max(0.05,meta.total_value_usd*0.01))throw new Error("Mint-level holdings do not reconcile with Birdeye's total hourly net worth");
  let totalValueUsd=0;
  for(const holding of holdings){
   const price=await this.getPrice(holding.token_mint,blockTime);
   totalValueUsd+=holding.quantity*price;
  }
  const quotePriceUsd=await this.getPrice(quoteMint,blockTime);
  if(!Number.isFinite(totalValueUsd)||totalValueUsd<=0||!Number.isFinite(quotePriceUsd)||quotePriceUsd<=0)throw new Error("Event-time portfolio or quote valuation is invalid");
  const equityQuote=totalValueUsd/quotePriceUsd;
  await this.db.prepare("INSERT OR IGNORE INTO historical_event_time_equity(wallet_address,quote_mint,signature,event_time,checkpoint_at,total_value_usd,quote_price_usd,equity_quote,asset_count,resolution,provider) VALUES(?,?,?,?,?,?,?,?,?,'hourly_balances_repriced_at_event','birdeye')")
   .bind(walletAddress,quoteMint,signature,blockTime,checkpointAt,totalValueUsd,quotePriceUsd,equityQuote,meta.asset_count).run();
  const stored=await this.db.prepare("SELECT event_time,checkpoint_at,total_value_usd,quote_price_usd,equity_quote,asset_count FROM historical_event_time_equity WHERE wallet_address=? AND quote_mint=? AND signature=?")
   .bind(walletAddress,quoteMint,signature).first<EventEquityRow>();
  if(!stored||stored.event_time!==blockTime)throw new Error("Event-time source-equity result could not be durably cached");
  return toResult(walletAddress,quoteMint,signature,stored.event_time,stored.checkpoint_at,stored.total_value_usd,stored.quote_price_usd,stored.equity_quote,stored.asset_count);
 }
 private async getPrice(mint:string,unixTime:number):Promise<number>{
  const cached=await this.db.prepare("SELECT price_usd FROM historical_token_prices WHERE token_mint=? AND unix_time=?").bind(mint,unixTime).first<PriceRow>();
  if(cached&&Number.isFinite(cached.price_usd)&&cached.price_usd>0)return cached.price_usd;
  const price=await this.prices.getHistoricalPriceUsd(mint,unixTime);
  await this.db.prepare("INSERT OR IGNORE INTO historical_token_prices(token_mint,unix_time,price_usd,provider) VALUES(?,?,?,'birdeye')").bind(mint,unixTime,price.priceUsd).run();
  const stored=await this.db.prepare("SELECT price_usd FROM historical_token_prices WHERE token_mint=? AND unix_time=?").bind(mint,unixTime).first<PriceRow>();
  if(!stored||!Number.isFinite(stored.price_usd)||stored.price_usd<=0)throw new Error("Historical token price could not be durably cached");
  return stored.price_usd;
 }
}
function toResult(walletAddress:string,quoteMint:string,signature:string,eventTime:number,checkpointAt:number,totalValueUsd:number,quotePriceUsd:number,equityQuote:number,assetCount:number):EventTimeSourceEquity{
 return {walletAddress,quoteMint,signature,eventTime,checkpointAt,checkpointAgeSeconds:eventTime-checkpointAt,sourcePortfolioEquityQuote:equityQuote,sourcePortfolioEquityUsd:totalValueUsd,quotePriceUsd,assetCount,resolution:"hourly_balances_repriced_at_event",provider:"birdeye"};
}
