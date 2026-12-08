import { getPortfolioEquity } from "../portfolio/portfolio-equity.js";
import { HeliusDasClient } from "../providers/helius/das-client.js";
import { JupiterPriceClient } from "../providers/jupiter/price-client.js";
import { D1PortfolioSnapshotStore } from "../storage/d1-portfolio-snapshot-store.js";
import type { D1QueryBinding } from "./helius-service.js";

export interface PortfolioSnapshotResult {
 walletAddress:string;quoteMint:string;equityQuote:number;nativeSol:number;
 snapshotAt:number;holdingsCount:number;valuationComplete:true;storage:"inserted"|"existing";
}
export async function snapshotSourceWallet(
 db:D1QueryBinding,walletAddress:string,quoteMint:string,heliusApiKey:string,jupiterApiKey?:string,
 minimumLiquidityUsd=0,now=Date.now()
):Promise<PortfolioSnapshotResult>{
 const das=new HeliusDasClient({apiKey:heliusApiKey});
 const prices=new JupiterPriceClient({...(jupiterApiKey?{apiKey:jupiterApiKey}:{})});
 const snapshot=await getPortfolioEquity(walletAddress,quoteMint,das,prices,minimumLiquidityUsd,now);
 const storage=await new D1PortfolioSnapshotStore(db).save(snapshot);
 return {walletAddress:snapshot.walletAddress,quoteMint:snapshot.quoteMint,equityQuote:snapshot.equityQuote,nativeSol:snapshot.nativeSol,snapshotAt:snapshot.snapshotAt,holdingsCount:snapshot.holdings.length,valuationComplete:true,storage};
}
