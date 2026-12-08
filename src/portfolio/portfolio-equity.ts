import { JupiterPriceClient } from "../providers/jupiter/price-client.js";
import { HeliusDasClient } from "../providers/helius/das-client.js";

export const WRAPPED_SOL_MINT="So11111111111111111111111111111111111111112";
export class IncompletePortfolioValuationError extends Error {
 constructor(message:string){super(message);this.name="IncompletePortfolioValuationError";}
}
export interface PortfolioHolding {mint:string;symbol?:string;amount:number;valueQuote:number;priceUsd:number}
export interface PortfolioEquitySnapshot {
 walletAddress:string;quoteMint:string;equityQuote:number;holdings:PortfolioHolding[];
 nativeSol:number;snapshotAt:number;valuationComplete:true;
}

/**
 * Current owner inventory valuation for proportional copy sizing. Any non-fungible,
 * unpriced, or insufficiently liquid holding fails closed rather than understating
 * source portfolio equity and oversizing the copied position.
 */
export async function getPortfolioEquity(
 walletAddress:string,
 quoteMint:string,
 das:HeliusDasClient,
 prices:JupiterPriceClient,
 minimumLiquidityUsd=0,
 now=Date.now()
):Promise<PortfolioEquitySnapshot>{
 if(!walletAddress.trim()||!quoteMint.trim())throw new Error("Wallet and quote mint are required");
 if(!Number.isFinite(minimumLiquidityUsd)||minimumLiquidityUsd<0)throw new RangeError("minimumLiquidityUsd must be non-negative");
 const inventory=await das.getAssetsByOwner(walletAddress);
 const fungibles:Array<{mint:string;amount:number;symbol?:string}>=[];
 for(const asset of inventory.items){
  if(asset.interface!=="FungibleToken"||!asset.token_info)throw new IncompletePortfolioValuationError("Wallet contains an asset without a supported fungible balance: "+asset.id);
  const decimals=asset.token_info.decimals,balance=Number(asset.token_info.balance);
  if(!Number.isInteger(decimals)||decimals<0||decimals>18||!Number.isFinite(balance)||balance<0)throw new IncompletePortfolioValuationError("Invalid token balance metadata for "+asset.id);
  const amount=balance/10**decimals;
  if(amount>0)fungibles.push({mint:asset.id,amount,...(asset.token_info.symbol?{symbol:asset.token_info.symbol}:{})});
 }
 const nativeLamports=Number(inventory.nativeBalance?.lamports??0);
 if(!Number.isFinite(nativeLamports)||nativeLamports<0)throw new IncompletePortfolioValuationError("Invalid native SOL balance");
 const nativeSol=nativeLamports/1_000_000_000;
 const mints=[...new Set([...fungibles.map(x=>x.mint),quoteMint,...(nativeSol>0?[WRAPPED_SOL_MINT]:[])])];
 const priceMap:Record<string,{usdPrice:number;liquidity?:number}>={};
 for(let i=0;i<mints.length;i+=50)Object.assign(priceMap,await prices.getPrices(mints.slice(i,i+50)));
 const quotePrice=priceMap[quoteMint]?.usdPrice;
 if(!quotePrice||!Number.isFinite(quotePrice)||quotePrice<=0)throw new IncompletePortfolioValuationError("Base quote asset has no current USD price");
 const holdings:PortfolioHolding[]=[];
 let equityQuote=0;
 for(const token of fungibles){
  let valueQuote:number,priceUsd:number;
  if(token.mint===quoteMint){valueQuote=token.amount;priceUsd=quotePrice;}
  else{
   const price=priceMap[token.mint];
   if(!price||!Number.isFinite(price.usdPrice)||price.usdPrice<=0)throw new IncompletePortfolioValuationError("Missing current price for held token "+token.mint);
   if(minimumLiquidityUsd>0&&(price.liquidity===undefined||price.liquidity<minimumLiquidityUsd))throw new IncompletePortfolioValuationError("Held token is below the configured liquidity floor or has no liquidity data: "+token.mint);
   priceUsd=price.usdPrice;valueQuote=token.amount*priceUsd/quotePrice;
  }
  holdings.push({mint:token.mint,...(token.symbol?{symbol:token.symbol}:{}),amount:token.amount,valueQuote,priceUsd});
  equityQuote+=valueQuote;
 }
 if(nativeSol>0){
  if(quoteMint===WRAPPED_SOL_MINT)equityQuote+=nativeSol;
  else{
   const solPrice=priceMap[WRAPPED_SOL_MINT]?.usdPrice;
   if(!solPrice||!Number.isFinite(solPrice)||solPrice<=0)throw new IncompletePortfolioValuationError("Missing current SOL price for native balance");
   const solLiquidity=priceMap[WRAPPED_SOL_MINT]?.liquidity;
   if(minimumLiquidityUsd>0&&(solLiquidity===undefined||solLiquidity<minimumLiquidityUsd))throw new IncompletePortfolioValuationError("SOL is below the configured liquidity floor or has no liquidity data");
   const valueQuote=nativeSol*solPrice/quotePrice;
   holdings.push({mint:WRAPPED_SOL_MINT,symbol:"SOL",amount:nativeSol,valueQuote,priceUsd:solPrice});
   equityQuote+=valueQuote;
  }
 }
 if(!Number.isFinite(equityQuote)||equityQuote<=0)throw new IncompletePortfolioValuationError("Wallet has no positively valued portfolio equity");
 return {walletAddress,quoteMint,equityQuote,holdings,nativeSol,snapshotAt:now,valuationComplete:true};
}
