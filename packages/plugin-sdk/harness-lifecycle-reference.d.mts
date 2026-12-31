/** Private offline extension contract, deliberately not a package export.
 * These DTOs require separate authenticated native authority in a future
 * host bridge; they are not v1 frames, permissions or provider calls. */
import type {HarnessRef} from "./harness-reference.mjs";
export type LifecycleOperation = "switchSession"|"resumeSession"|"readQueue"|"clearQueue"|"cancelRun";
export type LifecycleBinding = Readonly<HarnessRef & {transportId:string;runId:string|null}>;
export type OwnedDraft = Readonly<{draftId:string;kind:"steer"|"followUp";draftSha256:string}>;
export type OwnedQueue = Readonly<{revision:number;entries:readonly OwnedDraft[]}>;
export type SessionTarget = Readonly<{operation:"switchSession"|"resumeSession";binding:LifecycleBinding;retainedHistorySha256:string}>;
export type LifecycleHostGrant = Readonly<{
 grantId:string;binding:LifecycleBinding;capabilities:readonly LifecycleOperation[];expiresAt:number;
 retainedHistorySha256:string;sessionTarget:SessionTarget|null;queue:OwnedQueue|null;
}>;
type Correlation = Readonly<{grantId:string;binding:LifecycleBinding;requestId:string}>;
export type LifecycleRequest = Correlation & (
 | {operation:"switchSession"|"resumeSession";input:SessionTarget}
 | {operation:"readQueue"|"clearQueue"|"cancelRun";input:Readonly<{queueRevision:number}>}
);
type SessionObservation = Readonly<{outcome:"switched"|"cancelled";observedBinding:LifecycleBinding;retainedHistorySha256:string}>;
type ClearObservation = Readonly<{removed:readonly OwnedDraft[];queue:OwnedQueue}>;
export type LifecycleObservation = Correlation & (
 | {operation:"switchSession"|"resumeSession";result:SessionObservation}
 | {operation:"readQueue";result:OwnedQueue}
 | {operation:"clearQueue";result:ClearObservation}
 | {operation:"cancelRun";result:Readonly<{acknowledged:true}>}
);
export type LifecycleReceipt = Correlation & (
 | {operation:"switchSession"|"resumeSession";result:SessionObservation & {readonly successorAuthorized:false}}
 | {operation:"readQueue";result:OwnedQueue}
 | {operation:"clearQueue";result:ClearObservation & {readonly draftReplayAuthorized:false}}
 | {operation:"cancelRun";result:Readonly<{acknowledged:true;terminal:false}>}
);
export type LifecycleOutcome="completed"|"failed"|"cancelled";
export type LifecycleSettlement=Correlation & Readonly<{outcome:LifecycleOutcome}>;
export type SettlementReceipt=Correlation & Readonly<{settled:true;terminalPublished:false}>;
export type LifecycleIdleObservation=Correlation & Readonly<{observedBinding:LifecycleBinding;queueRevision:number;queueEmpty:true}>;
export type LifecycleTerminal=Correlation & Readonly<{outcome:LifecycleOutcome}>;
export type LifecycleRead =
 | Readonly<{phase:"idle"|"working"|"cancelAcknowledged";binding:LifecycleBinding;pending:string|null;queue:OwnedQueue|null;terminal:null;successorAuthorized:false}>
 | Readonly<{phase:"retired"|"terminal";terminal:LifecycleOutcome|null;successorAuthorized:false}>
 | Readonly<{phase:"revoked";reason:string;successorAuthorized:false}>;
export interface HarnessLifecycleReference {
 request(value:LifecycleRequest):Readonly<LifecycleRequest>;
 acceptHostObservation(value:LifecycleObservation):Readonly<LifecycleReceipt>;
 acceptHostSettlement(value:LifecycleSettlement):Readonly<SettlementReceipt>;
 confirmHostIdle(value:LifecycleIdleObservation):Readonly<LifecycleTerminal>;
 read():LifecycleRead;
 revoke():void;
}
export function createHarnessLifecycleReference(grant:LifecycleHostGrant,now:()=>number):Readonly<HarnessLifecycleReference>;
