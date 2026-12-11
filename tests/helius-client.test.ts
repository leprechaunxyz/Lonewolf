import { describe, expect, it, vi } from "vitest";
import { HeliusParsedEventsClient } from "../src/providers/helius/parsed-events-client.js";

describe("HeliusParsedEventsClient", () => {
  it("requests parsed address history and returns the page", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      data: [{ signature: "sig" }], paginationToken: "next"
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const client = new HeliusParsedEventsClient({ apiKey: "test-key", fetchImpl: fetchMock });
    const result = await client.scanAddress({
      address: "wallet", time: { gte: 100, lt: 200 }, limit: 25, tokenAccounts: "balanceChanged"
    });
    expect(result.data).toHaveLength(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/v1/parsed-events/scan");
    expect(String(url)).toContain("api-key=test-key");
    const body = JSON.parse(String(init?.body));
    expect(body.address).toBe("wallet");
    expect(body.returnShape).toBe("transactions");
    expect(body.time).toEqual({ gte: 100, lt: 200 });
  });

  it("binds the platform fetch receiver when no fetch override is supplied", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const client = new HeliusParsedEventsClient({ apiKey: "test-key", maxRetries: 0 });
      await client.scanAddress({ address: "wallet", time: { gte: 1, lt: 2 } });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("retries rate limits and then succeeds", async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("slow down", { status: 429 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [] }), { status: 200 }));
    const client = new HeliusParsedEventsClient({
      apiKey: "test-key", fetchImpl: fetchMock, maxRetries: 1, retryBaseDelayMs: 1
    });
    const result = await client.scanAddress({ address: "wallet", time: { gte: 1, lt: 2 } });
    expect(result.data).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects invalid ranges and missing keys", async () => {
    expect(() => new HeliusParsedEventsClient({ apiKey: "" })).toThrow(/HELIUS_API_KEY/);
    const client = new HeliusParsedEventsClient({ apiKey: "test-key" });
    await expect(client.scanAddress({ address: "wallet", time: { gte: 2, lt: 2 } })).rejects.toThrow(/time range/);
  });

  it("does not retry non-retryable client errors", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("bad request", { status: 400 }));
    const client = new HeliusParsedEventsClient({ apiKey: "test-key", fetchImpl: fetchMock, maxRetries: 2 });
    await expect(client.scanAddress({ address: "wallet", time: { gte: 1, lt: 2 } })).rejects.toThrow(/HTTP 400/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("supports bounded scan budgets and explicit instruction filters",async()=>{
    const fetchMock=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({data:[]}),{status:200}));
    const client=new HeliusParsedEventsClient({apiKey:"test-key",fetchImpl:fetchMock});
    await client.scanAddress({
      address:"program",time:{gte:1,lt:2},match:{programs:[{programId:"program",instructions:["buy","sell"]}]},
      status:"succeeded",returnShape:"transactions",budget:{maxScannedTransactions:5000}
    });
    const body=JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
    expect(body.match.programs[0].instructions).toEqual(["buy","sell"]);
    expect(body.budget.maxScannedTransactions).toBe(5000);
    await expect(client.scanAddress({address:"program",time:{gte:1,lt:2},budget:{maxScannedTransactions:10001}})).rejects.toThrow(/between 1 and 10000/);
  });
  it("falls back to standard JSON-RPC program history with batched transaction parsing",async()=>{
    const signatures={result:[{signature:"sig-1",blockTime:150,err:null}]};
    const parsed=[{jsonrpc:"2.0",id:1,result:{slot:1,blockTime:150,transaction:{signatures:["sig-1"]},meta:{err:null}}}];
    const fetchMock=vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(signatures),{status:200}))
      .mockResolvedValueOnce(new Response(JSON.stringify(parsed),{status:200}));
    const client=new HeliusParsedEventsClient({apiKey:"test-key",fetchImpl:fetchMock,maxRetries:0});
    const page=await client.scanProgramTransactions({programId:"program",startTime:100,endTime:200,limit:50});
    expect(page).toMatchObject({scannedTransactions:1,complete:true,transactions:[{signature:"sig-1",blockTime:150}]});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const first=JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
    expect(first.method).toBe("getSignaturesForAddress");
    expect(first.params[0]).toBe("program");
    const second=JSON.parse(String(fetchMock.mock.calls[1]![1]?.body));
    expect(Array.isArray(second)).toBe(true);
    expect(second[0].method).toBe("getTransaction");
    expect(second[0].params[1].encoding).toBe("jsonParsed");
  });

});
