import {describe,expect,it,vi} from "vitest";
import {NATIVE_SOL_MINT,WRAPPED_SOL_MINT} from "../src/providers/helius/normalize-transaction.js";
import {convertNetworkFeeLamportsToQuote} from "../src/ingestion/fee-conversion.js";

describe("network fee quote conversion",()=>{
 it("keeps SOL-denominated fees in SOL without a price provider",async()=>{
  await expect(convertNetworkFeeLamportsToQuote(5000,WRAPPED_SOL_MINT,1_800_000_000)).resolves.toBe(0.000005);
  await expect(convertNetworkFeeLamportsToQuote(5000,NATIVE_SOL_MINT,1_800_000_000)).resolves.toBe(0.000005);
 });
 it("converts stablecoin-quoted fees using cached historical USD prices",async()=>{
  const getHistoricalPriceUsd=vi.fn(async(mint:string)=>({priceUsd:mint===WRAPPED_SOL_MINT?200:1}));
  const cache=new Map<string,Promise<number>>();
  const first=await convertNetworkFeeLamportsToQuote(5000,"USDC",1_800_000_000,{getHistoricalPriceUsd},cache);
  const second=await convertNetworkFeeLamportsToQuote(10_000,"USDC",1_800_000_100,{getHistoricalPriceUsd},cache);
  expect(first).toBeCloseTo(0.001);
  expect(second).toBeCloseTo(0.002);
  expect(getHistoricalPriceUsd).toHaveBeenCalledTimes(2);
 });
 it("fails closed when a required historical price is unavailable",async()=>{
  await expect(convertNetworkFeeLamportsToQuote(5000,"USDC",1_800_000_000)).resolves.toBeUndefined();
  await expect(convertNetworkFeeLamportsToQuote(-1,"USDC",1_800_000_000,{getHistoricalPriceUsd:async()=>({priceUsd:1})})).resolves.toBeUndefined();
 });
});
