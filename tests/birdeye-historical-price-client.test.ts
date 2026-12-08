import {describe,expect,it,vi} from "vitest";
import {BirdeyeHistoricalPriceClient} from "../src/providers/birdeye/historical-price-client.js";

describe("Birdeye historical price client",()=>{
 it("requests a timestamped Solana USD price with the required headers",async()=>{
  const fetchImpl=vi.fn().mockResolvedValue({
   ok:true,status:200,json:async()=>({success:true,data:{value:1.234}})
  } as Response);
  const client=new BirdeyeHistoricalPriceClient({apiKey:"secret",fetchImpl});
  const timestamp=Math.floor(Date.now()/1000)-60;
  const result=await client.getHistoricalPriceUsd("TOKEN",timestamp);
  expect(result).toEqual({mint:"TOKEN",requestedAt:timestamp,priceUsd:1.234,provider:"birdeye"});
  const [url,init]=fetchImpl.mock.calls[0]!;
  expect(String(url)).toContain("historical_price_unix");
  expect(String(url)).toContain("unixtime="+timestamp);
  expect((init as RequestInit).headers).toEqual({"X-API-KEY":"secret","x-chain":"solana","accept":"application/json"});
 });
 it("rejects empty API keys, invalid timestamps, and missing prices",async()=>{
  expect(()=>new BirdeyeHistoricalPriceClient({apiKey:" "})).toThrow("Birdeye API key is required");
  const client=new BirdeyeHistoricalPriceClient({apiKey:"secret",fetchImpl:vi.fn().mockResolvedValue({
   ok:true,status:200,json:async()=>({success:true,data:{value:0}})
  } as Response)});
  await expect(client.getHistoricalPriceUsd("TOKEN",Math.floor(Date.now()/1000)-1)).rejects.toThrow("no valid historical USD price");
  await expect(client.getHistoricalPriceUsd("TOKEN",0)).rejects.toThrow("valid past Unix second");
 });
 it("surfaces provider and HTTP errors",async()=>{
  const providerError=new BirdeyeHistoricalPriceClient({apiKey:"secret",fetchImpl:vi.fn().mockResolvedValue({
   ok:true,status:200,json:async()=>({success:false,message:"not found"})
  } as Response)});
  await expect(providerError.getHistoricalPriceUsd("TOKEN",Math.floor(Date.now()/1000)-1)).rejects.toThrow("not found");
  const httpError=new BirdeyeHistoricalPriceClient({apiKey:"secret",fetchImpl:vi.fn().mockResolvedValue({ok:false,status:429} as Response)});
  await expect(httpError.getHistoricalPriceUsd("TOKEN",Math.floor(Date.now()/1000)-1)).rejects.toThrow("HTTP 429");
 });
});
