import type {Buffer} from "node:buffer";
/** Offline byte consistency, not host trust. */
export interface HarnessTrustInputs {
  readonly packageId:string; readonly publisher:string; readonly packageVersion:string; readonly packageDigest:string;
  readonly contributionId:string; readonly profileSha256:string; readonly descriptorProjectionSha256:string; readonly appRelease:string;
  readonly authority:false; readonly enableEligible:false;
}
export interface HarnessTrustPin {
  readonly publicKey:string; readonly bodySha256:string; readonly signer:string; readonly epoch:number; readonly minimumEpoch:number; readonly revoked:boolean;
}
export type HarnessTrustCapability="subscribe_events"|"send_message"|"cancel_run";
export interface HarnessTrustInputArgs {profileBody:string;files:Record<string,Buffer>;appVersion:string;}
export function inspectHarnessTrustInputs(args:HarnessTrustInputArgs):HarnessTrustInputs;
export interface HarnessTrustPairArgs extends HarnessTrustInputArgs {
  profileSignature:string; bindingBody:string; bindingSignature:string; providerPin:HarnessTrustPin; packagePin:HarnessTrustPin; nowUnix:number;
  expected:{profileId:string;publisher:string;provider:"opencode"|"pi"|"python";providerVersion:string;appRelease:string;os:"linux"|"windows"|"macos";arch:"x86_64"|"aarch64";executableSha256:string;requestedCapabilities:readonly HarnessTrustCapability[]};
}
export function inspectHarnessTrustArtifactPair(args:HarnessTrustPairArgs):HarnessTrustInputs & {
  readonly providerProfileEpoch:number;readonly packageBindingEpoch:number;readonly validFromUnix:number;readonly validUntilUnix:number;
  readonly metadataConsistent:true;readonly connectionAuthorized:false;
};
