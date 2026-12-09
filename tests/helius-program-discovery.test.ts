import {describe,expect,it,vi} from "vitest";
import {extractRpcSwapWalletEvidence,extractSwapWalletEvidence} from "../src/discovery/wallet-extractor.js";
import {SOLANA_SWAP_PROGRAMS} from "../src/discovery/program-registry.js";
import {scanSolanaSwapPrograms} from "../src/discovery/helius-program-discovery.js";
import type {HeliusParsedEventsClient} from "../src/providers/helius/parsed-events-client.js";
const wallet="GV6UUmNxz2RpKxmNApadYKb7F1m1m8R9WmZ7b1qVY5x";
const other="M2mx93ekt1fmXSVkTrUL9xVFHkmME8HTUi5Cyc5aF7K";
const mint="So11111111111111111111111111111111111111112";
const tx={signature:"signature-1",parsed:{feePayer:wallet,timestamp:1796750000,summary:{type:"swap",parsedData:{input_mint:mint,output_mint:other}},instructions:[{instructionName:"route",decoded:{accounts:[{name:"user_transfer_authority",pubkey:other,isSigner:true}]}}],tokenTransfers:[{mint}] }};

describe("Helius program wallet discovery",()=>{
 it("extracts only signer wallet identities from parsed swap evidence",()=>{
  const result=extractSwapWalletEvidence(tx,SOLANA_SWAP_PROGRAMS[0]!);
  expect(result.map(x=>x.walletAddress).sort()).toEqual([wallet,other].sort());
  expect(result[0]?.tokenMints).toContain(mint);
  expect(result[0]?.signature).toBe("signature-1");
 });
 it("ignores non-swap and malformed transactions",()=>{
  expect(extractSwapWalletEvidence({signature:"s",parsed:{feePayer:wallet,timestamp:10,summary:{type:"transfer"}}},SOLANA_SWAP_PROGRAMS[0]!)).toEqual([]);
  expect(extractSwapWalletEvidence(null,SOLANA_SWAP_PROGRAMS[0]!)).toEqual([]);
 });
 it("extracts signer-owned token balance changes from standard Solana RPC transactions",()=>{
  const program=SOLANA_SWAP_PROGRAMS[0]!;
  const result=extractRpcSwapWalletEvidence({
   signature:"rpc-sig",blockTime:1796750000,
   transaction:{
    transaction:{signatures:["rpc-sig"],message:{accountKeys:[
     {pubkey:wallet,signer:true},{pubkey:program.id,signer:false}
    ]}},
    meta:{err:null,preTokenBalances:[],postTokenBalances:[
     {owner:wallet,mint,uiTokenAmount:{amount:"250"}},
     {owner:other,mint,uiTokenAmount:{amount:"500"}}
    ]}
   }
  },program);
  expect(result).toEqual([{walletAddress:wallet,programId:program.id,signature:"rpc-sig",timestamp:1796750000,tokenMints:[mint]}]);
  expect(extractRpcSwapWalletEvidence({
   signature:"failed",blockTime:1796750000,
   transaction:{transaction:{message:{accountKeys:[{pubkey:wallet,signer:true}]}},meta:{err:{InstructionError:[0,"failed"]},preTokenBalances:[],postTokenBalances:[]}}
  },program)).toEqual([]);
 });
 it("paginates bounded scans, deduplicates evidence, and reports incomplete programs",async()=>{
  const scanAddress=vi.fn()
   .mockResolvedValueOnce({data:[tx],paginationToken:"next",scan:{scannedTransactions:1000,matchedTransactions:100,creditsCharged:11}})
   .mockResolvedValueOnce({data:[tx],paginationToken:null,scan:{scannedTransactions:500,matchedTransactions:20,creditsCharged:11}});
  const client={scanAddress} as unknown as HeliusParsedEventsClient;
  const result=await scanSolanaSwapPrograms(client,{startTime:1796740000,endTime:1796760000,maxPagesPerProgram:2,programs:[SOLANA_SWAP_PROGRAMS[0]!]});
  expect(result).toMatchObject({programsScanned:1,pagesScanned:2,scannedTransactions:1500,matchedTransactions:120,creditsCharged:22,complete:true});
  expect(result.evidence.map(item=>item.walletAddress).sort()).toEqual([wallet,other].sort());
  expect(result.evidence.every(item=>item.signature==="signature-1")).toBe(true);
  expect(scanAddress).toHaveBeenCalledTimes(2);
  expect(scanAddress.mock.calls[0]![0]).toMatchObject({address:SOLANA_SWAP_PROGRAMS[0]!.id,returnShape:"transactions",status:"succeeded",budget:{maxScannedTransactions:10000}});
  expect(scanAddress.mock.calls[1]![0]).toMatchObject({paginationToken:"next"});
 });
 it("falls back to standard RPC when the paid Parsed Events Scan endpoint fails",async()=>{
  const program=SOLANA_SWAP_PROGRAMS[0]!;
  const rpcTransaction={signature:"rpc-sig",blockTime:1796750000,transaction:{
   transaction:{signatures:["rpc-sig"],message:{accountKeys:[{pubkey:wallet,signer:true},{pubkey:program.id,signer:false}]}},
   meta:{err:null,preTokenBalances:[],postTokenBalances:[{owner:wallet,mint,uiTokenAmount:{amount:"250"}}]}
  }};
  const client={
   scanAddress:vi.fn().mockRejectedValue(new Error("HTTP 500")),
   scanProgramTransactions:vi.fn().mockResolvedValue({transactions:[rpcTransaction],scannedTransactions:1,complete:true})
  } as unknown as HeliusParsedEventsClient;
  const result=await scanSolanaSwapPrograms(client,{startTime:1796740000,endTime:1796760000,maxPagesPerProgram:1,programs:[program]});
  expect(result).toMatchObject({programsScanned:1,pagesScanned:1,scannedTransactions:1,complete:true});
  expect(result.evidence).toEqual([{walletAddress:wallet,programId:program.id,signature:"rpc-sig",timestamp:1796750000,tokenMints:[mint]}]);
  expect(client.scanProgramTransactions).toHaveBeenCalledWith({programId:program.id,startTime:1796740000,endTime:1796760000,limit:50});
 });
 it("reports pending programs when the page budget is exhausted",async()=>{
  const client={scanAddress:vi.fn().mockResolvedValue({data:[],paginationToken:"next"})} as unknown as HeliusParsedEventsClient;
  const result=await scanSolanaSwapPrograms(client,{startTime:100,endTime:200,maxPagesPerProgram:1,programs:[SOLANA_SWAP_PROGRAMS[0]!]});
  expect(result.complete).toBe(false);
  expect(result.pendingPrograms).toEqual([SOLANA_SWAP_PROGRAMS[0]!.id]);
 });
 it("rejects invalid scan ranges and page budgets",async()=>{
  const client={scanAddress:vi.fn()} as unknown as HeliusParsedEventsClient;
  await expect(scanSolanaSwapPrograms(client,{startTime:200,endTime:100,maxPagesPerProgram:1})).rejects.toThrow("time range");
  await expect(scanSolanaSwapPrograms(client,{startTime:100,endTime:200,maxPagesPerProgram:11})).rejects.toThrow("maxPagesPerProgram");
 });
});
