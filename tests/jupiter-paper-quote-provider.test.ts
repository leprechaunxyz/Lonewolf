import {describe,expect,it,vi} from "vitest";
import {JupiterPaperQuoteProvider} from "../src/paper/jupiter-quote-provider.js";
import type {JupiterTokenClient} from "../src/providers/jupiter/token-client.js";
import type {JupiterSwapQuoteClient} from "../src/providers/jupiter/swap-quote-client.js";
describe("Jupiter paper quote provider",()=>{
 it("prices a buy from quote input and token output base units",async()=>{
  const {provider,quotes}=providerFor("buy",{inAmount:"1000000",outAmount:"5000000",priceImpactPct:"0.01"});
  const result=await provider.getReferencePrice({side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",amount:1});
  expect(result.referencePriceQuotePerToken).toBeCloseTo(0.2);
  expect(result.priceImpactFraction).toBe(0.01);
  expect(quotes.getQuote).toHaveBeenCalledWith({inputMint:"USDC",outputMint:"TOKEN",amount:"1000000"});
  expect(result.receivedAt).toBeGreaterThanOrEqual(result.quoteTimestamp);
 });
 it("prices a sell from token input and quote output base units",async()=>{
  const {provider,quotes}=providerFor("sell",{inAmount:"2000000",outAmount:"6000000"});
  const result=await provider.getReferencePrice({side:"sell",tokenMint:"TOKEN",quoteMint:"USDC",amount:2});
  expect(result.referencePriceQuotePerToken).toBe(3);
  expect(quotes.getQuote).toHaveBeenCalledWith({inputMint:"TOKEN",outputMint:"USDC",amount:"2000000"});
 });
 it("rejects missing token metadata, invalid quote amounts, and invalid quote outputs",async()=>{
  const missing={getTokenByMint:vi.fn().mockResolvedValue(null)} as unknown as JupiterTokenClient;
  const quoteClient={getQuote:vi.fn()} as unknown as JupiterSwapQuoteClient;
  await expect(new JupiterPaperQuoteProvider(missing,quoteClient).getReferencePrice({side:"buy",tokenMint:"T",quoteMint:"Q",amount:1})).rejects.toThrow("metadata");
  const {provider:invalidAmount}=providerFor("buy",{inAmount:"1",outAmount:"1"});
  await expect(invalidAmount.getReferencePrice({side:"buy",tokenMint:"T",quoteMint:"Q",amount:0})).rejects.toThrow("positive");
  const {provider:invalidOutput}=providerFor("buy",{inAmount:"1",outAmount:"0"});
  await expect(invalidOutput.getReferencePrice({side:"buy",tokenMint:"T",quoteMint:"Q",amount:1})).rejects.toThrow("invalid token amounts");
 });
 it("rejects same-mint pairs and amounts below the token base-unit precision",async()=>{
  const {provider}=providerFor("buy",{inAmount:"1",outAmount:"1"});
  await expect(provider.getReferencePrice({side:"buy",tokenMint:"T",quoteMint:"T",amount:1})).rejects.toThrow("Distinct");
  await expect(provider.getReferencePrice({side:"buy",tokenMint:"T",quoteMint:"Q",amount:0.0000000001})).rejects.toThrow("smallest unit");
 });

 it("never rounds a requested input amount above the operator's notional",async()=>{
  const {provider,quotes}=providerFor("buy",{inAmount:"1000000",outAmount:"1000000",priceImpactPct:"0"});
  await provider.getReferencePrice({side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",amount:1.0000009});
  expect(quotes.getQuote).toHaveBeenCalledWith({inputMint:"USDC",outputMint:"TOKEN",amount:"1000000"});
 });

 it("rejects a quote whose input amount differs from the requested notional",async()=>{
  const {provider}=providerFor("buy",{inAmount:"999999",outAmount:"5000000",priceImpactPct:"0.01"});
  await expect(provider.getReferencePrice({side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",amount:1})).rejects.toThrow("does not match the requested");
 });

 it("reuses successful token metadata lookups across quote requests",async()=>{
  const {provider,tokens}=providerFor("buy",{inAmount:"1000000",outAmount:"5000000",priceImpactPct:"0.01"});
  await provider.getReferencePrice({side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",amount:1});
  await provider.getReferencePrice({side:"buy",tokenMint:"TOKEN",quoteMint:"USDC",amount:2});
  expect(tokens.getTokenByMint).toHaveBeenCalledTimes(2);
 });
});

function providerFor(side:"buy"|"sell",quoteResult:any){
 const tokens={getTokenByMint:vi.fn(async(mint:string)=>({id:mint,decimals:6}))} as unknown as JupiterTokenClient;
 const quotes={getQuote:vi.fn().mockResolvedValue({...quoteResult,transaction:null})} as unknown as JupiterSwapQuoteClient;
 return {provider:new JupiterPaperQuoteProvider(tokens,quotes),tokens,quotes};
}
