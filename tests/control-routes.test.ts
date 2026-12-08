import {describe,expect,it,vi} from "vitest";
import worker from "../src/worker/index.js";

function environment(options:{batchFails?:boolean;auditFails?:boolean}={}){
 const writes:string[]=[];
 const db:any={prepare:(sql:string)=>{
  const statement:any={
   bind(){return statement;},
   async first(){return sql.includes("risk_configuration")?{value:"paper"}:null;},
   async all(){return {results:[]};},
   async run(){if(options.auditFails&&sql.includes("INSERT INTO audit_log"))throw new Error("audit store unavailable");writes.push(sql);return {meta:{changes:1}};}
  };
  return statement;
 }};
 const engineFetch=vi.fn(async()=>new Response(JSON.stringify({ok:true,message:"scheduled"}),{status:200,headers:{"content-type":"application/json"}}));
 db.batch=vi.fn(async(statements:any[])=>{if(options.batchFails)throw new Error("D1 batch unavailable");for(const statement of statements)await statement.run();return [];});
 const env={DB:db,ADMIN_TOKEN:"test-admin-token",ENGINE:{idFromName:vi.fn(()=> "primary"),get:vi.fn(()=>({fetch:engineFetch}))}};
 return {env,writes,engineFetch};
}
async function call(env:any,path:string,body:unknown={}){
 return worker.fetch(new Request("https://lonewolf"+path,{method:"POST",headers:{authorization:"Bearer test-admin-token","content-type":"application/json"},body:JSON.stringify(body)}),env as any);
}
describe("operator API authentication boundary",()=>{
 it("fails protected controls closed when ADMIN_TOKEN is missing",async()=>{
  const {env,writes}=environment();
  const response=await worker.fetch(new Request("https://lonewolf/api/control/stop",{method:"POST"}),{...env,ADMIN_TOKEN:undefined} as any);
  expect(response.status).toBe(503);
  expect(writes).toEqual([]);
 });
 it("rejects an incorrect bearer token without writing state",async()=>{
  const {env,writes}=environment();
  const response=await worker.fetch(new Request("https://lonewolf/api/control/stop",{method:"POST",headers:{authorization:"Bearer incorrect"}}),env as any);
  expect(response.status).toBe(401);
  expect(writes).toEqual([]);
 });
 it("keeps the public health response to booleans and non-secret status",async()=>{
  const {env}=environment();
  const secured={...env,HELIUS_API_KEY:"helius-secret-value",JUPITER_API_KEY:"jupiter-secret-value",BIRDEYE_API_KEY:"birdeye-secret-value"};
  const response=await worker.fetch(new Request("https://lonewolf/api/health"),secured as any);
  const body=await response.json() as any;
  expect(response.status).toBe(200);
  expect(JSON.stringify(body)).not.toContain("secret-value");
  expect(body.setup.adminTokenConfigured).toBe(true);
  expect(body.setup.heliusKeyConfigured).toBe(true);
  expect(body.setup.jupiterKeyConfigured).toBe(true);
  expect(body.setup.birdeyeKeyConfigured).toBe(true);
 });
});

describe("global stop operator routes",()=>{
 it("engages the stop and wakes the active engine immediately",async()=>{
  const {env,writes,engineFetch}=environment();
  const response=await call(env,"/api/control/stop");
  const result=await response.json() as any;
  expect(response.status).toBe(200);
  expect(result).toMatchObject({ok:true,engineWake:{ok:true}});
  expect(writes.some(sql=>sql.includes("trading_paused','1'"))).toBe(true);
  expect(engineFetch).toHaveBeenCalledOnce();
 });
 it("keeps the global stop engaged even if its audit write fails",async()=>{
  const {env,writes,engineFetch}=environment({auditFails:true});
  const response=await call(env,"/api/control/stop");
  const result=await response.json() as any;
  expect(response.status).toBe(200);
  expect(result.ok).toBe(true);
  expect(result.auditWarning).toContain("audit store unavailable");
  expect(writes.some(sql=>sql.includes("trading_paused','1'"))).toBe(true);
  expect(engineFetch).toHaveBeenCalledOnce();
 });
 it("does not change the global stop if the atomic state-and-audit batch fails",async()=>{
  const {env,writes,engineFetch}=environment({batchFails:true});
  const response=await call(env,"/api/control/resume",{confirmation:"RESUME LONE WOLF"});
  expect(response.status).toBe(500);
  expect(writes).toEqual([]);
  expect(engineFetch).not.toHaveBeenCalled();
 });
 it("requires the explicit resume phrase before clearing the stop",async()=>{
  const {env,writes,engineFetch}=environment();
  const response=await call(env,"/api/control/resume",{confirmation:"yes"});
  expect(response.status).toBe(400);
  expect(writes).toEqual([]);
  expect(engineFetch).not.toHaveBeenCalled();
 });
 it("clears the stop and wakes the engine after explicit confirmation",async()=>{
  const {env,writes,engineFetch}=environment();
  const response=await call(env,"/api/control/resume",{confirmation:"RESUME LONE WOLF"});
  const result=await response.json() as any;
  expect(response.status).toBe(200);
  expect(result).toMatchObject({ok:true,engineWake:{ok:true}});
  expect(result.message).toContain("paper mode");
  expect(writes.some(sql=>sql.includes("trading_paused','0'"))).toBe(true);
  expect(engineFetch).toHaveBeenCalledOnce();
 });
});
