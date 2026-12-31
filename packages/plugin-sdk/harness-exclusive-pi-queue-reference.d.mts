/** Private offline typed contract. No native authority, provider transport,
 * package export or v1 permission. */
import type {LifecycleBinding,OwnedDraft,OwnedQueue} from "./harness-lifecycle-reference.mjs";
export type ExclusivePiCapability="steerActiveRun"|"queueFollowUp"|"readQueue";
export type ExclusivePiChannel=Readonly<{childId:string;binding:LifecycleBinding & {runId:string}}>;
export type ExclusivePiProof=Readonly<{
 protocol:"pi-rpc-1.12.0";origin:"fresh-private-child";channel:ExclusivePiChannel;executableSha256:string;
 privateChild:true;exclusiveWriter:true;externalWriterAbsent:true;ambientQueueSourcesAbsent:true;extensionsDisabled:true;
 startup:Readonly<{sessionId:string;isStreaming:false;isCompacting:false;messageCount:0;pendingMessageCount:0;sessionFilePresent:false}>;
 active:Readonly<{sessionId:string;runId:string;isStreaming:true;isCompacting:false;pendingMessageCount:0;sessionFilePresent:false}>;
}>;
export type ExclusivePiIntent=Readonly<{requestId:string;approvalId:string;capability:"steerActiveRun"|"queueFollowUp";draftSha256:string}>;
export type ExclusivePiGrant=Readonly<{
 grantId:string;channel:ExclusivePiChannel;executableSha256:string;capabilities:readonly ExclusivePiCapability[];
 expiresAt:number;retainedHistorySha256:string;approvedIntents:readonly ExclusivePiIntent[];
}>;
type Correlation=Readonly<{grantId:string;channel:ExclusivePiChannel;requestId:string}>;
export type ExclusivePiDraftRequest=Correlation & Readonly<{approvalId:string;capability:"steerActiveRun"|"queueFollowUp";draftText:string}>;
export type ExclusivePiDraftRequestReceipt=Correlation & Readonly<{approvalId:string;capability:"steerActiveRun"|"queueFollowUp";draftSha256:string;queued:false}>;
export type ExclusivePiObservation=
 | Readonly<{type:"queue_update";steering:readonly string[];followUp:readonly string[]}>
 | Readonly<{type:"response";id:string;command:"steer"|"follow_up";success:true;data:Readonly<{disposition:"queued"}>}>;
export type ExclusivePiQueuedReceipt=Correlation & Readonly<{
 approvalId:string;capability:"steerActiveRun"|"queueFollowUp";draft:OwnedDraft;queueRevision:number;
 disposition:"queued-observed";providerDeliveryGuaranteed:false;terminal:false;
}>;
export type ExclusivePiReadReceipt=Readonly<{
 receipt:Readonly<{grantId:string;binding:LifecycleBinding;requestId:string;operation:"readQueue";result:OwnedQueue}>;
 source:"owned-correlated-queue-snapshot";freshProviderRead:false;clearAuthorized:false;cancelAuthorized:false;
}>;
export type ExclusivePiState=
 | Readonly<{phase:"open";writerClaimed:boolean;pending:string|null;queueRevision:number|null;clearAuthorized:false;cancelAuthorized:false}>
 | Readonly<{phase:"revoked";reason:string;clearAuthorized:false;cancelAuthorized:false}>;
export interface ExclusivePiQueueReference {
 claimWriter(channel:ExclusivePiChannel):Readonly<{take():string|null}>;
 request(value:ExclusivePiDraftRequest):ExclusivePiDraftRequestReceipt;
 observe(channel:ExclusivePiChannel,record:ExclusivePiObservation):ExclusivePiQueuedReceipt|null;
 readOwnedQueue(value:Correlation):ExclusivePiReadReceipt;
 requestDestructive(value:Correlation & Readonly<{operation:"clearQueue"|"cancelRun"}>):never;
 read():ExclusivePiState;
 revoke():void;
}
export function createExclusivePiQueueReference(proof:ExclusivePiProof,grant:ExclusivePiGrant,now:()=>number):Readonly<ExclusivePiQueueReference>;
