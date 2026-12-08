import { describe, expect, it, vi } from "vitest";
import { JupiterPriceClient } from "../src/providers/jupiter/price-client.js";
describe("JupiterPriceClient",()=>{
  it("fetches batched token USD prices and passes an optional API key",async()=>{
    const fetchMock=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      SOL:{usdPrice:150,blockId:123},USDC:{usdPrice:1}
    }),{status:200}));
    const client=new JupiterPriceClient({apiKey:"key",fetchImpl:fetchMock});
    const result=await client.getPrices(["SOL","USDC","SOL"]);
    expect(Object.keys(result)).toEqual(["SOL","USDC"]);
    expect(result.SOL?.usdPrice).toBe(150);
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({"x-api-key":"key"});
  });
  it("omits missing or invalid prices and fails closed on HTTP errors",async()=>{
    const fetchMock=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({A:{usdPrice:0},B:{}}),{status:200}));
    const client=new JupiterPriceClient({fetchImpl:fetchMock});
    expect(await client.getPrices(["A","B"])).toEqual({});
    const bad=new JupiterPriceClient({fetchImpl:vi.fn<typeof fetch>().mockResolvedValue(new Response("no",{status:429}))});
    await expect(bad.getPrices(["A"])).rejects.toThrow(/HTTP 429/);
  });
  it("enforces API batch bounds",async()=>{
    const client=new JupiterPriceClient({fetchImpl:vi.fn<typeof fetch>()});
    await expect(client.getPrices([])).rejects.toThrow(/1–50/);
    await expect(client.getPrices(Array.from({length:51},(_,i)=>String(i)))).rejects.toThrow(/1–50/);
  });
});
