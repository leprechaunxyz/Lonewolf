import {D1PortfolioSnapshotStore,type PortfolioSnapshotDatabase, type StoredPortfolioSnapshot} from "../storage/d1-portfolio-snapshot-store.js";
export interface SourceEquityCheckpointRequest {
 traderAddress:string;
 quoteMint:string;
 eventTimeSeconds:number;
 maxCheckpointAgeSeconds:number;
}
export interface SourceEquityCheckpoint {
 traderAddress:string;
 quoteMint:string;
 eventTimeSeconds:number;
 checkpointAt:number;
 ageSeconds:number;
 equityQuote:number;
}
/** Uses only a verified snapshot at or before the source trade; never substitutes current equity. */
export async function getSourceEquityAtEventTime(
 db:PortfolioSnapshotDatabase,request:SourceEquityCheckpointRequest
):Promise<SourceEquityCheckpoint>{
 if(!request.traderAddress.trim()||!request.quoteMint.trim())throw new Error("Source trader and quote mint are required");
 if(!Number.isSafeInteger(request.eventTimeSeconds)||request.eventTimeSeconds<=0)throw new RangeError("eventTimeSeconds must be a positive Unix-second timestamp");
 if(!Number.isSafeInteger(request.maxCheckpointAgeSeconds)||request.maxCheckpointAgeSeconds<1)throw new RangeError("maxCheckpointAgeSeconds must be a positive integer");
 const eventTimeMs=request.eventTimeSeconds*1000;
 const snapshot:StoredPortfolioSnapshot|null=await new D1PortfolioSnapshotStore(db).getAtOrBefore(
  request.traderAddress,request.quoteMint,eventTimeMs,request.maxCheckpointAgeSeconds*1000
 );
 if(!snapshot)throw new Error("No complete source-equity checkpoint exists at or before the trade within the configured age limit");
 if(snapshot.snapshotAt>eventTimeMs)throw new Error("Source-equity checkpoint is later than the trade and cannot be used");
 if(snapshot.equityQuote<=0||!Number.isFinite(snapshot.equityQuote))throw new Error("Source-equity checkpoint is invalid");
 return {traderAddress:request.traderAddress,quoteMint:request.quoteMint,eventTimeSeconds:request.eventTimeSeconds,
  checkpointAt:Math.floor(snapshot.snapshotAt/1000),ageSeconds:(eventTimeMs-snapshot.snapshotAt)/1000,equityQuote:snapshot.equityQuote};
}
