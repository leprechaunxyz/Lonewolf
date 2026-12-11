import {afterEach,describe,expect,it,vi} from "vitest";
import worker from "../src/worker/index.js";

function harness(rows:{key:string;value:string}[]){
 const statements:string[]=[];
 const wake=vi.fn(async()=>new Response(JSON.stringify({ok:true}),{status:200}));
 const env={
  DB:{prepare:(sql:string)=>{
   statements.push(sql);
   const statement:any={
    bind(){return statement;},
    async all(){return {results:rows};},
    async first(){return null;},
    async run(){return {meta:{changes:1}};}
   };
   return statement;
  }},
  ENGINE:{idFromName:()=> "primary",get:()=>({fetch:wake})}
 };
 const pending:Promise<unknown>[]=[];
 const ctx={waitUntil:(promise:Promise<unknown>)=>pending.push(promise)};
 return {env,ctx,pending,wake,statements};
}

describe("scheduled engine watchdog",()=>{
 afterEach(()=>vi.useRealTimers());
 it("wakes an active engine when the last successful pipeline activity is stale",async()=>{
  vi.useFakeTimers();
  const now=Date.parse("2026-12-11T22:20:00Z");
  vi.setSystemTime(now);
  const h=harness([{key:"discovery_last_success_at",value:new Date(now-18*60_000).toISOString()}]);
  worker.scheduled({scheduledTime:now},h.env as never,h.ctx);
  await Promise.all(h.pending);
  expect(h.wake).toHaveBeenCalledTimes(1);
  expect(h.statements.some(sql=>sql.includes("engine_watchdog_last_wake_at"))).toBe(true);
 });
 it("does not wake when discovery or backfill activity is recent",async()=>{
  vi.useFakeTimers();
  const now=Date.parse("2026-12-11T22:20:00Z");
  vi.setSystemTime(now);
  const h=harness([{key:"backfill_last_attempt_at",value:new Date(now-5*60_000).toISOString()}]);
  worker.scheduled({scheduledTime:now},h.env as never,h.ctx);
  await Promise.all(h.pending);
  expect(h.wake).not.toHaveBeenCalled();
 });
 it("respects the watchdog wake cooldown",async()=>{
  vi.useFakeTimers();
  const now=Date.parse("2026-12-11T22:20:00Z");
  vi.setSystemTime(now);
  const h=harness([
   {key:"discovery_last_success_at",value:new Date(now-25*60_000).toISOString()},
   {key:"engine_watchdog_last_wake_at",value:new Date(now-5*60_000).toISOString()}
  ]);
  worker.scheduled({scheduledTime:now},h.env as never,h.ctx);
  await Promise.all(h.pending);
  expect(h.wake).not.toHaveBeenCalled();
 });
});
