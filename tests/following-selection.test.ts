import {describe,expect,it} from "vitest";
import {selectFollowingTraders,type RebalanceCandidate} from "../src/analytics/following-selection.js";
const candidate=(address:string,score:number,status="candidate",overrides:Partial<RebalanceCandidate>={}):RebalanceCandidate=>({
 address,status,qualification_status:"qualified",score,rolling_net_pnl:score,completed_trades:10,disqualified:0,history_complete:1,...overrides
});
describe("bounded following selection",()=>{
 it("selects only the highest-ranked qualified traders up to the configured cap",()=>{
  const result=selectFollowingTraders([candidate("a",10),candidate("b",30),candidate("c",20),candidate("d",40)],2);
  expect(result.selected).toEqual(["d","b"]);
  expect(result.eligible).toBe(4);
  expect(result.demoted).toEqual([]);
 });
 it("demotes previously followed traders who are disqualified, incomplete, or outside the cap",()=>{
  const result=selectFollowingTraders([
   candidate("best",100),candidate("old",50,"following"),
   candidate("bad",200,"following",{disqualified:1}),
   candidate("incomplete",300,"following",{history_complete:0}),
   candidate("unqualified",400,"following",{qualification_status:"not_qualified"})
  ],1);
  expect(result.selected).toEqual(["best"]);
  expect(result.demoted.sort()).toEqual(["bad","incomplete","old","unqualified"]);
 });
 it("uses deterministic address ordering for exact score ties",()=>{
  const result=selectFollowingTraders([candidate("z",10),candidate("a",10)],1);
  expect(result.selected).toEqual(["a"]);
 });
 it("rejects invalid caps and duplicate candidate addresses",()=>{
  expect(()=>selectFollowingTraders([],0)).toThrow();
  expect(()=>selectFollowingTraders([candidate("a",1),candidate("a",2)],1)).toThrow(/unique/);
 });
});
