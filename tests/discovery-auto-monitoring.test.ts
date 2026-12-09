import {describe,expect,it} from "vitest";
import {promoteDiscoveredWalletCandidates} from "../src/worker/discovery-service.js";
import type {D1QueryBinding} from "../src/worker/helius-service.js";

function makeDb(){
 const evidence=[
  {wallet_address:"WalletCandidate111111111111111111111111",last_seen:300},
  {wallet_address:"WalletCandidate222222222222222222222222",last_seen:200},
  {wallet_address:"WalletCandidate333333333333333333333333",last_seen:100}
 ];
 const watchlist=new Map<string,{source:string;status:string}>([
  ["WalletCandidate333333333333333333333333",{source:"operator",status:"rejected"}]
 ]);
 const db={prepare:(sql:string)=>{
  let values:unknown[]=[];
  const statement:any={
   bind:(...args:unknown[])=>{values=args;return statement;},
   first:async()=>null,
   all:async()=>{
    if(sql.includes("wallet_discovery_evidence")&&sql.includes("NOT EXISTS")){
     const limit=Number(values[0]);
     return {results:evidence.filter(row=>!watchlist.has(row.wallet_address)).sort((a,b)=>b.last_seen-a.last_seen).slice(0,limit)};
    }
    return {results:[]};
   },
   run:async()=>{
    if(sql.includes("INSERT OR IGNORE INTO wallet_watchlist")){
     const address=String(values[0]);
     if(watchlist.has(address))return {meta:{changes:0}};
     watchlist.set(address,{source:"discovery",status:"active"});
     return {meta:{changes:1}};
    }
    return {meta:{changes:1}};
   }
  };
  return statement;
 }} as unknown as D1QueryBinding;
 return {db,watchlist};
}

describe("automatic discovered-wallet monitoring",()=>{
 it("adds discovered wallets to the monitored candidate pool without following them",async()=>{
  const {db,watchlist}=makeDb();
  const result=await promoteDiscoveredWalletCandidates(db,100);
  expect(result).toEqual({availableCandidates:2,newlyMonitored:2,batchLimit:100});
  expect(watchlist.get("WalletCandidate111111111111111111111111")).toEqual({source:"discovery",status:"active"});
  expect(watchlist.get("WalletCandidate222222222222222222222222")).toEqual({source:"discovery",status:"active"});
  expect(watchlist.get("WalletCandidate333333333333333333333333")).toEqual({source:"operator",status:"rejected"});
 });
 it("is idempotent and respects a bounded promotion batch",async()=>{
  const {db,watchlist}=makeDb();
  const first=await promoteDiscoveredWalletCandidates(db,1);
  const second=await promoteDiscoveredWalletCandidates(db,1);
  expect(first.newlyMonitored).toBe(1);
  expect(second.newlyMonitored).toBe(1);
  expect(watchlist.size).toBe(3);
  await expect(promoteDiscoveredWalletCandidates(db,0)).rejects.toThrow("batchLimit");
 });
});
