// Offline publisher/conformance tooling. Caller-supplied keys are NOT a native
// trust root; no permission/consent/transport/session/launch API exists here.
import {createHash,createPublicKey,verify} from "node:crypto";
import {assertUniqueKeys} from "./index.mjs";
import {inspectLocalHarnessPackage} from "./source-resolver.mjs";
const domains={profile:"GitEverything External Harness Provider Profile V2\0",binding:"GitEverything External Harness Package Binding V1\0"};
const projectionDomain="GitEverything Harness Descriptor Projection V2\0";
const fields={
  profile:"schemaVersion signer catalogEpoch profileId provider providerVersion appRelease os arch protocol transport capabilities executableSha256 notBeforeUnix notAfterUnix".split(" "),
  binding:"schemaVersion signer catalogEpoch packageId publisher packageVersion packageDigest contributionId profileSha256 descriptorProjectionSha256 appRelease notBeforeUnix notAfterUnix".split(" ")
};
const caps=["subscribe_events","send_message","cancel_run"];
const declared={"subscribe_events":"subscribeEvents","send_message":"sendMessage","cancel_run":"cancelRun"};
const digest=s=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
const whole=n=>Number.isSafeInteger(n)&&n>=0;
const ascii=s=>typeof s==="string"&&/^[A-Za-z0-9][A-Za-z0-9._+-]{0,126}$/.test(s);
const version=s=>typeof s==="string"&&/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(s)&&s.split(".").every(n=>Number(n)<=0xffffffff);
const sha=b=>createHash("sha256").update(b).digest("hex");
const check=(v,label)=>{if(!v)throw new Error("harness-trust:"+label);};
const canonCaps=v=>Array.isArray(v)&&v.length>0&&JSON.stringify(v)===JSON.stringify(caps.filter(c=>v.includes(c)));
const subset=(a,b)=>canonCaps(a)&&a.every(c=>b.includes(c));
function frame(domain,raw,width=4){const b=Buffer.from(raw,"utf8"),n=Buffer.alloc(width);if(width===4)n.writeUInt32BE(b.length);else n.writeBigUInt64BE(BigInt(b.length));return Buffer.concat([Buffer.from(domain),n,b]);}
function parse(role,raw){
  check(typeof raw==="string"&&raw.isWellFormed()&&Buffer.byteLength(raw)>0&&Buffer.byteLength(raw)<=4096,"body-size");
  assertUniqueKeys(raw);
  const x=JSON.parse(raw);
  check(x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===fields[role].length&&fields[role].every(k=>Object.hasOwn(x,k)),"body-fields");
  check(ascii(x.signer)&&whole(x.catalogEpoch)&&x.catalogEpoch>0&&ascii(x.appRelease)&&whole(x.notBeforeUnix)&&whole(x.notAfterUnix)&&x.notAfterUnix>x.notBeforeUnix&&x.notAfterUnix-x.notBeforeUnix<=366*86400,"body-policy");
  if(role==="profile")check(x.schemaVersion===2&&ascii(x.profileId)&&["opencode","pi","python"].includes(x.provider)&&version(x.providerVersion)&&["linux","windows","macos"].includes(x.os)&&["x86_64","aarch64"].includes(x.arch)&&x.protocol===1&&x.transport==="local-companion"&&canonCaps(x.capabilities)&&digest(x.executableSha256),"profile-policy");
  else check(x.schemaVersion===1&&ascii(x.packageId)&&ascii(x.publisher)&&version(x.packageVersion)&&ascii(x.contributionId)&&digest(x.packageDigest)&&digest(x.profileSha256)&&digest(x.descriptorProjectionSha256),"binding-policy");
  return x;
}
function canonical(v){
  if(Array.isArray(v))return "["+v.map(canonical).join(",")+"]";
  if(v&&typeof v==="object")return "{"+Object.keys(v).sort().map(k=>JSON.stringify(k)+":"+canonical(v[k])).join(",")+"}";
  return JSON.stringify(v);
}
function inspectInputs({profileBody,files,appVersion}){
  const profile=parse("profile",profileBody);
  const {manifest,packageDigest}=inspectLocalHarnessPackage(files,{appVersion});
  const adapter=manifest.contributes.agentAdapters[0],profileSha256=sha(Buffer.from(profileBody,"utf8"));
  check(adapter.declaredProfileSha256===profileSha256&&adapter.provider===profile.provider&&adapter.providerVersion===profile.providerVersion&&adapter.protocolVersion===profile.protocol&&adapter.transport===profile.transport,"descriptor-profile-mismatch");
  const projection=structuredClone(manifest);
  projection.contributes.reviewProfiles??=[];
  projection.contributes.views??=[];
  delete projection.contributes.agentAdapters[0].declaredProfileSha256;
  const descriptorProjectionSha256=sha(frame(projectionDomain,canonical(projection),8));
  const inputs=Object.freeze({packageId:manifest.id,publisher:manifest.publisher,packageVersion:manifest.version,packageDigest,contributionId:adapter.id,profileSha256,descriptorProjectionSha256,appRelease:profile.appRelease,authority:false,enableEligible:false});
  return {inputs,declaredCapabilities:caps.filter(c=>adapter.capabilities.includes(declared[c]))};
}
export function inspectHarnessTrustInputs(args){return inspectInputs(args).inputs;}
function verifyRole(role,raw,sig,pin,now){
  const x=parse(role,raw);
  check(pin&&digest(pin.publicKey)&&digest(pin.bodySha256)&&sha(Buffer.from(raw))===pin.bodySha256&&x.signer===pin.signer&&whole(pin.minimumEpoch)&&pin.minimumEpoch>0&&pin.epoch===x.catalogEpoch&&x.catalogEpoch>=pin.minimumEpoch&&pin.revoked===false,"role-pin");
  check(whole(now)&&now>=x.notBeforeUnix&&now<x.notAfterUnix,"role-expired");
  check(typeof sig==="string"&&/^[a-f0-9]{128}$/.test(sig),"signature-format");
  const key=createPublicKey({key:Buffer.concat([Buffer.from("302a300506032b6570032100","hex"),Buffer.from(pin.publicKey,"hex")]),format:"der",type:"spki"});
  check(verify(null,frame(domains[role],raw),key,Buffer.from(sig,"hex")),"signature");
  return x;
}
/** A publisher-side consistency check with explicit supplied pins. Never authenticates
 * the source of those pins; only native release policy can do that. */
export function inspectHarnessTrustArtifactPair({profileBody,profileSignature,bindingBody,bindingSignature,files,appVersion,providerPin,packagePin,expected,nowUnix}){
  check(providerPin&&packagePin&&providerPin.publicKey!==packagePin.publicKey&&providerPin.signer!==packagePin.signer&&providerPin.bodySha256!==packagePin.bodySha256&&providerPin.publicKey!=="0".repeat(64)&&packagePin.publicKey!=="0".repeat(64),"separate-role-keys");
  const p=verifyRole("profile",profileBody,profileSignature,providerPin,nowUnix);
  const b=verifyRole("binding",bindingBody,bindingSignature,packagePin,nowUnix);
  const {inputs,declaredCapabilities}=inspectInputs({profileBody,files,appVersion});
  for(const key of ["packageId","publisher","packageVersion","packageDigest","contributionId","profileSha256","descriptorProjectionSha256","appRelease"])check(b[key]===inputs[key],"binding-context:"+key);
  check(expected&&p.profileId===expected.profileId&&b.publisher===expected.publisher&&p.provider===expected.provider&&p.providerVersion===expected.providerVersion&&p.appRelease===expected.appRelease&&p.os===expected.os&&p.arch===expected.arch&&p.executableSha256===expected.executableSha256&&subset(expected.requestedCapabilities,p.capabilities)&&subset(expected.requestedCapabilities,declaredCapabilities),"host-context");
  return Object.freeze({...inputs,providerProfileEpoch:p.catalogEpoch,packageBindingEpoch:b.catalogEpoch,validFromUnix:Math.max(p.notBeforeUnix,b.notBeforeUnix),validUntilUnix:Math.min(p.notAfterUnix,b.notAfterUnix),metadataConsistent:true,authority:false,enableEligible:false,connectionAuthorized:false});
}
