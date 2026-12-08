import {describe,expect,it,vi} from "vitest";
import {JupiterTokenClient} from "../src/providers/jupiter/token-client.js";
describe("JupiterTokenClient",()=>{
 it("returns an exact mint match with token metadata",async()=>{
  const fetchMock=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
   {id:"other",decimals:6},{id:"mint",decimals:9,isVerified:true,organicScore:95,liquidity:100000}
  ]),{status:200}));
  const client=new JupiterTokenClient("api-key",fetchMock);
  const token=await client.getTokenByMint("mint");
  expect(token?.decimals).toBe(9);
  expect(token?.isVerified).toBe(true);
  expect(String(fetchMock.mock.calls[0]?.[0])).toContain("query=mint");
 });
 it("returns null when the provider has no exact mint match",async()=>{
  const client=new JupiterTokenClient(undefined,vi.fn<typeof fetch>().mockResolvedValue(new Response("[]",{status:200})));
  await expect(client.getTokenByMint("missing")).resolves.toBeNull();
 });
 it("rejects invalid decimals and malformed response",async()=>{
  const bad=new JupiterTokenClient(undefined,vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([{id:"mint",decimals:30}]),{status:200})));
  await expect(bad.getTokenByMint("mint")).rejects.toThrow(/decimals/);
  const malformed=new JupiterTokenClient(undefined,vi.fn<typeof fetch>().mockResolvedValue(new Response("{}",{status:200})));
  await expect(malformed.getTokenByMint("mint")).rejects.toThrow(/shape/);
 });
});
