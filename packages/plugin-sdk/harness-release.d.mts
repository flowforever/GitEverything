import type {Buffer} from "node:buffer";
import type {HarnessTrustPairArgs,HarnessTrustCapability} from "./harness-trust.mjs";
type Provider="opencode"|"pi"|"python";
export interface HarnessReleaseBuildInputs {
  pair:HarnessTrustPairArgs;
  executable:Buffer;
  source:{commit:string;tree:string;dependencyLockSha256:string};
  buildRecipe:Buffer;
  referenceTrace:Buffer;
  builder:{signer:string;publicKey:string};
}
export function harnessReleaseCapabilityStatus(provider:Provider,providerVersion:string):{
  readonly provider:Provider;readonly providerVersion:string;readonly providerInteropVerified:false;readonly releaseEligible:false;
  readonly capabilities:Readonly<Record<string,{readonly status:"unverified";readonly reason:"no-version-pinned-provider-conformance"}>>;
};
export function inspectHarnessReferenceReleaseTrace(trace:Buffer):{
  readonly scope:"synthetic-reference";readonly transcriptSha256:string;readonly frameCount:number;
  readonly observedWireCapabilities:readonly HarnessTrustCapability[];readonly unsupportedInReleaseProtocol:readonly string[];
  readonly providerInteropVerified:false;readonly nativeTransportVerified:false;readonly releaseEligible:false;
};
export function prepareHarnessReleaseBuild(args:HarnessReleaseBuildInputs):{
  readonly body:string;readonly bodySha256:string;readonly signingMessage:Buffer;
  readonly authority:false;readonly connectionAuthorized:false;readonly releaseEligible:false;
};
export function inspectHarnessReleaseBuild(args:HarnessReleaseBuildInputs&{body:string;signature:string}):{
  readonly metadataConsistent:true;readonly buildSignatureConsistent:true;readonly buildBodySha256:string;
  readonly sourceAndExecutableClaimsBound:true;readonly referenceVectorMatched:true;readonly actualBuildIndependentlyVerified:false;
  readonly providerInteropVerified:false;readonly productionAuthority:false;readonly connectionAuthorized:false;readonly releaseEligible:false;
};
