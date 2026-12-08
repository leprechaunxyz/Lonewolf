import {describe,expect,it} from "vitest";
import {rebalanceFollowingTraders} from "../src/worker/following-service.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";

describe("following trader rebalance",()=>{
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
     if(sql.includes("FROM trader_profiles p"))return {results:[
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
