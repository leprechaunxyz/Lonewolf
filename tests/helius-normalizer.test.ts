import { describe, expect, it } from "vitest";
import { normalizeHeliusTransaction, NATIVE_SOL_MINT, WRAPPED_SOL_MINT } from "../src/providers/helius/normalize-transaction.js";

const base = {
  signature: "signature-1", slot: 100, blockTime: 1_700_000_000,
  transactionIndex: 2, summary: { type: "SWAP" },
  tokenTransfers: [
    { fromUserAccount: "wallet", mint: "USDC", tokenAmount: 50 },
    { toUserAccount: "wallet", mint: "TOKEN", tokenAmount: 100 }
  ]
};
const options = {
  walletAddress: "wallet", quoteMints: new Set(["USDC", NATIVE_SOL_MINT, WRAPPED_SOL_MINT]),
  feeToQuote: (_tx: unknown, _quote: string) => 0.02
};

describe("normalizeHeliusTransaction", () => {
  it("normalizes a clear buy from wallet balance deltas", () => {
    const result = normalizeHeliusTransaction(base, options);
    expect(result.acceptedAsTrade).toBe(true);
    expect(result.event).toMatchObject({
      classification: "swap_trade", side: "buy", tokenMint: "TOKEN",
      tokenAmount: 100, quoteMint: "USDC", quoteAmount: 50, feeQuoteAmount: 0.02,
      eventId: "signature-1:2:wallet"
    });
  });

  it("unwraps the Parsed Events TransactionResult wrapper", () => {
    const result = normalizeHeliusTransaction({
      signature: "wrapped-signature", slot: 123, blockTime: 1_700_000_100,
      transactionIndex: 4, parserStatus: "OK",
      parsed: {
        summary: { type: "SWAP" },
        tokenTransfers: [
          { fromUserAccount: "wallet", mint: "USDC", tokenAmount: 7 },
          { toUserAccount: "wallet", mint: "TOKEN", tokenAmount: 14 }
        ]
      }
    }, options);
    expect(result.event).toMatchObject({
      signature: "wrapped-signature", slot: 123, eventIndex: 4,
      classification: "swap_trade", side: "buy", tokenMint: "TOKEN", quoteMint: "USDC"
    });
  });

  it("supports Parsed Events timestamp and raw amount/decimals transfer fields", () => {
    const result = normalizeHeliusTransaction({
      signature: "parsed-fields", slot: 222, timestamp: 1_700_000_200,
      parserStatus: "OK",
      parsed: {
        summary: { type: "swap" },
        tokenTransfers: [
          { from: "wallet", mint: "USDC", amount: "2500000", decimals: 6 },
          { to: "wallet", mint: "TOKEN", amount: "500000000", decimals: 8 }
        ]
      }
    }, options);
    expect(result.event).toMatchObject({
      classification: "swap_trade", side: "buy", tokenAmount: 5,
      quoteAmount: 2.5, blockTime: 1_700_000_200
    });
  });


  it("uses Parsed Events swap input/output mints to resolve multi-hop routes",()=>{
    const wallet="wallet";
    const pumpMint="pump-token";
    const result=normalizeHeliusTransaction({
      signature:"multi-hop",slot:333,blockTime:1_700_000_300,fee:5000,
      summary:{type:"swap",parsedData:{input_mint:WRAPPED_SOL_MINT,output_mint:pumpMint,in_amount:"1500000000000",actual_out_amount:"64672839261950"}},
      tokenTransfers:[
        {fromUserAccount:wallet,toUserAccount:"router",mint:WRAPPED_SOL_MINT,rawTokenAmount:"1500000000000",decimals:9},
        {fromUserAccount:wallet,toUserAccount:"router",mint:"USDC",rawTokenAmount:"500000000",decimals:6},
        {fromUserAccount:"router",toUserAccount:wallet,mint:pumpMint,rawTokenAmount:"64672839261950",decimals:6}
      ]
    },{...options,feeToQuote:(_tx,_quote)=>0.000005});
    expect(result.acceptedAsTrade).toBe(true);
    expect(result.event).toMatchObject({
      classification:"swap_trade",side:"buy",quoteMint:WRAPPED_SOL_MINT,quoteAmount:1500,
      tokenMint:pumpMint,tokenAmount:64672839.26195,feeQuoteAmount:0.000005
    });
  });

  it("normalizes native SOL quote amounts from lamports", () => {
    const result = normalizeHeliusTransaction({
      ...base,
      tokenTransfers: [{ toUserAccount: "wallet", mint: "TOKEN", tokenAmount: 3 }],
      nativeTransfers: [{ fromUserAccount: "wallet", amount: 2_000_000_000 }]
    }, options);
    expect(result.event).toMatchObject({ side: "buy", quoteMint: NATIVE_SOL_MINT, quoteAmount: 2 });
  });

  it("does not treat a transfer as a trade", () => {
    const result = normalizeHeliusTransaction({ ...base, summary: { type: "TRANSFER" } }, options);
    expect(result.acceptedAsTrade).toBe(false);
    expect(result.event?.classification).toBe("transfer");
  });

  it("rejects ambiguous swaps and missing fee conversion", () => {
    const ambiguous = normalizeHeliusTransaction({
      ...base,
      tokenTransfers: [
        { fromUserAccount: "wallet", mint: "USDC", tokenAmount: 50 },
        { toUserAccount: "wallet", mint: "TOKEN", tokenAmount: 100 },
        { toUserAccount: "wallet", mint: "TOKEN2", tokenAmount: 1 }
      ]
    }, options);
    expect(ambiguous.acceptedAsTrade).toBe(false);
    const noFee = normalizeHeliusTransaction(base, { ...options, feeToQuote: () => undefined });
    expect(noFee.reason).toBe("network_fee_not_converted_to_quote_asset");
  });
});
