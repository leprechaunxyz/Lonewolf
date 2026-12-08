import {describe,expect,it} from "vitest";
import {rebalanceFollowingTraders} from "../src/worker/following-service.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";

describe("following trader rebalance",()=>{
 it("demotes existing followers when required rebalance configuration is missing",async()=>{
  const writes:string[]=[];
  const db={prepare:(sql:string)=>{
   const statement={
    bind(..._args:unknown[]){return statement;},
    async first<T>(){if(sql.includes("base_quote_mint"))return {value:"USDC"} as T;if(sql.includes("max_active_traders"))return null;return null;},
    async all<T>(){if(sql.includes("SELECT address FROM trader_profiles"))return {results:[{address:"old-wallet"}] as T[]};return {results:[] as T[]};},
    async run(){writes.push(sql);return {meta:{changes:1}};}
   };return statement;
  }} as unknown as D1QueryBinding;
  const result=await rebalanceFollowingTraders(db);
  expect(result.configured).toBe(false);
  expect(result.selected).toEqual([]);
  expect(result.demoted).toEqual(["old-wallet"]);
  expect(writes.some(sql=>sql.includes("UPDATE trader_profiles SET status='candidate'"))).toBe(true);
 });
 it("demotes existing followers when the configured active-trader cap is invalid",async()=>{
  const writes:string[]=[];
  const db={prepare:(sql:string)=>{
   const statement={
    bind(..._args:unknown[]){return statement;},
    async first<T>(){if(sql.includes("base_quote_mint"))return {value:"USDC"} as T;if(sql.includes("max_active_traders"))return {value:"0"} as T;return null;},
    async all<T>(){if(sql.includes("SELECT address FROM trader_profiles"))return {results:[{address:"old-wallet"}] as T[]};return {results:[] as T[]};},
    async run(){writes.push(sql);return {meta:{changes:1}};}
   };return statement;
  }} as unknown as D1QueryBinding;
  const result=await rebalanceFollowingTraders(db);
  expect(result.configured).toBe(false);
  expect(result.reason).toBe("max_active_traders_is_invalid");
  expect(result.selected).toEqual([]);
  expect(result.demoted).toEqual(["old-wallet"]);
  expect(writes.some(sql=>sql.includes("UPDATE trader_profiles SET status='candidate'"))).toBe(true);
 });
 it("demotes followers removed from the active watchlist or using another quote mint",async()=>{
  const prepared:string[]=[],writes:string[]=[];
  const db={prepare:(sql:string)=>{
   prepared.push(sql);
   const statement={
    bind(..._args:unknown[]){return statement;},
    async first<T>(){if(sql.includes("base_quote_mint"))return {value:"USDC"} as T;if(sql.includes("max_active_traders"))return {value:"3"} as T;return null;},
    async all<T>(){if(sql.includes("SELECT p.address FROM trader_profiles p"))return {results:[{address:"removed-wallet"},{address:"old-quote-wallet"}] as T[]};return {results:[] as T[]};},
    async run(){writes.push(sql);return {meta:{changes:2}};}
   };return statement;
  }} as unknown as D1QueryBinding;
  const result=await rebalanceFollowingTraders(db);
  expect(result.demoted).toEqual(["removed-wallet","old-quote-wallet"]);
  expect(prepared.some(sql=>sql.includes("NOT EXISTS")&&sql.includes("wallet_watchlist"))).toBe(true);
  expect(prepared.some(sql=>sql.includes("JOIN wallet_watchlist w")&&sql.includes("w.status='active'"))).toBe(true);
  expect(writes.some(sql=>sql.includes("quote_mint!=?")&&sql.includes("wallet_watchlist"))).toBe(true);
 });
 it("uses normalized base-quote risk state when selecting qualified traders",async()=>{
  const prepared:string[]=[];
  const db={prepare:(sql:string)=>{
   prepared.push(sql);
   const statement={
    bind(..._args:unknown[]){return statement;},
    async first<T>(){
     if(sql.includes("base_quote_mint"))return {value:"USDC"} as T;
     if(sql.includes("max_active_traders"))return {value:"3"} as T;
     return null;
    },
    async all<T>(){
     if(sql.includes("SELECT p.address FROM trader_profiles p"))return {results:[{address:"removed-wallet"}] as T[]};
     if(sql.includes("SELECT p.address,p.status"))return {results:[
      {address:"wallet-a",status:"candidate",qualification_status:"qualified",score:90,rolling_net_pnl:20,completed_trades:8,disqualified:0,history_complete:1}
     ] as T[]};
     return {results:[] as T[]};
    },
    async run(){return {meta:{changes:1}};}
   };
   return statement;
  }} as unknown as D1QueryBinding;

  const result=await rebalanceFollowingTraders(db);
  expect(result.selected).toEqual(["wallet-a"]);
  expect(prepared.some(sql=>sql.includes("LEFT JOIN trader_base_quote_risk_state")&&sql.includes("r.base_quote_mint=?"))).toBe(true);
 });
});
