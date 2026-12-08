import {describe,expect,it,vi} from "vitest";
import {ensurePaperRuntimeBaseline} from "../src/paper/baseline-service.js";
import type {PaperD1Database} from "../src/storage/d1-paper-store.js";
function database(initial:{baseline?:any;fills?:number}={}){
 let baseline=initial.baseline??null;const fills=initial.fills??0;const calls:string[]=[];
 const db={prepare:(sql:string)=>{
  let args:unknown[]=[];
  return {
   bind(...values:unknown[]){args=values;return this},
   async first<T>():Promise<T|null>{
    if(sql.includes("FROM paper_runtime_baseline"))return baseline as T|null;
    if(sql.includes("COUNT(*) AS count FROM paper_fills"))return {count:fills} as T;
    return null;
   },
   async run(){
    calls.push(sql);
    if(sql.includes("INSERT OR IGNORE INTO paper_runtime_baseline")&&!baseline)baseline={quote_mint:args[1],initial_capital_quote:args[2]};
    return {meta:{changes:1}};
   },
   async all<T>(){return {results:[]} as {results?:T[]}}
  };
 }} as unknown as PaperD1Database;
 return {db,calls,getBaseline:()=>baseline};
}
const requested={quoteMint:"USDC",initialCapitalQuote:1000};
describe("paper runtime baseline",()=>{
 it("persists the initial quote and capital before the first fill",async()=>{
  const memory=database();
  await expect(ensurePaperRuntimeBaseline(memory.db,requested)).resolves.toBeUndefined();
  expect(memory.getBaseline()).toEqual({quote_mint:"USDC",initial_capital_quote:1000});
  expect(memory.calls).toHaveLength(1);
 });
 it("accepts the original baseline but rejects quote or capital changes",async()=>{
  const memory=database({baseline:{quote_mint:"USDC",initial_capital_quote:1000},fills:10});
  await expect(ensurePaperRuntimeBaseline(memory.db,requested)).resolves.toBeUndefined();
  await expect(ensurePaperRuntimeBaseline(memory.db,{quoteMint:"SOL",initialCapitalQuote:1000})).rejects.toThrow("frozen");
  await expect(ensurePaperRuntimeBaseline(memory.db,{quoteMint:"USDC",initialCapitalQuote:2000})).rejects.toThrow("frozen");
 });
 it("refuses to infer the baseline after fills already exist",async()=>{
  const memory=database({fills:1});
  await expect(ensurePaperRuntimeBaseline(memory.db,requested)).rejects.toThrow("original runtime baseline is missing");
  expect(memory.calls).toHaveLength(0);
 });
 it("validates the baseline before writing",async()=>{
  const memory=database();
  await expect(ensurePaperRuntimeBaseline(memory.db,{quoteMint:"",initialCapitalQuote:100})).rejects.toThrow("valid quote mint");
  await expect(ensurePaperRuntimeBaseline(memory.db,{quoteMint:"USDC",initialCapitalQuote:0})).rejects.toThrow("valid quote mint");
 });
});
