// @ts-ignore Node.js built-in typings are not part of the Worker-only TypeScript environment.
import {readFile} from "node:fs/promises";
import {describe,expect,it} from "vitest";

describe("Cloudflare deployment preflight script",()=>{
 it("uses a dedicated secrets endpoint and verifies required schema and safe mode",async()=>{
  const source=await readFile(new URL("../scripts/deploy-cloudflare.mjs",import.meta.url),"utf8");
  expect(source).toContain('const secretsPath="/accounts/"+accountId+"/workers/scripts/"+workerName+"/secrets";');
  expect(source).toContain("const secretsBefore=await api(secretsPath)");
  expect(source).toContain("const secretsAfter=await api(secretsPath)");
  expect(source).toContain("assertRequiredSchema(schema)");
  expect(source).toContain("\"paper_disqualification_exits\"");
  expect(source).toContain("max_drawdown_fraction <= 1");
  expect(source).toContain("apply migration 0019");
  expect(source).toContain('liveEnabled!=="0"');
  expect(source).toContain('mode!=="observe"||paused!=="1"');
 });
});
