import {describe,expect,it,vi} from "vitest";
import worker from "../src/worker/index.js";

function environment(options:{walletExists?:boolean}={}){
 const writes:string[]=[];
 const db={prepare:(sql:string)=>{
  const statement:any={
   bind(){return statement;},
   async first(){return sql.includes("FROM wallet_watchlist")&&options.walletExists!==false?{wallet_address:"So11111111111111111111111111111111111111112"}:null;},
   async all(){return {results:[]};},
   async run(){writes.push(sql);return {meta:{changes:1}};}
  };
  return statement;
 }};
 const engineFetch=vi.fn(async()=>new Response(JSON.stringify({ok:true,message:"scheduled"}),{status:200,headers:{"content-type":"application/json"}}));
 const env={DB:db,ADMIN_TOKEN:"test-admin-token",ENGINE:{idFromName:vi.fn(()=> "primary"),get:vi.fn(()=>({fetch:engineFetch}))}};
 return {env,writes,engineFetch};
}
const wallet="So11111111111111111111111111111111111111112";
async function call(env:any,body:unknown){
 return worker.fetch(new Request("https://lonewolf/api/watchlist",{method:"PATCH",headers:{authorization:"Bearer test-admin-token","content-type":"application/json"},body:JSON.stringify(body)}),env as any);
}
describe("watchlist operator status route",()=>{
 it("updates status, records an audit event and wakes the active engine",async()=>{
  const {env,writes,engineFetch}=environment();
  const response=await call(env,{walletAddress:wallet,status:"paused"});
  const result=await response.json() as any;
  expect(response.status).toBe(200);
  expect(result).toMatchObject({ok:true,walletAddress:wallet,status:"paused",engineWake:{ok:true}});
  expect(writes.some(sql=>sql.includes("UPDATE wallet_watchlist SET status=?"))).toBe(true);
  expect(writes.some(sql=>sql.includes("INSERT INTO audit_log"))).toBe(true);
  expect(engineFetch).toHaveBeenCalledOnce();
 });
 it("adds a monitored wallet and wakes the active engine",async()=>{
  const {env,writes,engineFetch}=environment();
  const response=await worker.fetch(new Request("https://lonewolf/api/watchlist",{method:"POST",headers:{authorization:"Bearer test-admin-token","content-type":"application/json"},body:JSON.stringify({address:wallet,label:"test"})}),env as any);
  const result=await response.json() as any;
  expect(response.status).toBe(200);
  expect(result).toMatchObject({ok:true,engineWake:{ok:true}});
  expect(writes.some(sql=>sql.includes("INSERT INTO wallet_watchlist"))).toBe(true);
  expect(engineFetch).toHaveBeenCalledOnce();
 });
 it("rejects invalid watchlist statuses",async()=>{
  const {env,writes,engineFetch}=environment();
  const response=await call(env,{walletAddress:wallet,status:"deleted"});
  expect(response.status).toBe(400);
  expect(writes).toEqual([]);
  expect(engineFetch).not.toHaveBeenCalled();
 });
 it("does not update a wallet that is not on the watchlist",async()=>{
  const {env,writes,engineFetch}=environment({walletExists:false});
  const response=await call(env,{walletAddress:wallet,status:"rejected"});
  expect(response.status).toBe(404);
  expect(writes).toEqual([]);
  expect(engineFetch).not.toHaveBeenCalled();
 });
});
