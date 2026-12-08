import {describe,expect,it,vi} from "vitest";
import {HeliusDasClient} from "../src/providers/helius/das-client.js";

function response(result:unknown):Response{
 return {ok:true,status:200,json:async()=>({result})} as Response;
}
describe("Helius DAS owner inventory",()=>{
 it("paginates beyond the first 1000 assets and retains native balance",async()=>{
  const fetchImpl=vi.fn()
   .mockResolvedValueOnce(response({items:Array.from({length:1000},(_,i)=>({id:"asset-"+i})),total:1001,nativeBalance:{lamports:"123"}}))
   .mockResolvedValueOnce(response({items:[{id:"asset-1000"}],total:1001}));
  const client=new HeliusDasClient({apiKey:"test",fetchImpl});
  const result=await client.getAssetsByOwner("wallet");
  expect(result.items).toHaveLength(1001);
  expect(result.total).toBe(1001);
  expect(result.nativeBalance?.lamports).toBe("123");
  expect(fetchImpl).toHaveBeenCalledTimes(2);
  const second=JSON.parse(fetchImpl.mock.calls[1]![1]!.body as string);
  expect(second.params.page).toBe(2);
  expect(second.params.displayOptions.showNativeBalance).toBe(false);
 });
 it("fails closed if the provider reports more assets than pagination returns",async()=>{
  const fetchImpl=vi.fn().mockResolvedValue(response({items:[{id:"one"}],total:2}));
  const client=new HeliusDasClient({apiKey:"test",fetchImpl});
  await expect(client.getAssetsByOwner("wallet")).rejects.toThrow("ended before the reported total");
 });
 it("rejects duplicate or excess inventory against the reported total",async()=>{
  const fetchImpl=vi.fn()
   .mockResolvedValueOnce(response({items:Array.from({length:1000},(_,i)=>({id:"asset-"+i})),total:1001}))
   .mockResolvedValueOnce(response({items:Array.from({length:2},(_,i)=>({id:"asset-"+(1000+i)})),total:1001}));
  const client=new HeliusDasClient({apiKey:"test",fetchImpl});
  await expect(client.getAssetsByOwner("wallet")).rejects.toThrow("duplicate or excess assets");
 });
 it("requires a non-empty API key",()=>{
  expect(()=>new HeliusDasClient({apiKey:"  "})).toThrow("Helius API key is required");
 });
});
