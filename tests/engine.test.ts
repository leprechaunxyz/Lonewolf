import {beforeEach,describe,expect,it,vi} from "vitest";
const mocks=vi.hoisted(()=>({
 backfill:vi.fn(),discovery:vi.fn(),promoteCandidates:vi.fn(),rebuild:vi.fn(),candidates:vi.fn(),following:vi.fn(),
 createContext:vi.fn(),sourceEquity:vi.fn(),processSignals:vi.fn(),markPortfolio:vi.fn()
}));
vi.mock("../src/worker/helius-service.js",()=>({runWatchlistBackfill:mocks.backfill}));
vi.mock("../src/worker/discovery-service.js",()=>({runProgramWalletDiscovery:mocks.discovery,promoteDiscoveredWalletCandidates:mocks.promoteCandidates}));
vi.mock("../src/worker/rebuild-service.js",()=>({rebuildWalletPositions:mocks.rebuild}));
vi.mock("../src/worker/candidate-service.js",()=>({refreshCandidateProfiles:mocks.candidates}));
vi.mock("../src/worker/following-service.js",()=>({rebalanceFollowingTraders:mocks.following}));
vi.mock("../src/paper/runtime-factory.js",()=>({createPaperRuntimeContext:mocks.createContext}));
vi.mock("../src/paper/event-time-source-equity-service.js",()=>({BirdeyeEventTimeSourceEquityService:{fromApiKey:mocks.sourceEquity}}));
vi.mock("../src/paper/signal-processor.js",()=>({processPaperCopySignals:mocks.processSignals}));
vi.mock("../src/paper/risk-snapshot-service.js",()=>({refreshPaperPortfolioRiskSnapshot:mocks.markPortfolio}));
import {LoneWolfEngine} from "../src/worker/engine.js";
function harness(mode:"observe"|"paper"="observe",options:{active?:boolean;helius?:string;birdeye?:string;jupiter?:string;modeLookupFailsOnSecond?:boolean;pendingPaperRetries?:number;retryCountLookupFails?:boolean;alarmScheduleFails?:boolean}={}){
 const values=new Map<string,unknown>([["active",options.active??true]]);
 const alarms:number[]=[];
 const storage={
  get:vi.fn(async(key:string)=>values.get(key)),
  put:vi.fn(async(key:string,value:unknown)=>{values.set(key,value)}),
  delete:vi.fn(async(key:string)=>values.delete(key)),
  setAlarm:vi.fn(async(value:number|Date)=>{if(options.alarmScheduleFails)throw new Error("DO alarm storage unavailable");alarms.push(value instanceof Date?value.getTime():value)}),
  deleteAlarm:vi.fn(async()=>{})
 };
 let modeReads=0;
 const db={prepare:(sql:string)=>({
  bind(){return this},
  async first(){if(sql.includes("risk_configuration")){modeReads++;if(options.modeLookupFailsOnSecond&&modeReads===2)throw new Error("D1 mode lookup failed");return {value:mode,enabled:1};}if(sql.includes("paper_signal_attempts")){if(options.retryCountLookupFails)throw new Error("D1 retry count unavailable");return {count:options.pendingPaperRetries??0};}return null},
  async all(){return {results:[]}},
  async run(){return {meta:{changes:1}}}
 })};
 const engine=new LoneWolfEngine({storage} as any,{DB:db,HELIUS_API_KEY:options.helius??"helius",BIRDEYE_API_KEY:options.birdeye??"birdeye",JUPITER_API_KEY:options.jupiter??"jupiter"} as any);
 return {engine,storage,values,alarms};
}
beforeEach(()=>{
 vi.clearAllMocks();
 mocks.backfill.mockResolvedValue({completedWallets:["wallet"],walletsScanned:1});
 mocks.discovery.mockResolvedValue({complete:true,newEvidence:3,programsScanned:3});
 mocks.promoteCandidates.mockResolvedValue({availableCandidates:3,newlyMonitored:3,batchLimit:25});
 mocks.rebuild.mockResolvedValue({positionsWritten:1});
 mocks.candidates.mockResolvedValue({refreshed:1});
 mocks.following.mockResolvedValue({configured:true,selected:["wallet"]});
 mocks.createContext.mockResolvedValue({runtime:{},quotes:{},configuration:{quoteMint:"USDC",execution:{maxQuoteAgeMs:5000,simulatedSlippageBps:50,feeBps:10,fixedFeeQuote:0.001,maxPriceImpactFraction:0.05}}});
 mocks.sourceEquity.mockReturnValue({resolve:vi.fn()});
 mocks.processSignals.mockResolvedValue({enabled:true,scanned:1,filled:1,skipped:0,retried:0,errors:[]});
 mocks.markPortfolio.mockResolvedValue({snapshot:{equityQuote:500},markPrices:{},asOf:Date.now()});
});
describe("LONE WOLF Durable Object engine",()=>{
 it("wakes an active engine promptly after an operating-mode change",async()=>{
  const {engine,storage,alarms}=harness("observe");
  const response=await engine.fetch(new Request("https://engine/wake",{method:"POST"}));
  expect(response.status).toBe(200);
  expect((await response.json()).ok).toBe(true);
  expect(storage.setAlarm).toHaveBeenCalledOnce();
  expect(alarms[0]).toBeGreaterThan(Date.now());
  expect(alarms[0]).toBeLessThan(Date.now()+2000);
 });
 it("records recurring alarm scheduling failures in engine status",async()=>{
  const {engine,values,alarms}=harness("observe",{alarmScheduleFails:true});
  await engine.alarm();
  expect(values.get("lastAlarmError")).toContain("DO alarm storage unavailable");
  expect(alarms).toHaveLength(0);
 });
 it("fails engine start closed when the initial alarm cannot be scheduled",async()=>{
  const {engine,values}=harness("observe",{alarmScheduleFails:true});
  const response=await engine.fetch(new Request("https://engine/start",{method:"POST"}));
  expect(response.status).toBe(503);
  expect((await response.json()).ok).toBe(false);
  expect(values.get("active")).toBe(false);
  expect(values.get("lastAlarmError")).toContain("DO alarm storage unavailable");
 });
 it("surfaces wake scheduling failures without pretending the engine was woken",async()=>{
  const {engine,values}=harness("observe",{alarmScheduleFails:true});
  const response=await engine.fetch(new Request("https://engine/wake",{method:"POST"}));
  expect(response.status).toBe(503);
  expect((await response.json()).ok).toBe(false);
  expect(values.get("lastAlarmError")).toContain("DO alarm storage unavailable");
 });
 it("does not schedule a wake for an inactive engine",async()=>{
  const {engine,storage}=harness("observe",{active:false});
  const response=await engine.fetch(new Request("https://engine/wake",{method:"POST"}));
  expect(response.status).toBe(409);
  expect(storage.setAlarm).not.toHaveBeenCalled();
 });
 it("does not run while the engine is inactive",async()=>{
  const {engine,storage}=harness("paper",{active:false});
  await engine.alarm();
  expect(mocks.backfill).not.toHaveBeenCalled();
  expect(mocks.discovery).not.toHaveBeenCalled();
  expect(storage.setAlarm).not.toHaveBeenCalled();
 });
 it("keeps the engine alarm loop alive when the final mode lookup fails",async()=>{
  const {engine,storage,values,alarms}=harness("observe",{modeLookupFailsOnSecond:true});
  await engine.alarm();
  expect(values.get("lastScheduleError")).toContain("D1 mode lookup failed");
  expect(alarms).toHaveLength(1);
  expect(alarms[0]).toBeGreaterThan(Date.now()+14*60_000);
  expect(storage.setAlarm).toHaveBeenCalledOnce();
 });
 it("runs observe ingestion and never initializes paper execution in observe mode",async()=>{
  const {engine,storage,values,alarms}=harness("observe");
  await engine.alarm();
  expect(mocks.discovery).toHaveBeenCalledWith(expect.anything(),"helius",expect.any(Number),1,250);
  expect(mocks.promoteCandidates).toHaveBeenCalledWith(expect.anything(),100);
  expect(mocks.backfill).toHaveBeenCalledOnce();
  expect(mocks.backfill).toHaveBeenCalledWith(expect.anything(),"helius",expect.any(Number),1,expect.anything(),2);
  expect(mocks.rebuild).toHaveBeenCalledWith(expect.anything(),["wallet"],expect.objectContaining({historicalPriceProvider:expect.anything()}));
  expect(mocks.candidates).toHaveBeenCalledWith(expect.anything(),undefined,25);
  expect(mocks.following).toHaveBeenCalledOnce();
  expect(mocks.createContext).not.toHaveBeenCalled();
  expect(values.get("lastError")).toBeUndefined();
  expect(values.get("lastDiscoveryRun")).toMatchObject({newEvidence:3});
  expect(values.get("lastDiscoveryComplete")).toBe(true);
  expect(alarms).toHaveLength(1);
  expect(alarms[0]).toBeGreaterThan(Date.now()+14*60_000);
 });

 it("continues qualification refresh after a watchlist backfill exception",async()=>{
  mocks.backfill.mockRejectedValue(new Error("Helius timeout"));
  const {engine,values}=harness("observe");
  await engine.alarm();
  expect(values.get("lastBackfillError")).toContain("Helius timeout");
  expect(mocks.rebuild).toHaveBeenCalledWith(expect.anything(),[],expect.anything());
  expect(mocks.candidates).toHaveBeenCalledWith(expect.anything(),undefined,25);
  expect(mocks.following).toHaveBeenCalledOnce();
 });
 it("blocks paper signals when a backfill completes with per-wallet errors",async()=>{
  mocks.backfill.mockResolvedValue({completedWallets:["wallet"],walletsScanned:1,errors:[{walletAddress:"wallet",error:"partial history"}]});
  const {engine,values}=harness("paper");
  await engine.alarm();
  expect(values.get("lastBackfillError")).toContain("partial history");
  expect(mocks.candidates).toHaveBeenCalledOnce();
  expect(mocks.processSignals).not.toHaveBeenCalled();
 });
 it("blocks paper signals when position rebuilding reports per-wallet errors",async()=>{
  mocks.rebuild.mockResolvedValue({errors:[{walletAddress:"wallet",error:"reconstruction failed"}]});
  const {engine,values}=harness("paper");
  await engine.alarm();
  expect(values.get("lastRebuildError")).toContain("reconstruction failed");
  expect(mocks.candidates).toHaveBeenCalledOnce();
  expect(mocks.processSignals).not.toHaveBeenCalled();
 });
 it("continues qualification refresh after a position rebuild exception but blocks paper signals",async()=>{
  mocks.rebuild.mockRejectedValue(new Error("D1 rebuild unavailable"));
  const {engine,values}=harness("paper");
  await engine.alarm();
  expect(values.get("lastRebuildError")).toContain("D1 rebuild unavailable");
  expect(mocks.candidates).toHaveBeenCalledOnce();
  expect(mocks.following).toHaveBeenCalledOnce();
  expect(mocks.createContext).not.toHaveBeenCalled();
  expect(mocks.processSignals).not.toHaveBeenCalled();
 });
 it("blocks paper signal processing when following configuration is incomplete",async()=>{
  mocks.following.mockResolvedValue({configured:false,selected:[],demoted:["wallet"]});
  const {engine,values}=harness("paper");
  await engine.alarm();
  expect(mocks.createContext).not.toHaveBeenCalled();
  expect(mocks.processSignals).not.toHaveBeenCalled();
  expect(values.get("lastPaperSignalError")).toContain("Core ingestion");
 });
 it("blocks paper signal processing when a core pipeline stage fails",async()=>{
  mocks.backfill.mockRejectedValue(new Error("Helius timeout"));
  const {engine,values}=harness("paper");
  await engine.alarm();
  expect(mocks.candidates).toHaveBeenCalledOnce();
  expect(mocks.following).toHaveBeenCalledOnce();
  expect(mocks.createContext).not.toHaveBeenCalled();
  expect(mocks.processSignals).not.toHaveBeenCalled();
  expect(values.get("lastPaperSignalError")).toContain("Core ingestion");
 });
 it("refreshes every watched trader even when no backfill completed",async()=>{
  mocks.backfill.mockResolvedValue({completedWallets:[],walletsScanned:1,errors:[{walletAddress:"wallet",error:"provider timeout"}]});
  const {engine}=harness("observe");
  await engine.alarm();
  expect(mocks.rebuild).toHaveBeenCalledWith(expect.anything(),[],expect.anything());
  expect(mocks.candidates).toHaveBeenCalledWith(expect.anything(),undefined,25);
  expect(mocks.following).toHaveBeenCalledOnce();
 });
 it("throttles completed discovery scans to one per six hours",async()=>{
  const {engine}=harness("observe");
  await engine.alarm();
  await engine.alarm();
  expect(mocks.discovery).toHaveBeenCalledOnce();
 });
 it("records discovery failures without stopping ingestion",async()=>{
  mocks.discovery.mockRejectedValue(new Error("Helius discovery unavailable"));
  const {engine,values}=harness("observe");
  await engine.alarm();
  expect(values.get("lastDiscoveryError")).toContain("Helius discovery unavailable");
  expect(mocks.backfill).toHaveBeenCalledOnce();
  expect(values.get("lastError")).toBeUndefined();
 });
 it("fails paper processing closed when automatic discovery fails",async()=>{
  mocks.discovery.mockRejectedValue(new Error("Helius discovery unavailable"));
  const {engine,values}=harness("paper");
  await engine.alarm();
  expect(values.get("lastDiscoveryError")).toContain("Helius discovery unavailable");
  expect(values.get("lastDiscoveryErrorAt")).toBeTypeOf("number");
  expect(values.get("lastPaperSignalError")).toContain("Core ingestion");
  expect(mocks.backfill).toHaveBeenCalledOnce();
  expect(mocks.candidates).toHaveBeenCalledOnce();
  expect(mocks.following).toHaveBeenCalledOnce();
  expect(mocks.createContext).not.toHaveBeenCalled();
  expect(mocks.processSignals).not.toHaveBeenCalled();
 });
 it("backs off discovery provider failures for six hours instead of retrying every engine cycle",async()=>{
  mocks.discovery.mockRejectedValue(new Error("Helius discovery unavailable"));
  const {engine,values}=harness("observe");
  await engine.alarm();
  await engine.alarm();
  expect(mocks.discovery).toHaveBeenCalledOnce();
  expect(values.get("lastDiscoveryErrorAt")).toBeTypeOf("number");
  expect(values.get("lastDiscoveryError")).toContain("Helius discovery unavailable");
 });

 
 it("throttles incomplete discovery scans to one attempt per six hours",async()=>{
  mocks.discovery.mockResolvedValue({complete:false,newEvidence:250,programsScanned:3});
  const {engine}=harness("observe");
  await engine.alarm();
  await engine.alarm();
  expect(mocks.discovery).toHaveBeenCalledOnce();
 });

 it("defers the engine until the next UTC reset when D1 daily quotas are exhausted",async()=>{
  mocks.discovery.mockRejectedValue(new Error("D1_ERROR: Your account has exceeded D1's free tier daily row read limit."));
  const {engine,values,alarms}=harness("observe");
  const now=Date.now();
  await engine.alarm();
  const blockedUntil=values.get("d1QuotaBlockedUntil") as number;
  expect(blockedUntil).toBeGreaterThan(now);
  expect(new Date(blockedUntil).toISOString()).toMatch(/T00:01:00\\.000Z$/);
  expect(values.get("lastD1QuotaError")).toContain("daily row read limit");
  expect(mocks.backfill).not.toHaveBeenCalled();
  expect(alarms).toEqual([blockedUntil]);
  await engine.alarm();
  expect(mocks.discovery).toHaveBeenCalledOnce();
  expect(alarms).toEqual([blockedUntil,blockedUntil]);
 });

 it("does not initialize paper processing without the required Birdeye credential",async()=>{
  const {engine,values,alarms}=harness("paper",{birdeye:""});
  await engine.alarm();
  expect(mocks.createContext).not.toHaveBeenCalled();
  expect(mocks.processSignals).not.toHaveBeenCalled();
  expect(values.get("lastPaperSignalError")).toContain("BIRDEYE_API_KEY");
  expect(alarms[0]).toBeGreaterThan(Date.now()+59_000);
  expect(alarms[0]).toBeLessThan(Date.now()+61_000);
 });
 it("runs the paper signal processor only after explicit paper mode and credentials",async()=>{
  const {engine,values,alarms}=harness("paper");
  await engine.alarm();
  expect(mocks.createContext).toHaveBeenCalledWith(expect.anything(),"jupiter","birdeye");
  expect(mocks.sourceEquity).toHaveBeenCalledWith(expect.anything(),"birdeye");
  expect(mocks.markPortfolio).toHaveBeenCalledWith(expect.anything(),expect.anything(),expect.anything(),expect.objectContaining({quoteMint:"USDC",maxQuoteAgeMs:5000,simulatedSlippageBps:50}),expect.any(Number));
  expect(mocks.processSignals).toHaveBeenCalledWith(expect.objectContaining({
   context:expect.anything(),nowMs:expect.any(Number),maxEvents:20
  }));
  expect(values.get("lastPaperSignalRun")).toMatchObject({filled:1});
  expect(values.get("lastPaperSignalError")).toBeUndefined();
  expect(alarms[0]).toBeGreaterThan(Date.now()+59_000);
  expect(alarms[0]).toBeLessThan(Date.now()+61_000);
 });
 it("keeps readiness blocked while durable source-signal retries remain pending",async()=>{
  mocks.processSignals.mockResolvedValue({enabled:true,scanned:1,filled:0,skipped:0,retried:1,errors:[{eventId:"event-1",error:"Birdeye timeout"}]});
  const {engine,values}=harness("paper",{pendingPaperRetries:2});
  await engine.alarm();
  expect(values.get("lastPaperSignalError")).toContain("2 source signal(s) remain in retry backoff");
  expect(values.get("lastPaperSignalError")).toContain("Birdeye timeout");
  expect(values.get("lastPaperSignalRun")).toMatchObject({retried:1});
 });
 it("clears the paper retry blocker only after no durable retries remain",async()=>{
  const {engine,values}=harness("paper",{pendingPaperRetries:0});
  values.set("lastPaperSignalError","1 source signal(s) remain in retry backoff");
  await engine.alarm();
  expect(values.get("lastPaperSignalError")).toBeUndefined();
 });
 it("records paper processor errors and keeps the safe polling loop alive",async()=>{
  mocks.processSignals.mockRejectedValue(new Error("D1 temporarily unavailable"));
  const {engine,values,alarms}=harness("paper");
  await engine.alarm();
  expect(values.get("lastPaperSignalError")).toContain("D1 temporarily unavailable");
  expect(alarms[0]).toBeGreaterThan(Date.now()+59_000);
  expect(alarms[0]).toBeLessThan(Date.now()+61_000);
 });

 it("does not initialize paper processing without the Jupiter quote API credential",async()=>{
  const {engine,values}=harness("paper",{jupiter:""});
  await engine.alarm();
  expect(mocks.createContext).not.toHaveBeenCalled();
  expect(mocks.processSignals).not.toHaveBeenCalled();
  expect(values.get("lastPaperSignalError")).toContain("JUPITER_API_KEY");
 });

 it("records portfolio mark failures without stopping paper signal processing",async()=>{
  mocks.markPortfolio.mockRejectedValue(new Error("Jupiter mark quote unavailable"));
  const {engine,values}=harness("paper");
  await engine.alarm();
  expect(values.get("lastPaperRiskMarkError")).toContain("Jupiter mark quote unavailable");
  expect(mocks.processSignals).toHaveBeenCalledOnce();
 });
});
