// Offline release dossier: signed claims and exact bytes, never provider trust or execution.
import {createHash, createPublicKey, verify} from "node:crypto";
import {inspectHarnessTrustArtifactPair} from "./harness-trust.mjs";
import {assertUniqueKeys} from "./index.mjs";
import {HARNESS_CAPABILITIES} from "./harness-reference.mjs";

const DOMAIN="GitEverything External Harness Build Provenance V1\0";
const REFERENCE_SHA="ac79eb7a59b0233c14754ba2ee396b2ad71097b2577b149ba62aff493ef2bf2a";
const WIRE_CAPS=["subscribe_events","send_message","cancel_run"];
const NAMES=["subscribeEvents","sendMessage","cancelRun"];
const sha=b=>createHash("sha256").update(b).digest("hex");
const check=(ok,code)=>{if(!ok)throw new Error("harness-release:"+code);};
const hash=s=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
const gitOid=s=>typeof s==="string"&&/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s)&&!/^0+$/.test(s);
const label=s=>typeof s==="string"&&/^[A-Za-z0-9][A-Za-z0-9._+-]{0,126}$/.test(s);
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const raw=(b,limit,name)=>{check(Buffer.isBuffer(b)&&b.length>0&&b.length<=limit,name);return Buffer.from(b);};
const frame=body=>{const b=Buffer.from(body,"utf8");const n=Buffer.alloc(4);n.writeUInt32BE(b.length);return Buffer.concat([Buffer.from(DOMAIN),n,b]);};

/** Version-specific provider release verification is intentionally unavailable.
 * These are explicit status rows, not guesses based on a provider name/version. */
export function harnessReleaseCapabilityStatus(provider,providerVersion){
  check(["opencode","pi","python"].includes(provider)&&typeof providerVersion==="string"&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(providerVersion)&&providerVersion.split(".").every(v=>Number(v)<=0xffffffff),"provider-version");
  return Object.freeze({provider,providerVersion,providerInteropVerified:false,releaseEligible:false,
    capabilities:Object.freeze(Object.fromEntries(HARNESS_CAPABILITIES.map(name=>[name,Object.freeze({status:"unverified",reason:"no-version-pinned-provider-conformance"})])))});
}

/** Actual reference trace bytes have a fixed cross-language vector. This proves
 * only vector identity; a signed builder is attesting execution, not proving it.
 * It must never be used as evidence of a real provider or native transport. */
export function inspectHarnessReferenceReleaseTrace(trace){
  const b=raw(trace,4*1024*1024,"trace-bytes");
  check(sha(b)===REFERENCE_SHA,"reference-vector-mismatch");
  const lines=b.toString("utf8").trimEnd().split("\n").map(line=>{assertUniqueKeys(line);return JSON.parse(line);});
  const hello=lines[0],last=lines.at(-1);
  check(hello.type==="hello"&&hello.protocolVersion===1&&NAMES.every(c=>hello.capabilities.includes(c))&&last.kind==="run.ended"&&last.payload.state==="cancelled","reference-trace");
  return Object.freeze({scope:"synthetic-reference",transcriptSha256:sha(b),frameCount:lines.length,
    observedWireCapabilities:Object.freeze([...WIRE_CAPS]),unsupportedInReleaseProtocol:Object.freeze(HARNESS_CAPABILITIES.filter(c=>!NAMES.includes(c))),
    providerInteropVerified:false,nativeTransportVerified:false,releaseEligible:false});
}

/** Prepare exact detachable build provenance bytes for a distinct external
 * build signer. The other two signatures are independently verified first.
 * This is a signing request for a dossier, NOT an executable profile issuer.
 * No private key, file access, network access or subprocess exists here. */
export function prepareHarnessReleaseBuild({pair,executable,source,buildRecipe,referenceTrace,builder}){
  const pairProof=inspectHarnessTrustArtifactPair(pair);
  const artifact=raw(executable,256*1024*1024,"executable-bytes");
  const recipe=raw(buildRecipe,1024*1024,"recipe-bytes");
  check(exact(source,["commit","tree","dependencyLockSha256"])&&gitOid(source.commit)&&gitOid(source.tree)&&source.commit.length===source.tree.length&&hash(source.dependencyLockSha256),"source-pins");
  check(exact(builder,["signer","publicKey"])&&label(builder.signer)&&hash(builder.publicKey)&&builder.publicKey!=="0".repeat(64)&&builder.signer!==pair.providerPin.signer&&builder.signer!==pair.packagePin.signer&&builder.publicKey!==pair.providerPin.publicKey&&builder.publicKey!==pair.packagePin.publicKey,"distinct-build-signer");
  check(sha(artifact)===pair.expected.executableSha256,"executable-profile-mismatch");
  const trace=inspectHarnessReferenceReleaseTrace(referenceTrace);
  check(pair.expected.requestedCapabilities.every(c=>trace.observedWireCapabilities.includes(c)),"reference-capability-mismatch");
  const status=harnessReleaseCapabilityStatus(pair.expected.provider,pair.expected.providerVersion);
  const claims={schemaVersion:1,scope:"synthetic-reference-only",signer:builder.signer,builderPublicKeySha256:sha(Buffer.from(builder.publicKey,"hex")),provider:status.provider,providerVersion:status.providerVersion,
    os:pair.expected.os,arch:pair.expected.arch,appRelease:pair.expected.appRelease,sourceCommit:source.commit,sourceTree:source.tree,
    dependencyLockSha256:source.dependencyLockSha256,buildRecipeSha256:sha(recipe),executableSha256:sha(artifact),executableBytes:artifact.length,
    profileSha256:pairProof.profileSha256,packageBindingSha256:sha(Buffer.from(pair.bindingBody)),packageDigest:pairProof.packageDigest,
    transcriptSha256:trace.transcriptSha256,referenceWireCapabilities:[...trace.observedWireCapabilities],
    requestedWireCapabilities:[...pair.expected.requestedCapabilities],
    providerInteropVerified:false,releaseEligible:false};
  const body=JSON.stringify(claims);
  return Object.freeze({body,bodySha256:sha(body),signingMessage:frame(body),authority:false,connectionAuthorized:false,releaseEligible:false});
}

/** Reconstruct the deterministic expected body from independently supplied
 * bytes/pins, then verify the third role signature over the original body.
 * Successful consistency is NOT trustworthiness or authorization. */
export function inspectHarnessReleaseBuild({body,signature,...inputs}){
  const prepared=prepareHarnessReleaseBuild(inputs);
  check(typeof body==="string"&&body===prepared.body,"build-body-mismatch");
  check(typeof signature==="string"&&/^[0-9a-f]{128}$/.test(signature),"builder-signature-format");
  const key=createPublicKey({key:Buffer.concat([Buffer.from("302a300506032b6570032100","hex"),Buffer.from(inputs.builder.publicKey,"hex")]),format:"der",type:"spki"});
  check(verify(null,frame(body),key,Buffer.from(signature,"hex")),"builder-signature");
  return Object.freeze({metadataConsistent:true,buildSignatureConsistent:true,buildBodySha256:prepared.bodySha256,
    sourceAndExecutableClaimsBound:true,referenceVectorMatched:true,actualBuildIndependentlyVerified:false,
    providerInteropVerified:false,productionAuthority:false,connectionAuthorized:false,releaseEligible:false});
}
