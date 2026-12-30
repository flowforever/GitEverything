import {createPiRpcReference,createPiRpcReferenceDecoder,PI_RPC_REFERENCE_VERSION,PI_RPC_REFERENCE_COMMIT,PI_RPC_REFERENCE_SCOPE} from "@giteverything/plugin-sdk/pi-rpc-reference";
import type {PiRpcReferenceBinding} from "@giteverything/plugin-sdk/pi-rpc-reference";
declare const binding:PiRpcReferenceBinding;
const adapter=createPiRpcReference({scope:PI_RPC_REFERENCE_SCOPE,version:PI_RPC_REFERENCE_VERSION,sourceCommit:PI_RPC_REFERENCE_COMMIT,binding,requestedCapabilities:["subscribeEvents","sendMessage"]});
const noProduction:false=adapter.nativeAuthority;
const noInterop:false=adapter.providerInteropVerified;
const d=createPiRpcReferenceDecoder(adapter.accept);
void [noProduction,noInterop,d];
// @ts-expect-error real provider invocation is not this reference
createPiRpcReference({scope:"provider",version:PI_RPC_REFERENCE_VERSION,sourceCommit:PI_RPC_REFERENCE_COMMIT,binding,requestedCapabilities:["subscribeEvents"]});
