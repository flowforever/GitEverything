/** Offline developer reference only, not a grant, transport or plugin entrypoint. */
export const HARNESS_PROTOCOL_VERSION: 1;
export const HARNESS_CAPABILITIES: readonly [
  "discoverExternalSessions","startSession","openExistingSession","readExistingSession","reconnectSession",
  "subscribeEvents","editActivity","sendMessage","steerActiveRun","queueFollowUp","cancelRun","review","skills","usage","subAgentUsage"
];
export type HarnessCapability = typeof HARNESS_CAPABILITIES[number];
export const REFERENCE_CAPABILITIES: readonly ["discoverExternalSessions","startSession","readExistingSession","subscribeEvents","sendMessage","steerActiveRun","queueFollowUp","cancelRun"];
export type ReferenceCapability = typeof REFERENCE_CAPABILITIES[number];
export type ReferenceOperation = Exclude<ReferenceCapability,"discoverExternalSessions"|"startSession"|"readExistingSession"|"subscribeEvents">;
export type CapabilityStatus = Readonly<{status:"declared"}|{status:"unsupported";reason:"not-declared-by-adapter"|"not-implemented-by-v1-reference"}>;
export interface HarnessScope {adapterId:string;connectionId:string;accountId:string;repoId:string;worktreeId:string;generation:string}
export interface HarnessRef extends HarnessScope {sessionId:string}
export interface ReferenceBinding {ref:HarnessRef;transportId:string;runId:string}
export type ReferenceState = "idle"|"working"|"completed"|"cancelled"|"failed"|"disconnected";
export type TerminalState = "completed"|"cancelled"|"failed";
export type ReferencePayload =
  | {kind:"run.started"|"heartbeat";payload:Record<string,never>}
  | {kind:"message.delta";payload:{text:string}}
  | {kind:"error";payload:{code:string}}
  | {kind:"tool.start"|"tool.progress"|"tool.end";payload:{toolId:string;category:string}}
  | {kind:"run.ended";payload:{state:TerminalState}};
export type ReferenceObservation=ReferencePayload & {observedAt:string};
export type ReferenceFrame=ReferencePayload & HarnessRef & {type:"event";eventId:string;runId:string;seq:number;observedAt:string};
export interface ReferenceHandshake {type:"hello";protocolVersion:1;transportId:string;scope:HarnessScope;capabilities:ReferenceCapability[]}
export type ReceiptState="received"|"queued"|"started"|"handled"|"rejected"|"unsupported";
export type ReferenceRequest =
  | {operation:"cancelRun";requestId:string;draftSha256:null}
  | {operation:Exclude<ReferenceOperation,"cancelRun">;requestId:string;draftSha256:string};
export interface ReferenceReport {requestId:string;operation:ReferenceOperation;state:ReceiptState}
export type ReferenceReceipt=HarnessRef & ReferenceReport & {type:"receipt";runId:string};
export function declareHarnessCapabilities(available:readonly ReferenceCapability[]):Readonly<Record<HarnessCapability,CapabilityStatus>>;
export interface HarnessReference {
  readonly capabilitySupport:Readonly<Record<HarnessCapability,CapabilityStatus>>;
  hello():ReferenceHandshake;
  event(target:ReferenceBinding,observation:ReferenceObservation):ReferenceFrame;
  registerRequest(target:ReferenceBinding,request:ReferenceRequest):void;
  receipt(target:ReferenceBinding,report:ReferenceReport):ReferenceReceipt;
  state():ReferenceState;
  revoke():void;
}
export function createHarnessReference(binding:ReferenceBinding,available:readonly ReferenceCapability[]):Readonly<HarnessReference>;
export function referenceReviewContext(input:ReferenceBinding & {comparison:{baseOid:string;headOid:string}}):Readonly<{
  ref:Readonly<HarnessRef>;transportId:string;runId:string;comparison:Readonly<{baseOid:string;headOid:string}>;
  availability:"unsupported-by-v1-reference";
}>;
