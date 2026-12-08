import {describe,expect,it,vi} from "vitest";
import {getPortfolioEquity,IncompletePortfolioValuationError,WRAPPED_SOL_MINT} from "../src/portfolio/portfolio-equity.js";
import type {HeliusDasClient} from "../src/providers/helius/das-client.js";
import type {JupiterPriceClient} from "../src/providers/jupiter/price-client.js";
const wallet="wallet";
const quote="USDC";
function clients(items:any[],prices:Record<string,{usdPrice:number;liquidity?:number}>,lamports=1_000_000_000){
 const das={getAssetsByOwner:vi.fn().mockResolvedValue({items,nativeBalance:{lamports}})} as unknown as HeliusDasClient;
 const price={getPrices:vi.fn().mockResolvedValue(prices)} as unknown as JupiterPriceClient;
 return {das,price};
}
describe("getPortfolioEquity",()=>{
 it("values all fungible balances and native SOL in the selected quote asset",async()=>{
  const {das,price}=clients([
   {id:quote,interface:"FungibleToken",token_info:{balance:"50000000",decimals:6,symbol:"USDC"}},
   {id:"TOKEN",interface:"FungibleToken",token_info:{balance:"10000000",decimals:6,symbol:"TOK"}}
  ],{USDC:{usdPrice:1,liquidity:1_000_000},TOKEN:{usdPrice:2,liquidity:500_000},[WRAPPED_SOL_MINT]:{usdPrice:100,liquidity:10_000_000}});
  const result=await getPortfolioEquity(wallet,quote,das,price,100,123);
  expect(result.equityQuote).toBeCloseTo(170);
  expect(result.nativeSol).toBe(1);
  expect(result.valuationComplete).toBe(true);
 });
 it("fails closed when a held token cannot be priced",async()=>{
  const {das,price}=clients([{id:"TOKEN",interface:"FungibleToken",token_info:{balance:"1000000",decimals:6}}],{USDC:{usdPrice:1},[WRAPPED_SOL_MINT]:{usdPrice:100}});
  await expect(getPortfolioEquity(wallet,quote,das,price)).rejects.toBeInstanceOf(IncompletePortfolioValuationError);
 });
 it("fails closed when the wallet contains unsupported non-fungible assets",async()=>{
  const {das,price}=clients([{id:"NFT",interface:"ProgrammableNFT"}],{USDC:{usdPrice:1},[WRAPPED_SOL_MINT]:{usdPrice:100}});
  await expect(getPortfolioEquity(wallet,quote,das,price)).rejects.toBeInstanceOf(IncompletePortfolioValuationError);
 });
});
