import {describe,expect,it,vi} from "vitest";
import {BirdeyeWalletNetWorthClient} from "../src/providers/birdeye/wallet-net-worth-client.js";
function response(data:unknown):Response{return {ok:true,status:200,json:async()=>({success:true,data})} as Response;}
describe("Birdeye hourly wallet net worth",()=>{
 it("returns a UTC hourly USD checkpoint",async()=>{
  const fetchImpl=vi.fn().mockResolvedValue(response({items:[{value:12.5},{value:7.5}],total:2}));
  const client=new BirdeyeWalletNetWorthClient({apiKey:"secret",fetchImpl});
  const now=1_800_000_000,requested=now-1234,checkpoint=Math.floor(requested/3600)*3600;
  const result=await client.getHourlyNetWorthUsd("wallet",requested,now);
  expect(result.totalValueUsd).toBe(20);
  expect(result.assetCount).toBe(2);
  expect(result.checkpointAt).toBe(checkpoint);
  const [url,init]=fetchImpl.mock.calls[0]!;
  expect(String(url)).toContain("type=1h");
  expect(String(url)).toContain("offset=0");
  expect((init as RequestInit).headers).toEqual({"X-API-KEY":"secret","x-chain":"solana","accept":"application/json"});
 });
 it("paginates historical holdings and checks the provider total",async()=>{
  const fetchImpl=vi.fn()
   .mockResolvedValueOnce(response({items:Array.from({length:100},()=>({value:1})),total:101}))
   .mockResolvedValueOnce(response({items:[{value:2}],total:101}));
  const client=new BirdeyeWalletNetWorthClient({apiKey:"secret",fetchImpl});
  const now=1_800_000_000;
  const result=await client.getHourlyNetWorthUsd("wallet",now-3600,now);
  expect(result.assetCount).toBe(101);
  expect(result.totalValueUsd).toBe(102);
  expect(String(fetchImpl.mock.calls[1]![0])).toContain("offset=100");
 });
 it("fails closed on incomplete holdings and out-of-retention timestamps",async()=>{
  const client=new BirdeyeWalletNetWorthClient({apiKey:"secret",fetchImpl:vi.fn().mockResolvedValue(response({items:[{value:1}],total:2}))});
  const now=1_800_000_000;
  await expect(client.getHourlyNetWorthUsd("wallet",now-3600,now)).rejects.toThrow("ended before the reported total");
  await expect(client.getHourlyNetWorthUsd("wallet",now-8*24*3600,now)).rejects.toThrow("limited to the last seven days");
 });
 it("rejects malformed values and provider errors",async()=>{
  const invalid=new BirdeyeWalletNetWorthClient({apiKey:"secret",fetchImpl:vi.fn().mockResolvedValue(response({items:[{value:null}]}))});
  const now=1_800_000_000;
  await expect(invalid.getHourlyNetWorthUsd("wallet",now-3600,now)).rejects.toThrow("invalid historical holding value");
  const provider=new BirdeyeWalletNetWorthClient({apiKey:"secret",fetchImpl:vi.fn().mockResolvedValue({
   ok:true,status:200,json:async()=>({success:false,message:"denied"})
  } as Response)});
  await expect(provider.getHourlyNetWorthUsd("wallet",now-3600,now)).rejects.toThrow("denied");
 });
});
