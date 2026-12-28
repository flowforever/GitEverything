import type {Buffer} from "node:buffer";
export const PI_RPC_REFERENCE_VERSION:"1.12.0";
export const PI_RPC_REFERENCE_COMMIT:"145f6b3a1f9239e82e587ad60a17290227ae1b55";
export const PI_RPC_REFERENCE_SCOPE:"synthetic-pi-rpc-fixture-v1";
export type PiRpcReferenceCapability="startSession"|"subscribeEvents"|"sendMessage"|"cancelRun";
export interface PiRpcReferenceBinding {
  ref:{adapterId:string;connectionId:string;accountId:string;repoId:string;worktreeId:string;generation:string;sessionId:string};
  transportId:string;
  runId:string;
}
export function assertPiRpcEmptyQueueUpdate(record:unknown):void;
export function assertPiRpcIdleState(data:unknown,sessionId:string):void;
export function createPiRpcReferenceDecoder(accept:(record:Record<string,unknown>)=>void):{push(chunk:Buffer):void;end():void};
export function createPiRpcReference(config:{scope:typeof PI_RPC_REFERENCE_SCOPE;version:typeof PI_RPC_REFERENCE_VERSION;sourceCommit:typeof PI_RPC_REFERENCE_COMMIT;binding:PiRpcReferenceBinding;requestedCapabilities:readonly PiRpcReferenceCapability[]}):{
  readonly scope:typeof PI_RPC_REFERENCE_SCOPE;
  readonly providerInteropVerified:false;readonly nativeAuthority:false;readonly releaseEligible:false;
  readonly capabilities:Readonly<Record<string,"synthetic-reference-only"|"unsupported">>;
  start():void;prompt(message:string):void;cancel():void;accept(record:Record<string,unknown>):void;
  takeCommands():Buffer[];takeFrames():Record<string,unknown>[];
  takeRecoveredDrafts():{binding:PiRpcReferenceBinding;steering:string[];followUp:string[];status:"unverified-unsent"}|null;
  state():string;disconnect():void;
};
