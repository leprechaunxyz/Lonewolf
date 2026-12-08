import { BirdeyeWalletNetWorthClient } from "../providers/birdeye/wallet-net-worth-client.js";
import { BirdeyeHistoricalPriceClient } from "../providers/birdeye/historical-price-client.js";
import type { D1QueryBinding } from "./helius-service.js";

export interface HistoricalPortfolioEquityResult {
 walletAddress:string;quoteMint:string;requestedAt:number;checkpointAt:number;
 totalValueUsd:number;quotePriceUsd:number;equityQuote:number;assetCount:number;resolution:"1h";provider:"birdeye";
}
/**
 * Reconstructs historical source-wallet equity in the selected quote using
 * Birdeye's hourly USD net-worth checkpoint and the quote mint's historical USD price.
 */
export async function snapshotHistoricalPortfolioEquity(
 db:D1QueryBinding,walletAddress:string,quoteMint:string,birdeyeApiKey:string,unixTime:number,now=Math.floor(Date.now()/1000)
):Promise<HistoricalPortfolioEquityResult>{
 const netWorth=await new BirdeyeWalletNetWorthClient({apiKey:birdeyeApiKey}).getHourlyNetWorthUsd(walletAddress,unixTime,now);
 const quotePrice=await new BirdeyeHistoricalPriceClient({apiKey:birdeyeApiKey}).getHistoricalPriceUsd(quoteMint,netWorth.checkpointAt);
 const equityQuote=netWorth.totalValueUsd/quotePrice.priceUsd;
 if(!Number.isFinite(equityQuote)||equityQuote<=0)throw new Error("Historical quote-denominated wallet equity is invalid");
 const result:HistoricalPortfolioEquityResult={walletAddress,quoteMint,requestedAt:unixTime,checkpointAt:netWorth.checkpointAt,totalValueUsd:netWorth.totalValueUsd,quotePriceUsd:quotePrice.priceUsd,equityQuote,assetCount:netWorth.assetCount,resolution:"1h",provider:"birdeye"};
 await db.prepare("INSERT OR IGNORE INTO historical_portfolio_equity(wallet_address,quote_mint,requested_at,checkpoint_at,total_value_usd,quote_price_usd,equity_quote,asset_count,resolution,provider) VALUES(?,?,?,?,?,?,?,?,?,?)")
  .bind(result.walletAddress,result.quoteMint,result.requestedAt,result.checkpointAt,result.totalValueUsd,result.quotePriceUsd,result.equityQuote,result.assetCount,result.resolution,result.provider).run();
 const stored=await db.prepare("SELECT equity_quote,total_value_usd,quote_price_usd,asset_count FROM historical_portfolio_equity WHERE wallet_address=? AND quote_mint=? AND checkpoint_at=?")
  .bind(walletAddress,quoteMint,result.checkpointAt).first<{equity_quote:number;total_value_usd:number;quote_price_usd:number;asset_count:number}>();
 if(!stored||stored.equity_quote!==result.equityQuote||stored.total_value_usd!==result.totalValueUsd||stored.quote_price_usd!==result.quotePriceUsd||stored.asset_count!==result.assetCount)throw new Error("Historical equity checkpoint already exists with different data");
 return result;
}
