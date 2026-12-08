import {describe,expect,it,vi} from "vitest";
import worker from "../src/worker/index.js";

function environment(){
 const writes:string[]=[];
 const db={prepare:(sql:string)=>{
  const statement:any={
   bind(){return statement;},
   async first(){return sql.includes("risk_configuration")?{value:"paper"}:null;},
   async all(){return {results:[]};},
   async run(){writes.push(sql);return {meta:{changes:1}};}
  };
  return statement;
 }};
 const engineFetch=vi.fn(async()=>new Response(JSON.stringify({ok:true,message:"scheduled"}),{status:200,headers:{"content-type":"application/json"}}));
 const env={DB:db,ADMIN_TOKEN:"test-admin-token",ENGINE:{idFromName:vi.fn(()=> "primary"),get:vi.fn(()=>({fetch:engineFetch}))}};
 return {env,writes,engineFetch};
}
async function call(env:any,path:string,body:unknown={}){
 return worker.fetch(new Request("https://lonewolf"+path,{method:"POST",headers:{authorization:"Bearer test-admin-token","content-type":"application/json"},body:JSON.stringify(body)}),env as any);
}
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
