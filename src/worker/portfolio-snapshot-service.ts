import { getPortfolioEquity } from "../portfolio/portfolio-equity.js";
import { HeliusDasClient } from "../providers/helius/das-client.js";
import { JupiterPriceClient } from "../providers/jupiter/price-client.js";
import type { D1QueryBinding } from "./helius-service.js";

export interface PortfolioSnapshotResult {
 walletAddress:string;quoteMint:string;equityQuote:number;nativeSol:number;
 snapshotAt:number;holdingsCount:number;valuationComplete:true;
}
export async function snapshotSourceWallet(
 db:D1QueryBinding,walletAddress:string,quoteMint:string,heliusApiKey:string,jupiterApiKey?:string,
 minimumLiquidityUsd=0,now=Date.now()
):Promise<PortfolioSnapshotResult>{
 const das=new HeliusDasClient({apiKey:heliusApiKey});
 const prices=new JupiterPriceClient({...(jupiterApiKey?{apiKey:jupiterApiKey}:{})});
 const snapshot=await getPortfolioEquity(walletAddress,quoteMint,das,prices,minimumLiquidityUsd,now);
 await db.prepare("INSERT OR REPLACE INTO trader_portfolio_snapshots(wallet_address,quote_mint,snapshot_at,equity_quote,native_sol,holdings_json,valuation_complete) VALUES(?,?,?,?,?,?,1)")
  .bind(snapshot.walletAddress,snapshot.quoteMint,Math.floor(snapshot.snapshotAt/1000),snapshot.equityQuote,snapshot.nativeSol,JSON.stringify(snapshot.holdings)).run();
 return {walletAddress:snapshot.walletAddress,quoteMint:snapshot.quoteMint,equityQuote:snapshot.equityQuote,nativeSol:snapshot.nativeSol,snapshotAt:snapshot.snapshotAt,holdingsCount:snapshot.holdings.length,valuationComplete:true};
}
