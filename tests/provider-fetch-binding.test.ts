import {describe,expect,it,vi} from "vitest";
import {BirdeyeHistoricalPriceClient} from "../src/providers/birdeye/historical-price-client.js";
import {BirdeyeTokenSecurityClient} from "../src/providers/birdeye/token-security-client.js";
import {BirdeyeWalletNetWorthClient} from "../src/providers/birdeye/wallet-net-worth-client.js";
import {HeliusDasClient} from "../src/providers/helius/das-client.js";
import {HeliusParsedEventsClient} from "../src/providers/helius/parsed-events-client.js";
import {JupiterPriceClient} from "../src/providers/jupiter/price-client.js";
import {JupiterSwapQuoteClient} from "../src/providers/jupiter/swap-quote-client.js";
import {JupiterTokenClient} from "../src/providers/jupiter/token-client.js";

const MINT="So11111111111111111111111111111111111111112";
const response=(body:unknown)=>new Response(JSON.stringify(body),{status:200});

describe("Cloudflare Worker provider fetch binding",()=>{
 it("binds the platform fetch receiver for every provider client using the default fetch",async()=>{
  const fetchMock=vi.fn<typeof fetch>();
  vi.stubGlobal("fetch",fetchMock);
  try{
   fetchMock.mockResolvedValueOnce(response({data:[]}));
   await new HeliusParsedEventsClient({apiKey:"test",maxRetries:0}).scanAddress({address:"wallet",time:{gte:1,lt:2}});

   fetchMock.mockResolvedValueOnce(response({success:true,data:{value:1}}));
   await new BirdeyeHistoricalPriceClient({apiKey:"test"}).getHistoricalPriceUsd(MINT,Math.floor(Date.now()/1000)-60);

   fetchMock.mockResolvedValueOnce(response({success:true,data:{ownerAddress:null,freezeable:false,top10HolderPercent:10}}));
   await new BirdeyeTokenSecurityClient({apiKey:"test"}).getTokenSecurity(MINT);

   const now=Math.floor(Date.now()/1000);
   fetchMock.mockResolvedValueOnce(response({success:true,data:{items:[],total:0}}));
   await new BirdeyeWalletNetWorthClient({apiKey:"test"}).getHourlyNetWorthUsd("wallet",now-3600,now);

   fetchMock.mockResolvedValueOnce(response({result:{items:[],total:0}}));
   await new HeliusDasClient({apiKey:"test"}).getAssetsByOwner("wallet");

   fetchMock.mockResolvedValueOnce(response({[MINT]:{usdPrice:1}}));
   await new JupiterPriceClient().getPrices([MINT]);

   fetchMock.mockResolvedValueOnce(response({inAmount:"1",outAmount:"2",transaction:null}));
   await new JupiterSwapQuoteClient().getQuote({inputMint:"input",outputMint:"output",amount:"1"});

   fetchMock.mockResolvedValueOnce(response([{id:MINT,decimals:9}]));
   await new JupiterTokenClient().getTokenByMint(MINT);

   expect(fetchMock).toHaveBeenCalledTimes(8);
  }finally{
   vi.unstubAllGlobals();
  }
 });
});
