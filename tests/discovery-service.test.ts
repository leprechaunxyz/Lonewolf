import {describe,expect,it,vi} from "vitest";
import {runProgramWalletDiscovery} from "../src/worker/discovery-service.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";
const wallet="GV6UUmNxz2RpKxmNApadYKb7F1m1m8R9WmZ7b1qVY5x";
const tx={signature:"swap-signature",parsed:{feePayer:wallet,timestamp:1796750000,summary:{type:"swap",parsedData:{input_mint:"So11111111111111111111111111111111111111112",output_mint:"TokenMint111111111111111111111111111111111"}}}};
function makeDb(){
 const states=new Map<string,any>(),evidence=new Set<string>();
 const db={prepare:(sql:string)=>{
  let values:unknown[]=[];
  const statement:any={
   bind:(...args:unknown[])=>{values=args;return statement;},
   first:async()=>sql.includes("wallet_discovery_state")?(states.get(String(values[0]))??null):null,
   all:async()=>({results:[]}),
   run:async()=>{
    if(sql.includes("wallet_discovery_evidence")){
     const key=values.slice(0,3).join(":");const before=evidence.size;evidence.add(key);return {meta:{changes:evidence.size-before}};
    }
    if(sql.includes("wallet_discovery_state")){
     states.set(String(values[0]),{window_start:values[1],window_end:values[2],pagination_token:values[3],pages_scanned:values[4],scanned_transactions:values[5],matched_transactions:values[6],credits_charged:values[7],completed:values[8]});
    }
    return {meta:{changes:1}};
   }
  };
  return statement;
 }} as unknown as D1QueryBinding;
 return {db,states,evidence};
}
function scanResponse(cursor:string|null){
 return new Response(JSON.stringify({data:[tx],...(cursor?{paginationToken:cursor}:{}),scan:{scannedTransactions:100,matchedTransactions:1,creditsCharged:11}}),{status:200,headers:{"content-type":"application/json"}});
}
describe("program wallet discovery service",()=>{
 it("discovers and persists wallet evidence across configured swap programs",async()=>{
  const fetchMock=vi.fn<typeof fetch>()
   .mockResolvedValueOnce(scanResponse(null)).mockResolvedValueOnce(scanResponse(null)).mockResolvedValueOnce(scanResponse(null));
  vi.stubGlobal("fetch",fetchMock);
  try{
   const {db,evidence,states}=makeDb();
   const result=await runProgramWalletDiscovery(db,"helius-key",1796750000,1,2000);
   expect(result).toMatchObject({programsScanned:3,pagesScanned:3,scannedTransactions:300,matchedTransactions:3,creditsCharged:33,newEvidence:3,complete:true});
   expect(evidence.size).toBe(3);
   expect(states.size).toBe(3);
   expect(fetchMock).toHaveBeenCalledTimes(3);
  }finally{vi.unstubAllGlobals();}
 });
 it("resumes each program from its stored cursor and deduplicates replayed evidence",async()=>{
  const fetchMock=vi.fn<typeof fetch>()
   .mockResolvedValueOnce(scanResponse("cursor-1")).mockResolvedValueOnce(scanResponse("cursor-2")).mockResolvedValueOnce(scanResponse("cursor-3"))
   .mockResolvedValueOnce(scanResponse(null)).mockResolvedValueOnce(scanResponse(null)).mockResolvedValueOnce(scanResponse(null));
  vi.stubGlobal("fetch",fetchMock);
  try{
   const {db,evidence}=makeDb();
   const first=await runProgramWalletDiscovery(db,"helius-key",1796750000,1,2000);
   expect(first.complete).toBe(false);
   const second=await runProgramWalletDiscovery(db,"helius-key",1796753600,1,2000);
   expect(second.complete).toBe(true);
   expect(second.newEvidence).toBe(0);
   expect(evidence.size).toBe(3);
   const initial=JSON.parse(String(fetchMock.mock.calls[0]![1]?.body));
   const resumed=JSON.parse(String(fetchMock.mock.calls[3]![1]?.body));
   expect(resumed.paginationToken).toBe("cursor-1");
   expect(resumed.time).toEqual(initial.time);
   expect(fetchMock).toHaveBeenCalledTimes(6);
  }finally{vi.unstubAllGlobals();}
 });
 it("rejects missing keys and unsafe scan budgets",async()=>{
  const {db}=makeDb();
  await expect(runProgramWalletDiscovery(db,"",1796750000)).rejects.toThrow("HELIUS_API_KEY");
  await expect(runProgramWalletDiscovery(db,"key",1796750000,1,20001)).rejects.toThrow("maxScannedTransactions");
 });
});
