import { runWatchlistBackfill } from "./helius-service.js";
import { rebuildWalletPositions } from "./rebuild-service.js";
import { BirdeyeHistoricalPriceClient } from "../providers/birdeye/historical-price-client.js";
import { refreshCandidateProfiles } from "./candidate-service.js";
import { rebalanceFollowingTraders } from "./following-service.js";
import { promoteDiscoveredWalletCandidates, runProgramWalletDiscovery } from "./discovery-service.js";
import type { D1QueryBinding, WatchlistBackfillResult } from "./helius-service.js";
import { createPaperRuntimeContext } from "../paper/runtime-factory.js";
import { BirdeyeEventTimeSourceEquityService } from "../paper/event-time-source-equity-service.js";
import { processPaperCopySignals } from "../paper/signal-processor.js";
import { processDisqualificationExits } from "../paper/disqualification-exit-service.js";
import { refreshPaperPortfolioRiskSnapshot } from "../paper/risk-snapshot-service.js";

interface EngineStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<boolean>;
  setAlarm(timestamp: number | Date): Promise<void>;
  deleteAlarm(): Promise<void>;
}
interface EngineState { storage: EngineStorage }
interface EngineEnv {
  DB: D1QueryBinding;
  HELIUS_API_KEY?: string;
  JUPITER_API_KEY?: string;
  BIRDEYE_API_KEY?: string;
}

export class LoneWolfEngine {
  constructor(private readonly state: EngineState, private readonly env: EngineEnv) {}

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/status") {
      return this.json(await this.status());
    }
    if (request.method === "POST" && url.pathname === "/start") {
      if (!this.env.HELIUS_API_KEY) {
        return this.json({ok:false,error:"HELIUS_API_KEY is not configured"},503);
      }
      await this.state.storage.put("active",true);
      try{
        await this.state.storage.setAlarm(Date.now()+1000);
        await this.state.storage.delete("lastAlarmError");
      }catch(error){
        await this.state.storage.put("active",false);
        const message=error instanceof Error?error.message:"Unable to schedule engine alarm";
        await this.state.storage.put("lastAlarmError",message);
        return this.json({ok:false,error:message},503);
      }
      return this.json({ok:true,message:"Background ingestion started. Paper processing runs only in explicitly configured paper mode; live execution remains disabled.",...(await this.status())});
    }
    if (request.method === "POST" && url.pathname === "/stop") {
      await this.state.storage.put("active",false);
      await this.state.storage.deleteAlarm();
      return this.json({ok:true,message:"Background ingestion stopped.",...(await this.status())});
    }
    if (request.method === "POST" && url.pathname === "/wake") {
      if(!(await this.state.storage.get<boolean>("active")))return this.json({ok:false,error:"Background engine is not active"},409);
      try{
        await this.state.storage.setAlarm(Date.now()+1000);
        await this.state.storage.delete("lastAlarmError");
        return this.json({ok:true,message:"Background engine scheduled to run immediately after the operator control change."});
      }catch(error){
        const message=error instanceof Error?error.message:"Unable to schedule engine wake";
        await this.state.storage.put("lastAlarmError",message);
        return this.json({ok:false,error:message},503);
      }
    }
    return this.json({error:"Not found"},404);
  }

  async alarm(): Promise<void> {
    const active = await this.state.storage.get<boolean>("active");
    if (!active) return;
    const nowMs=Date.now();
    const d1QuotaBlockedUntil=await this.state.storage.get<number>("d1QuotaBlockedUntil");
    if(d1QuotaBlockedUntil&&nowMs<d1QuotaBlockedUntil){
      await this.state.storage.setAlarm(d1QuotaBlockedUntil);
      return;
    }
    if(d1QuotaBlockedUntil){
      await this.state.storage.delete("d1QuotaBlockedUntil");
      await this.state.storage.delete("lastD1QuotaError");
    }
    try {
      if (!this.env.HELIUS_API_KEY) throw new Error("HELIUS_API_KEY is not configured");
      const nowSeconds=Math.floor(nowMs/1000);
      const lastDiscoveryAttemptAt=await this.state.storage.get<number>("lastDiscoveryAttemptAt")??0;
      const lastDiscoveryErrorAt=await this.state.storage.get<number>("lastDiscoveryErrorAt")??0;
      const priorDiscoveryError=await this.state.storage.get<string>("lastDiscoveryError");
      let discoveryHealthy=!priorDiscoveryError;
      const discoveryRetryAllowed=!lastDiscoveryAttemptAt||nowMs-lastDiscoveryAttemptAt>=6*60*60*1000;
      if(discoveryRetryAllowed){
        await this.state.storage.put("lastDiscoveryAttemptAt",nowMs);
        try{
          const discovery=await runProgramWalletDiscovery(this.env.DB,this.env.HELIUS_API_KEY,nowSeconds,1,250);
          await this.state.storage.put("lastDiscoveryRun",discovery);
          await this.state.storage.put("lastDiscoveryAt",nowMs);
          await this.state.storage.put("lastDiscoveryComplete",discovery.complete);
          await this.state.storage.delete("lastDiscoveryError");
          await this.state.storage.delete("lastDiscoveryErrorAt");
          discoveryHealthy=true;
          try{
            await this.env.DB.prepare("DELETE FROM app_settings WHERE key='discovery_last_error'").run();
            await this.env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('discovery_last_success_at',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')")
              .bind(new Date(nowMs).toISOString()).run();
          }catch(diagnosticError){
            console.error("LONE_WOLF_DISCOVERY_DIAGNOSTIC_WRITE_FAILED",{
              message:diagnosticError instanceof Error?diagnosticError.message:"Discovery diagnostic persistence failed"
            });
          }
        }catch(error){
          if(this.isD1QuotaError(error)){await this.deferUntilD1Reset(nowMs,error);return;}
          discoveryHealthy=false;
          const raw=error instanceof Error?error.message:"Wallet discovery failed";
          const message=raw.replace(/api-key=[^&\\s]+/gi,"api-key=[redacted]").replace(/Bearer +[^ ]+/gi,"Bearer [redacted]").slice(0,500);
          await this.state.storage.put("lastDiscoveryError",message);
          await this.state.storage.put("lastDiscoveryErrorAt",nowMs);
          console.error("LONE_WOLF_BACKGROUND_DISCOVERY_FAILED",{message,at:new Date(nowMs).toISOString()});
          try{
            await this.env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('discovery_last_error',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')")
              .bind(message).run();
          }catch(diagnosticError){
            console.error("LONE_WOLF_DISCOVERY_DIAGNOSTIC_WRITE_FAILED",{
              message:diagnosticError instanceof Error?diagnosticError.message:"Discovery diagnostic persistence failed"
            });
          }
        }
      }
      let corePipelineHealthy=discoveryHealthy;
      const lastAutoMonitoringAt=await this.state.storage.get<number>("lastAutoMonitoringAt")??0;
      if(!lastAutoMonitoringAt||nowMs-lastAutoMonitoringAt>=6*60*60*1000){
        try{
          const monitoring=await promoteDiscoveredWalletCandidates(this.env.DB,100);
          await this.state.storage.put("lastAutoMonitoring",monitoring);
          await this.state.storage.put("lastAutoMonitoringAt",nowMs);
          await this.state.storage.delete("lastAutoMonitoringError");
        }catch(error){
          if(this.isD1QuotaError(error)){await this.deferUntilD1Reset(nowMs,error);return;}
          corePipelineHealthy=false;
          await this.state.storage.put("lastAutoMonitoringError",error instanceof Error?error.message:"Automatic candidate monitoring failed");
        }
      }
      let backfillResult:WatchlistBackfillResult={walletsScanned:0,pagesScanned:0,transactionsSeen:0,normalizedEvents:0,acceptedTrades:0,completeWallets:0,completedWallets:[],errors:[]};
      const backfillAttemptAt=Date.now();
      await this.state.storage.put("lastBackfillAttemptAt",backfillAttemptAt);
      try{
        await this.env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('backfill_last_attempt_at',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')")
          .bind(new Date(backfillAttemptAt).toISOString()).run();
      }catch(diagnosticError){
        console.error("LONE_WOLF_BACKFILL_DIAGNOSTIC_WRITE_FAILED",{message:diagnosticError instanceof Error?diagnosticError.message:"Backfill attempt diagnostic persistence failed"});
      }
      const historicalPriceProvider=this.env.BIRDEYE_API_KEY?new BirdeyeHistoricalPriceClient({apiKey:this.env.BIRDEYE_API_KEY}):undefined;
      try{
        const result=await runWatchlistBackfill(this.env.DB,this.env.HELIUS_API_KEY,nowSeconds,1,historicalPriceProvider,2);
        const backfillQuotaError=result.errors?.find(item=>this.isD1QuotaError(item.error));
        if(backfillQuotaError){await this.deferUntilD1Reset(nowMs,backfillQuotaError.error);return;}
        backfillResult=result;
        await this.state.storage.put("lastRun",result);
        if(Array.isArray(result.errors)&&result.errors.length>0){
          corePipelineHealthy=false;
          const message=(result.errors.length+" wallet backfill error(s): "+result.errors.slice(0,3).map(item=>item.walletAddress+": "+item.error).join(" | ")).replace(/api-key=[^&\\s]+/gi,"api-key=[redacted]").slice(0,500);
          await this.state.storage.put("lastBackfillError",message);
          try{
            await this.env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('backfill_last_error',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')")
              .bind(message).run();
          }catch(diagnosticError){
            console.error("LONE_WOLF_BACKFILL_DIAGNOSTIC_WRITE_FAILED",{message:diagnosticError instanceof Error?diagnosticError.message:"Backfill error diagnostic persistence failed"});
          }
        }else{
          await this.state.storage.delete("lastBackfillError");
          try{
            await this.env.DB.prepare("DELETE FROM app_settings WHERE key='backfill_last_error'").run();
            await this.env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('backfill_last_success_at',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')")
              .bind(new Date(Date.now()).toISOString()).run();
          }catch(diagnosticError){
            console.error("LONE_WOLF_BACKFILL_DIAGNOSTIC_WRITE_FAILED",{message:diagnosticError instanceof Error?diagnosticError.message:"Backfill success diagnostic persistence failed"});
          }
        }
      }catch(error){
        if(this.isD1QuotaError(error)){await this.deferUntilD1Reset(nowMs,error);return;}
        corePipelineHealthy=false;
        const message=(error instanceof Error?error.message:"Watchlist backfill failed").replace(/api-key=[^&\\s]+/gi,"api-key=[redacted]").slice(0,500);
        await this.state.storage.put("lastBackfillError",message);
        try{
          await this.env.DB.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES('backfill_last_error',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')")
            .bind(message).run();
        }catch(diagnosticError){
          console.error("LONE_WOLF_BACKFILL_DIAGNOSTIC_WRITE_FAILED",{message:diagnosticError instanceof Error?diagnosticError.message:"Backfill error diagnostic persistence failed"});
        }
      }
      try{
        const rebuild=await rebuildWalletPositions(this.env.DB,backfillResult.completedWallets,historicalPriceProvider?{historicalPriceProvider}:{});
        if((rebuild.errors??[]).some(item=>this.isD1QuotaError(item.error))){await this.deferUntilD1Reset(nowMs,(rebuild.errors??[]).find(item=>this.isD1QuotaError(item.error))!.error);return;}
        await this.state.storage.put("lastRebuild",rebuild);
        if(Array.isArray(rebuild.errors)&&rebuild.errors.length>0){
          corePipelineHealthy=false;
          await this.state.storage.put("lastRebuildError",rebuild.errors.length+" wallet rebuild error(s): "+rebuild.errors.slice(0,3).map(item=>item.walletAddress+": "+item.error).join(" | "));
        }else{
          await this.state.storage.delete("lastRebuildError");
        }
      }catch(error){
        if(this.isD1QuotaError(error)){await this.deferUntilD1Reset(nowMs,error);return;}
        corePipelineHealthy=false;
        await this.state.storage.put("lastRebuildError",error instanceof Error?error.message:"Position rebuild failed");
      }
      // Refresh every active watchlist wallet even after upstream ingestion or rebuild errors.
      let candidateRefreshSucceeded=false;
      try{
        const candidates=await refreshCandidateProfiles(this.env.DB,undefined,25);
        await this.state.storage.put("lastCandidateRefresh",candidates);
        await this.state.storage.delete("lastCandidateRefreshError");
        candidateRefreshSucceeded=true;
      }catch(error){
        if(this.isD1QuotaError(error)){await this.deferUntilD1Reset(nowMs,error);return;}
        corePipelineHealthy=false;
        await this.state.storage.put("lastCandidateRefreshError",error instanceof Error?error.message:"Candidate refresh failed");
      }
      if(candidateRefreshSucceeded){
        try{
          const following=await rebalanceFollowingTraders(this.env.DB);
          await this.state.storage.put("lastFollowingRebalance",following);
          await this.state.storage.delete("lastFollowingRebalanceError");
          if(!following.configured)corePipelineHealthy=false;
        }catch(error){
          if(this.isD1QuotaError(error)){await this.deferUntilD1Reset(nowMs,error);return;}
          corePipelineHealthy=false;
          await this.state.storage.put("lastFollowingRebalanceError",error instanceof Error?error.message:"Following rebalance failed");
        }
      }else{
        corePipelineHealthy=false;
      }
      const mode=await this.env.DB.prepare("SELECT value,enabled FROM risk_configuration WHERE key='mode'").first<{value:string;enabled:number}>();
      if(mode?.enabled===1&&mode.value==="paper"&&!corePipelineHealthy){
        await this.state.storage.put("lastPaperSignalError","Core ingestion, rebuild, qualification, or following stage failed; paper signal processing was skipped");
      }else if(mode?.enabled===1&&mode.value==="paper"){
        if(!this.env.JUPITER_API_KEY||!this.env.BIRDEYE_API_KEY){
          const missing=[!this.env.JUPITER_API_KEY?"JUPITER_API_KEY":"",!this.env.BIRDEYE_API_KEY?"BIRDEYE_API_KEY":""].filter(Boolean).join(", ");
          await this.state.storage.put("lastPaperSignalError",missing+" is required for quote pricing, token safety and event-time source equity");
        }else{
          try{
            const context=await createPaperRuntimeContext(this.env.DB,this.env.JUPITER_API_KEY,this.env.BIRDEYE_API_KEY);
            const sourceEquity=BirdeyeEventTimeSourceEquityService.fromApiKey(this.env.DB,this.env.BIRDEYE_API_KEY);
            try{
              await refreshPaperPortfolioRiskSnapshot(context.runtime,this.env.DB,context.quotes,{
                quoteMint:context.configuration.quoteMint,
                maxQuoteAgeMs:context.configuration.execution.maxQuoteAgeMs,
                simulatedSlippageBps:context.configuration.execution.simulatedSlippageBps,
                feeBps:context.configuration.execution.feeBps,
                fixedFeeQuote:context.configuration.execution.fixedFeeQuote,
                maxPriceImpactFraction:context.configuration.execution.maxPriceImpactFraction
              },nowMs);
              await this.state.storage.delete("lastPaperRiskMarkError");
            }catch(error){
              await this.state.storage.put("lastPaperRiskMarkError",error instanceof Error?error.message:"Paper portfolio mark failed");
            }
            try{
              const exits=await processDisqualificationExits({db:this.env.DB,context,nowMs,maxPositions:20});
              await this.state.storage.put("lastPaperDisqualificationExitRun",exits);
              const pendingExits=await this.env.DB.prepare("SELECT COUNT(*) AS count FROM paper_disqualification_exits WHERE status='retry'").first<{count:number}>();
              const pendingExitCount=pendingExits?.count??0;
              if(pendingExitCount>0){
                const detail=exits.errors.slice(0,2).map(item=>item.traderAddress+"/"+item.tokenMint+": "+item.error).join(" | ");
                await this.state.storage.put("lastPaperDisqualificationExitError",pendingExitCount+" disqualification exit(s) remain pending"+(detail?": "+detail:""));
              }else{
                await this.state.storage.delete("lastPaperDisqualificationExitError");
              }
            }catch(error){
              await this.state.storage.put("lastPaperDisqualificationExitError",error instanceof Error?error.message:"Paper disqualification exit processor failed");
            }
            const paper=await processPaperCopySignals({db:this.env.DB,context,sourceEquity,nowMs,maxEvents:20});
            await this.state.storage.put("lastPaperSignalRun",paper);
            const pendingRetries=await this.env.DB.prepare("SELECT COUNT(*) AS count FROM paper_signal_attempts a JOIN ingestion_events e ON e.event_id=a.event_id WHERE a.status='retry' AND e.processed=0").first<{count:number}>();
            if((pendingRetries?.count??0)>0){
              const detail=paper.errors.slice(0,2).map(item=>item.eventId+": "+item.error).join(" | ");
              await this.state.storage.put("lastPaperSignalError",(pendingRetries?.count??0)+" source signal(s) remain in retry backoff"+(detail?": "+detail:""));
            }else{
              await this.state.storage.delete("lastPaperSignalError");
            }
          }catch(error){
            await this.state.storage.put("lastPaperSignalError",error instanceof Error?error.message:"Paper signal processor failed");
          }
        }
      }else{
        await this.state.storage.delete("lastPaperSignalError");
      }
      await this.state.storage.delete("lastError");
    } catch (error) {
      if(this.isD1QuotaError(error)){await this.deferUntilD1Reset(Date.now(),error);return;}
      await this.state.storage.put("lastError",error instanceof Error?error.message:"Unknown engine error");
    }
    if (await this.state.storage.get<boolean>("active")) {
      let nextDelayMs=15*60_000;
      try{
        const mode=await this.env.DB.prepare("SELECT value FROM risk_configuration WHERE key='mode' AND enabled=1").first<{value:string}>();
        if(mode?.value==="paper")nextDelayMs=60_000;
        await this.state.storage.delete("lastScheduleError");
      }catch(error){
        // Keep the observe-mode interval as a safe fallback when D1 cannot provide the mode.
        await this.state.storage.put("lastScheduleError",error instanceof Error?error.message:"Unable to read engine mode for next alarm");
      }
      try{
        await this.state.storage.setAlarm(Date.now()+nextDelayMs);
        await this.state.storage.delete("lastAlarmError");
      }catch(error){
        await this.state.storage.put("lastAlarmError",error instanceof Error?error.message:"Unable to schedule next engine alarm");
      }
    }
  }

  private isD1QuotaError(error:unknown):boolean {
    const message=error instanceof Error?error.message:String(error??"");
    return /exceeded D1's free tier daily row (?:read|write) limit/i.test(message);
  }

  private async deferUntilD1Reset(nowMs:number,error:unknown):Promise<void> {
    const now=new Date(nowMs);
    const resumeAt=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+1,0,1,0,0);
    const message=(error instanceof Error?error.message:String(error??"D1 daily quota exceeded")).slice(0,500);
    await this.state.storage.put("d1QuotaBlockedUntil",resumeAt);
    await this.state.storage.put("lastD1QuotaError",message);
    await this.state.storage.setAlarm(resumeAt);
    console.error("LONE_WOLF_D1_QUOTA_CIRCUIT_BREAKER",{message,resumeAt:new Date(resumeAt).toISOString()});
  }

  private async status(): Promise<Record<string,unknown>> {
    return {
      active: await this.state.storage.get<boolean>("active") ?? false,
      lastRun: await this.state.storage.get("lastRun") ?? null,
      lastBackfillAttemptAt: await this.state.storage.get<number>("lastBackfillAttemptAt") ?? null,
      d1QuotaBlockedUntil: await this.state.storage.get<number>("d1QuotaBlockedUntil") ?? null,
      lastD1QuotaError: await this.state.storage.get<string>("lastD1QuotaError") ?? null,
      lastD1QuotaError: await this.state.storage.get<string>("lastD1QuotaError") ?? null,
      lastBackfillError: await this.state.storage.get<string>("lastBackfillError") ?? null,
      lastRebuildError: await this.state.storage.get<string>("lastRebuildError") ?? null,
      lastCandidateRefreshError: await this.state.storage.get<string>("lastCandidateRefreshError") ?? null,
      lastFollowingRebalanceError: await this.state.storage.get<string>("lastFollowingRebalanceError") ?? null,
      lastDiscoveryRun: await this.state.storage.get("lastDiscoveryRun") ?? null,
      lastDiscoveryAttemptAt: await this.state.storage.get<number>("lastDiscoveryAttemptAt") ?? null,
      lastDiscoveryAt: await this.state.storage.get<number>("lastDiscoveryAt") ?? null,
      lastDiscoveryComplete: await this.state.storage.get<boolean>("lastDiscoveryComplete") ?? false,
      lastDiscoveryErrorAt: await this.state.storage.get<number>("lastDiscoveryErrorAt") ?? null,
      lastDiscoveryError: await this.state.storage.get<string>("lastDiscoveryError") ?? null,
      lastAutoMonitoring: await this.state.storage.get("lastAutoMonitoring") ?? null,
      lastAutoMonitoringError: await this.state.storage.get<string>("lastAutoMonitoringError") ?? null,
      lastRebuild: await this.state.storage.get("lastRebuild") ?? null,
      lastCandidateRefresh: await this.state.storage.get("lastCandidateRefresh") ?? null,
      lastFollowingRebalance: await this.state.storage.get("lastFollowingRebalance") ?? null,
      lastPaperSignalRun: await this.state.storage.get("lastPaperSignalRun") ?? null,
      lastPaperSignalError: await this.state.storage.get<string>("lastPaperSignalError") ?? null,
      lastPaperRiskMarkError: await this.state.storage.get<string>("lastPaperRiskMarkError") ?? null,
      lastPaperDisqualificationExitRun: await this.state.storage.get("lastPaperDisqualificationExitRun") ?? null,
      lastPaperDisqualificationExitError: await this.state.storage.get<string>("lastPaperDisqualificationExitError") ?? null,
      lastError: await this.state.storage.get<string>("lastError") ?? null,
      lastScheduleError: await this.state.storage.get<string>("lastScheduleError") ?? null,
      lastAlarmError: await this.state.storage.get<string>("lastAlarmError") ?? null,
      mode: (await this.env.DB.prepare("SELECT value FROM risk_configuration WHERE key='mode' AND enabled=1").first<{value:string}>())?.value ?? "observe",
      liveExecutionAvailable: false,
      paperExecutionAvailable: false
    };
  }

  private json(body: unknown,status=200): Response {
    return new Response(JSON.stringify(body),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
  }
}
