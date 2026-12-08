import { BirdeyeWalletNetWorthClient } from "../providers/birdeye/wallet-net-worth-client.js";
import { BirdeyeHistoricalPriceClient } from "../providers/birdeye/historical-price-client.js";
import { convertHistoricalNetWorthToQuote } from "../portfolio/historical-equity.js";
import type { D1QueryBinding } from "./helius-service.js";

export interface HistoricalPortfolioEquityResult {
 walletAddress:string;quoteMint:string;requestedAt:number;checkpointAt:number;
 totalValueUsd:number;quotePriceUsd:number;equityQuote:number;assetCount:number;resolution:"1h";provider:"birdeye";
}
interface StoredHistoricalEquity {
 total_value_usd:number;quote_price_usd:number;equity_quote:number;asset_count:number;
}
/**
 * Reconstructs historical source-wallet equity in the selected quote using
 * Birdeye's hourly USD net-worth checkpoint and the quote mint's historical USD price.
 * Completed checkpoints are immutable and reused to avoid repeated provider charges.
 */
export async function snapshotHistoricalPortfolioEquity(
 db:D1QueryBinding,walletAddress:string,quoteMint:string,birdeyeApiKey:string,unixTime:number,now=Math.floor(Date.now()/1000)
):Promise<HistoricalPortfolioEquityResult>{
 if(!walletAddress.trim()||!quoteMint.trim())throw new Error("Wallet address and quote mint are required");
 if(!Number.isSafeInteger(unixTime)||unixTime<=0)throw new RangeError("unixTime must be a valid Unix second");
 const checkpointAt=Math.floor(unixTime/3600)*3600;
 const cached=await db.prepare("SELECT total_value_usd,quote_price_usd,equity_quote,asset_count FROM historical_portfolio_equity WHERE wallet_address=? AND quote_mint=? AND checkpoint_at=?")
  .bind(walletAddress,quoteMint,checkpointAt).first<StoredHistoricalEquity>();
 if(cached){
  if(!Number.isFinite(cached.total_value_usd)||cached.total_value_usd<0||
    !Number.isFinite(cached.quote_price_usd)||cached.quote_price_usd<=0||
    !Number.isFinite(cached.equity_quote)||cached.equity_quote<=0||
    !Number.isSafeInteger(cached.asset_count)||cached.asset_count<0){
   throw new Error("Cached historical equity checkpoint is corrupt");
  }
  return {walletAddress,quoteMint,requestedAt:unixTime,checkpointAt,totalValueUsd:cached.total_value_usd,
   quotePriceUsd:cached.quote_price_usd,equityQuote:cached.equity_quote,assetCount:cached.asset_count,resolution:"1h",provider:"birdeye"};
 }
 const netWorth=await new BirdeyeWalletNetWorthClient({apiKey:birdeyeApiKey}).getHourlyNetWorthUsd(walletAddress,unixTime,now);
 const quotePrice=await new BirdeyeHistoricalPriceClient({apiKey:birdeyeApiKey}).getHistoricalPriceUsd(quoteMint,netWorth.checkpointAt);
 const equityQuote=convertHistoricalNetWorthToQuote(netWorth.totalValueUsd,quotePrice.priceUsd);
 const result:HistoricalPortfolioEquityResult={walletAddress,quoteMint,requestedAt:unixTime,checkpointAt:netWorth.checkpointAt,totalValueUsd:netWorth.totalValueUsd,quotePriceUsd:quotePrice.priceUsd,equityQuote,assetCount:netWorth.assetCount,resolution:"1h",provider:"birdeye"};
 await db.prepare("INSERT OR IGNORE INTO historical_portfolio_equity(wallet_address,quote_mint,requested_at,checkpoint_at,total_value_usd,quote_price_usd,equity_quote,asset_count,resolution,provider) VALUES(?,?,?,?,?,?,?,?,?,?)")
  .bind(result.walletAddress,result.quoteMint,result.requestedAt,result.checkpointAt,result.totalValueUsd,result.quotePriceUsd,result.equityQuote,result.assetCount,result.resolution,result.provider).run();
 const stored=await db.prepare("SELECT equity_quote,total_value_usd,quote_price_usd,asset_count FROM historical_portfolio_equity WHERE wallet_address=? AND quote_mint=? AND checkpoint_at=?")
  .bind(walletAddress,quoteMint,result.checkpointAt).first<StoredHistoricalEquity>();
 if(!stored||stored.equity_quote!==result.equityQuote||stored.total_value_usd!==result.totalValueUsd||stored.quote_price_usd!==result.quotePriceUsd||stored.asset_count!==result.assetCount)throw new Error("Historical equity checkpoint already exists with different data");
 return result;
}
