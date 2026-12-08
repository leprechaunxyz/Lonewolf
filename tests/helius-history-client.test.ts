import {describe,expect,it,vi} from "vitest";
import {HeliusParsedEventsClient} from "../src/providers/helius/parsed-events-client.js";
describe("Helius Parsed Events history",()=>{
 it("requests complete chronological parsed wallet history",async()=>{
  const fetchMock=vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({data:[{signature:"s",parserStatus:"OK",parsed:{slot:1}}],paginationToken:"cursor"}),{status:200}));
  const client=new HeliusParsedEventsClient({apiKey:"test",fetchImpl:fetchMock});
  const page=await client.getTransactionHistory({address:"wallet",blockTimeGte:0,blockTimeLte:1000,sortOrder:"asc",status:"succeeded",limit:100,tokenAccounts:"balanceChanged"});
  expect(page.paginationToken).toBe("cursor");
  expect(String(fetchMock.mock.calls[0]?.[0])).toContain("/v1/parsed-events/transaction-history");
  const body=JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
  expect(body).toMatchObject({address:"wallet",blockTimeGte:0,blockTimeLte:1000,sortOrder:"asc",status:"succeeded",tokenAccounts:"balanceChanged"});
  expect(body.match).toBeUndefined();
 });
 it("rejects invalid time bounds",async()=>{
  const client=new HeliusParsedEventsClient({apiKey:"test",fetchImpl:vi.fn<typeof fetch>()});
  await expect(client.getTransactionHistory({address:"wallet",blockTimeGte:100,blockTimeLte:100})).rejects.toThrow(/earlier/);
 });
});
