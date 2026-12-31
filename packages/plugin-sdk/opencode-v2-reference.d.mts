import type {Buffer} from "node:buffer";
import type {ReferenceBinding,ReferenceFrame,ReferenceHandshake,ReferenceReceipt,HarnessCapability} from "./harness-reference.mjs";
export const OPENCODE_REFERENCE_VERSION:"2.3.2";
export const OPENCODE_REFERENCE_COMMIT:"c0ad18b402eb2827fc1ee71c171b1177b3fc02d1";
export const OPENCODE_REFERENCE_SCOPE:"synthetic-opencode-v2-fixture";
export interface OpenCodeReferenceRequest {
  id:string;kind:string;method:"GET"|"POST";path:string;body:Record<string,unknown>|null;
}
export interface OpenCodeReferenceToolObservation {
  binding:ReferenceBinding;assistantMessageId:string;toolId:string;name:string;
  status:"streaming"|"running"|"completed"|"failed";
}
export function createOpenCodeSseDecoder(accept:(record:Record<string,unknown>)=>void):{push(chunk:Buffer):void;end():void};
export function createOpenCodeV2Reference(config:{
  scope:typeof OPENCODE_REFERENCE_SCOPE;version:typeof OPENCODE_REFERENCE_VERSION;sourceCommit:typeof OPENCODE_REFERENCE_COMMIT;
  binding:ReferenceBinding;location:{directory:string};projectId:string;
  requestedCapabilities:readonly ["startSession","subscribeEvents","sendMessage","cancelRun"];
}):Readonly<{
  scope:typeof OPENCODE_REFERENCE_SCOPE;providerInteropVerified:false;nativeAuthority:false;releaseEligible:false;
  capabilities:Readonly<Record<HarnessCapability,"synthetic-reference-only"|"unsupported">>;
  subscribePath:string;start():void;prompt(id:string,message:string):void;cancel(id:string):void;
  acceptReply(record:{id:string;status:number;body:unknown}):void;acceptEvent(record:Record<string,unknown>):void;
  takeRequests():OpenCodeReferenceRequest[];takeFrames():(ReferenceFrame|ReferenceHandshake|ReferenceReceipt)[];
  takeToolObservations():OpenCodeReferenceToolObservation[];state():string;disconnect():void;
}>;
