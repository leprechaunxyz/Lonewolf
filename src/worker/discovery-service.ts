import {HeliusParsedEventsClient} from "../providers/helius/parsed-events-client.js";
import {SOLANA_SWAP_PROGRAMS} from "../discovery/program-registry.js";
import {scanSolanaSwapPrograms} from "../discovery/helius-program-discovery.js";
import type {D1QueryBinding} from "./helius-service.js";
interface DiscoveryState {
 window_start:number;window_end:number;pagination_token:string|null;pages_scanned:number;
 scanned_transactions:number;matched_transactions:number;credits_charged:number;completed:number;
}
export interface WalletDiscoveryRunResult {
 programsScanned:number;pagesScanned:number;scannedTransactions:number;matchedTransactions:number;
 creditsCharged:number;newEvidence:number;complete:boolean;pendingPrograms:string[];
}
/** Resumable, bounded, read-only discovery. Newly found wallets are evidence only, never auto-followed. */
export async function runProgramWalletDiscovery(
 db:D1QueryBinding,apiKey:string,nowSeconds=Math.floor(Date.now()/1000),maxPagesPerProgram=1,maxScannedTransactions=2_000
):Promise<WalletDiscoveryRunResult>{
 if(!apiKey.trim())throw new Error("HELIUS_API_KEY is not configured");
 if(!Number.isSafeInteger(nowSeconds)||nowSeconds<=0)throw new RangeError("nowSeconds must be a valid Unix timestamp");
 if(!Number.isInteger(maxPagesPerProgram)||maxPagesPerProgram<1||maxPagesPerProgram>10)throw new RangeError("maxPagesPerProgram must be between 1 and 10");
 if(!Number.isInteger(maxScannedTransactions)||maxScannedTransactions<1||maxScannedTransactions>10_000)throw new RangeError("maxScannedTransactions must be between 1 and 10000");
 const client=new HeliusParsedEventsClient({apiKey});
 const result:WalletDiscoveryRunResult={programsScanned:0,pagesScanned:0,scannedTransactions:0,matchedTransactions:0,creditsCharged:0,newEvidence:0,complete:true,pendingPrograms:[]};
 for(const program of SOLANA_SWAP_PROGRAMS){
  const state=await db.prepare("SELECT window_start,window_end,pagination_token,pages_scanned,scanned_transactions,matched_transactions,credits_charged,completed FROM wallet_discovery_state WHERE program_id=?")
   .bind(program.id).first<DiscoveryState>();
  const resuming=Boolean(state&&state.completed===0);
  const windowStart=state?(resuming?state.window_start:state.window_end):nowSeconds-5*24*60*60;
  // Pagination cursors are scoped to their original time filters. Never widen or move
  // the end boundary while resuming an incomplete scan.
  const windowEnd=resuming?state!.window_end:nowSeconds;
  if(windowStart>=windowEnd)continue;
  const scan=await scanSolanaSwapPrograms(client,{
   startTime:windowStart,endTime:windowEnd,maxPagesPerProgram,maxScannedTransactions,programs:[program],
   ...(resuming&&state?.pagination_token?{paginationTokens:{[program.id]:state.pagination_token}}:{})
  });
  result.programsScanned+=scan.programsScanned;
  result.pagesScanned+=scan.pagesScanned;
  result.scannedTransactions+=scan.scannedTransactions;
  result.matchedTransactions+=scan.matchedTransactions;
  result.creditsCharged+=scan.creditsCharged;
  if(!scan.complete){result.complete=false;result.pendingPrograms.push(program.id);}
  const evidenceStatements=scan.evidence.map(evidence=>db.prepare("INSERT OR IGNORE INTO wallet_discovery_evidence(wallet_address,program_id,signature,block_time,token_mints_json) VALUES(?,?,?,?,?)")
   .bind(evidence.walletAddress,evidence.programId,evidence.signature,evidence.timestamp,JSON.stringify(evidence.tokenMints)));
  if(db.batch){
   for(let offset=0;offset<evidenceStatements.length;offset+=50){
    const saved=await db.batch(evidenceStatements.slice(offset,offset+50));
    result.newEvidence+=saved.reduce((sum,item)=>sum+(item.meta?.changes??0),0);
   }
  }else{
   for(const statement of evidenceStatements){
    const saved=await statement.run();
    result.newEvidence+=saved.meta?.changes??0;
   }
  }
  const pagesScanned=(resuming?state!.pages_scanned:0)+scan.pagesScanned;
  const scannedTransactions=(resuming?state!.scanned_transactions:0)+scan.scannedTransactions;
  const matchedTransactions=(resuming?state!.matched_transactions:0)+scan.matchedTransactions;
  const creditsCharged=(resuming?state!.credits_charged:0)+scan.creditsCharged;
  const paginationToken=scan.paginationTokens[program.id]??null;
  await db.prepare(
   "INSERT INTO wallet_discovery_state(program_id,window_start,window_end,pagination_token,pages_scanned,scanned_transactions,matched_transactions,credits_charged,completed,updated_at) VALUES(?,?,?,?,?,?,?,?,?,datetime('now')) ON CONFLICT(program_id) DO UPDATE SET window_start=excluded.window_start,window_end=excluded.window_end,pagination_token=excluded.pagination_token,pages_scanned=excluded.pages_scanned,scanned_transactions=excluded.scanned_transactions,matched_transactions=excluded.matched_transactions,credits_charged=excluded.credits_charged,completed=excluded.completed,updated_at=datetime('now')"
  ).bind(program.id,windowStart,windowEnd,paginationToken,pagesScanned,scannedTransactions,matchedTransactions,creditsCharged,scan.complete?1:0).run();
 }
 return result;
}


export interface AutoMonitoringResult {
  availableCandidates: number;
  newlyMonitored: number;
  batchLimit: number;
}

/**
 * Automatically moves discovered signers into the monitored candidate pool.
 * This is not a follow decision: qualification and following remain separate
 * downstream gates. Existing paused/rejected/operator rows are never overwritten.
 */
export async function promoteDiscoveredWalletCandidates(
  db:D1QueryBinding,
  batchLimit=100
):Promise<AutoMonitoringResult>{
  if(!Number.isInteger(batchLimit)||batchLimit<1||batchLimit>500)throw new RangeError("batchLimit must be between 1 and 500");
  const rows=await db.prepare(
    "SELECT d.wallet_address,MAX(d.block_time) AS last_seen FROM wallet_discovery_evidence d WHERE NOT EXISTS(SELECT 1 FROM wallet_watchlist w WHERE w.wallet_address=d.wallet_address) GROUP BY d.wallet_address ORDER BY last_seen DESC,d.wallet_address LIMIT ?"
  ).bind(batchLimit).all<{wallet_address:string}>();
  let newlyMonitored=0;
  const statements=(rows.results??[]).map(row=>db.prepare(
    "INSERT OR IGNORE INTO wallet_watchlist(wallet_address,source,status) VALUES(?,'discovery','active')"
  ).bind(row.wallet_address));
  if(db.batch){
    const saved=await db.batch(statements);
    newlyMonitored=saved.reduce((sum,item)=>sum+(item.meta?.changes??0),0);
  }else{
    for(const statement of statements){
      const saved=await statement.run();
      newlyMonitored+=saved.meta?.changes??0;
    }
  }
  return {availableCandidates:rows.results?.length??0,newlyMonitored,batchLimit};
}
