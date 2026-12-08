import { describe, expect, it, vi } from "vitest";
import { runHeliusBackfill } from "../src/ingestion/helius-backfill.js";
import { HeliusParsedEventsClient } from "../src/providers/helius/parsed-events-client.js";

const tx=(signature:string)=>({
  signature,slot:1,blockTime:1_700_000_000,transactionIndex:0,summary:{type:"SWAP"},
  tokenTransfers:[{fromUserAccount:"wallet",mint:"USDC",tokenAmount:10},{toUserAccount:"wallet",mint:"TOKEN",tokenAmount:20}]
});

describe("runHeliusBackfill",()=>{
  it("processes pages, persists checkpoints, and resumes with pagination tokens",async()=>{
    const fetchMock=vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({data:[tx("s1")],paginationToken:"next"}),{status:200}))
      .mockResolvedValueOnce(new Response(JSON.stringify({data:[tx("s2")],paginationToken:null}),{status:200}));
    const client=new HeliusParsedEventsClient({apiKey:"key",fetchImpl:fetchMock,retryBaseDelayMs:1});
    const events:string[]=[];
    const checkpoints:number[]=[];
    const result=await runHeliusBackfill(client,{
      address:"wallet",walletAddress:"wallet",fromUnixSeconds:1,toUnixSeconds:2,
      quoteMints:new Set(["USDC"]),feeToQuote:()=>0,
      onEvent:async event=>{events.push(event.signature)},
      saveCheckpoint:async checkpoint=>{checkpoints.push(checkpoint.pagesCompleted)}
    });
    expect(events).toEqual(["s1","s2"]);
    expect(checkpoints).toEqual([1,2]);
    expect(result.complete).toBe(true);
    expect(result.tradesAccepted).toBe(2);
    expect(String(fetchMock.mock.calls[1]?.[1]?.body)).toContain('"paginationToken":"next"');
  });

  it("stops after configured page budget and returns resumable checkpoint",async()=>{
    const fetchMock=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({data:[],paginationToken:"more"}),{status:200}));
    const client=new HeliusParsedEventsClient({apiKey:"key",fetchImpl:fetchMock});
    const result=await runHeliusBackfill(client,{
      address:"wallet",walletAddress:"wallet",fromUnixSeconds:1,toUnixSeconds:2,
      quoteMints:new Set(["USDC"]),feeToQuote:()=>0,maxPagesPerRun:1,
      onEvent:async()=>{},saveCheckpoint:async()=>{}
    });
    expect(result.complete).toBe(false);
    expect(result.paginationToken).toBe("more");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
