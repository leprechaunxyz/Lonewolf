import {HeliusParsedEventsClient,type HeliusScanPage} from "../providers/helius/parsed-events-client.js";
import {SOLANA_SWAP_PROGRAMS,type SolanaSwapProgram} from "./program-registry.js";
import {extractRpcSwapWalletEvidence,extractSwapWalletEvidence,type DiscoveredWalletEvidence} from "./wallet-extractor.js";
export interface ProgramDiscoveryScanOptions {
 startTime:number;
 endTime:number;
 maxPagesPerProgram:number;
 maxScannedTransactions?:number;
 programs?:readonly SolanaSwapProgram[];
 paginationTokens?:Record<string,string>;
}
export interface ProgramDiscoveryScanResult {
 programsScanned:number;
 pagesScanned:number;
 scannedTransactions:number;
 matchedTransactions:number;
 creditsCharged:number;
 complete:boolean;
 pendingPrograms:string[];
 paginationTokens:Record<string,string>;
 evidence:DiscoveredWalletEvidence[];
}
export async function scanSolanaSwapPrograms(
 client:HeliusParsedEventsClient,options:ProgramDiscoveryScanOptions
):Promise<ProgramDiscoveryScanResult>{
 if(!Number.isSafeInteger(options.startTime)||!Number.isSafeInteger(options.endTime)||options.startTime>=options.endTime)throw new RangeError("Discovery time range must be valid Unix seconds");
 if(!Number.isInteger(options.maxPagesPerProgram)||options.maxPagesPerProgram<1||options.maxPagesPerProgram>10)throw new RangeError("maxPagesPerProgram must be between 1 and 10");
 const maxScannedTransactions=options.maxScannedTransactions??10_000;
 if(!Number.isInteger(maxScannedTransactions)||maxScannedTransactions<1||maxScannedTransactions>10_000)throw new RangeError("maxScannedTransactions must be between 1 and 10000");
 const programs=options.programs??SOLANA_SWAP_PROGRAMS;
 const result:ProgramDiscoveryScanResult={programsScanned:0,pagesScanned:0,scannedTransactions:0,matchedTransactions:0,creditsCharged:0,complete:true,pendingPrograms:[],paginationTokens:{},evidence:[]};

 for(const program of programs){
  const storedCursor=options.paginationTokens?.[program.id];
  let paginationToken=storedCursor?.startsWith("rpc:")?storedCursor.slice(4):undefined;
  let programComplete=false;
  let useRpcFallback=Boolean(storedCursor?.startsWith("rpc:"));
  for(let pageNumber=0;pageNumber<options.maxPagesPerProgram;pageNumber++){
   if(useRpcFallback){
    const rpcPage=await client.scanProgramTransactions({
     programId:program.id,startTime:options.startTime,endTime:options.endTime,
     ...(paginationToken?{before:paginationToken}:{}),limit:50
    });
    result.pagesScanned++;
    result.scannedTransactions+=rpcPage.scannedTransactions;
    const rpcEvidence=rpcPage.transactions.flatMap(transaction=>extractRpcSwapWalletEvidence(transaction,program));
    result.matchedTransactions+=new Set(rpcEvidence.map(item=>item.signature)).size;
    result.evidence.push(...rpcEvidence);
    paginationToken=rpcPage.paginationToken??undefined;
    if(rpcPage.complete||!paginationToken){programComplete=true;break;}
    continue;
   }
   try{
    const matchProgram:Record<string,unknown>={programId:program.id,...(program.instructions?{instructions:program.instructions}:{})};
    const page:HeliusScanPage=await client.scanAddress({
     address:program.id,time:{gte:options.startTime,lt:options.endTime},match:{programs:[matchProgram]},
     limit:100,status:"succeeded",returnShape:"transactions",budget:{maxScannedTransactions},
     ...(storedCursor?{paginationToken:storedCursor}:{})
    });
    result.pagesScanned++;
    result.scannedTransactions+=readMetric(page.scan?.scannedTransactions);
    result.matchedTransactions+=readMetric(page.scan?.matchedTransactions);
    result.creditsCharged+=readMetric(page.scan?.creditsCharged);
    for(const transaction of page.data)result.evidence.push(...extractSwapWalletEvidence(transaction,program));
    paginationToken=page.paginationToken??undefined;
    if(!paginationToken){programComplete=true;break;}
   }catch(parsedEventsError){
    // Parsed Events Scan is paid-plan-only. Fall back to standard read-only RPC
    // so discovery still works with a basic Helius RPC key.
    try{
     useRpcFallback=true;
     const rpcPage=await client.scanProgramTransactions({
      programId:program.id,startTime:options.startTime,endTime:options.endTime,limit:50
     });
     result.pagesScanned++;
     result.scannedTransactions+=rpcPage.scannedTransactions;
     const rpcEvidence=rpcPage.transactions.flatMap(transaction=>extractRpcSwapWalletEvidence(transaction,program));
     result.matchedTransactions+=new Set(rpcEvidence.map(item=>item.signature)).size;
     result.evidence.push(...rpcEvidence);
     paginationToken=rpcPage.paginationToken??undefined;
     if(rpcPage.complete||!paginationToken){programComplete=true;break;}
    }catch(rpcError){
     const parsedMessage=parsedEventsError instanceof Error?parsedEventsError.message:"Parsed Events Scan failed";
     const rpcMessage=rpcError instanceof Error?rpcError.message:"Standard RPC fallback failed";
     throw new Error("Parsed Events Scan failed ("+parsedMessage.slice(0,240)+"); standard RPC fallback failed ("+rpcMessage.slice(0,240)+")");
    }
   }
  }
  result.programsScanned++;
  if(!programComplete){
   result.complete=false;
   result.pendingPrograms.push(program.id);
   if(paginationToken)result.paginationTokens[program.id]=useRpcFallback?"rpc:"+paginationToken:paginationToken;
  }
 }
 const unique=new Map<string,DiscoveredWalletEvidence>();
 for(const evidence of result.evidence){
  const key=evidence.walletAddress+":"+evidence.programId+":"+evidence.signature;
  if(!unique.has(key))unique.set(key,evidence);
 }
 result.evidence=[...unique.values()];
 return result;
}
function readMetric(value:unknown):number{
 return typeof value==="number"&&Number.isFinite(value)&&value>=0?value:0;
}
