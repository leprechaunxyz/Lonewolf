import { describe, expect, it, vi } from "vitest";
import { JupiterSwapQuoteClient } from "../src/providers/jupiter/swap-quote-client.js";
describe("JupiterSwapQuoteClient",()=>{
  it("requests a quote without taker or transaction signing",async()=>{
    const fetchMock=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      inAmount:"1000000",outAmount:"995000",priceImpactPct:"0.02",router:"metis",feeBps:2,transaction:null
    }),{status:200}));
    const client=new JupiterSwapQuoteClient("key",fetchMock);
    const quote=await client.getQuote({inputMint:"USDC",outputMint:"WSOL",amount:"1000000"});
    expect(quote.outAmount).toBe("995000");
    const [url,init]=fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/swap/v2/order?");
    expect(String(url)).not.toContain("taker=");
    expect(init?.headers).toEqual({"x-api-key":"key"});
  });
  it("rejects invalid amounts, failed routes, and unexpected transactions",async()=>{
    const client=new JupiterSwapQuoteClient(undefined,vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({error:"No route"}),{status:200})));
    await expect(client.getQuote({inputMint:"A",outputMint:"B",amount:"0"})).rejects.toThrow(/positive integer/);
    await expect(client.getQuote({inputMint:"A",outputMint:"B",amount:"1"})).rejects.toThrow(/valid executable quote/);
    const unexpected=new JupiterSwapQuoteClient(undefined,vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({inAmount:"1",outAmount:"2",transaction:"base64"}),{status:200})));
    await expect(unexpected.getQuote({inputMint:"A",outputMint:"B",amount:"1"})).rejects.toThrow(/transaction payload/);
  });
});
