import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash,createPublicKey,verify} from "node:crypto";
import {inspectHarnessTrustInputs,inspectHarnessTrustArtifactPair} from "./harness-trust.mjs";
import {inspectLocalHarnessPackage} from "./source-resolver.mjs";
const fixture=JSON.parse(readFileSync(new URL("../../src-tauri/src/extensions/broker/harness_selection/external-trust-test-vectors.json",import.meta.url),"utf8"));
const sha=b=>createHash("sha256").update(b).digest("hex");
const pin=(publicKey,bodySha256,signer,epoch)=>({publicKey,bodySha256,signer,epoch,minimumEpoch:epoch,revoked:false});
const args=v=>({profileBody:v.profileBody,profileSignature:v.profileSignature,bindingBody:v.bindingBody,bindingSignature:v.bindingSignature,files:{"manifest.json":Buffer.from(v.manifestBody)},appVersion:"0.14.0",providerPin:pin(fixture.providerPublicKey,v.profileSha256,"synthetic-provider-fixture-only",17),packagePin:pin(fixture.packagePublicKey,v.bindingSha256,"synthetic-package-fixture-only",29),nowUnix:1800001000,expected:{profileId:"example.provider-profile",publisher:"example",provider:v.provider,providerVersion:"1.2.3",appRelease:"1.0.0-preview.1",os:v.os,arch:v.arch,executableSha256:sha("synthetic opaque executable bytes"),requestedCapabilities:["subscribe_events","cancel_run"]}});
const first=fixture.vectors[0];
test("independent 12 signed provider/package pairs bind exact inert package and remain authority-free",()=>{
  assert.notEqual(fixture.providerPublicKey,fixture.packagePublicKey);
  assert.equal(fixture.vectors.length,12);
  assert.equal(new Set(fixture.vectors.map(v=>v.os+":"+v.arch+":"+v.provider)).size,12);
  for(const v of fixture.vectors){
    const a=args(v),i=inspectHarnessTrustInputs(a),r=inspectHarnessTrustArtifactPair(a);
    assert.equal(i.packageDigest,v.packageDigest);assert.equal(i.profileSha256,v.profileSha256);assert.equal(i.descriptorProjectionSha256,v.projectionSha256);
    assert.equal(r.metadataConsistent,true);assert.equal(r.authority,false);assert.equal(r.enableEligible,false);assert.equal(r.connectionAuthorized,false);
    assert.equal(r.providerProfileEpoch,17);assert.equal(r.packageBindingEpoch,29);assert.equal(r.validFromUnix,1800000100);assert.equal(r.validUntilUnix,1800002000);
    assert.equal(inspectLocalHarnessPackage(a.files,{appVersion:"0.14.0"}).packageDigest,v.packageDigest);
  }
});
test("all 60 independently valid Ed25519 signatures over forbidden body policy deny",()=>{
  assert.equal(fixture.negativeVectors.length,60);
  for(const v of fixture.negativeVectors){
    const good=fixture.vectors.find(x=>x.os===v.os&&x.arch===v.arch&&x.provider===v.provider);assert.ok(good);
    const a=args(good),isProfile=v.role==="profile",rolePin=isProfile?"providerPin":"packagePin",domain=isProfile?"GitEverything External Harness Provider Profile V2\0":"GitEverything External Harness Package Binding V1\0";
    const raw=Buffer.from(v.body),length=Buffer.alloc(4);length.writeUInt32BE(raw.length);
    const key=createPublicKey({key:Buffer.concat([Buffer.from("302a300506032b6570032100","hex"),Buffer.from(a[rolePin].publicKey,"hex")]),format:"der",type:"spki"});
    assert.equal(sha(raw),v.sha256,v.kind);
    assert.equal(verify(null,Buffer.concat([Buffer.from(domain),length,raw]),key,Buffer.from(v.signature,"hex")),true,v.kind);
    a[rolePin]={...a[rolePin],bodySha256:v.sha256};
    a[isProfile?"profileBody":"bindingBody"]=v.body;a[isProfile?"profileSignature":"bindingSignature"]=v.signature;
    assert.throws(()=>inspectHarnessTrustArtifactPair(a),v.kind);
  }
});
test("separate signer roles, byte pins, signatures and epochs are not interchangeable",()=>{
  const a=args(first);
  for(const patch of [
    {providerPin:a.packagePin},
    {packagePin:{...a.packagePin,publicKey:a.providerPin.publicKey}},
    {packagePin:{...a.packagePin,signer:a.providerPin.signer}},
    {providerPin:{...a.providerPin,publicKey:"0".repeat(64)}},
    {profileSignature:a.bindingSignature},{bindingSignature:a.profileSignature},
    {profileBody:a.profileBody+" "},{bindingBody:a.bindingBody+" "},
    {providerPin:{...a.providerPin,bodySha256:a.packagePin.bodySha256}},
    {packagePin:{...a.packagePin,minimumEpoch:30}},
    {providerPin:{...a.providerPin,revoked:true}},
    {packagePin:{...a.packagePin,revoked:true}},
    {nowUnix:1800000099},{nowUnix:1800002000},
  ])assert.throws(()=>inspectHarnessTrustArtifactPair({...a,...patch}));
});
test("descriptor byte or docs changes and foreign provider/context cannot retain binding",()=>{
  const a=args(first),m=JSON.parse(first.manifestBody);
  for(const files of [
    {"manifest.json":Buffer.from(first.manifestBody+"\n")},
    {"manifest.json":Buffer.from(first.manifestBody),"README.md":Buffer.from("modified docs")},
    {"manifest.json":Buffer.from(JSON.stringify({...m,displayName:"Other"}))},
    {"manifest.json":Buffer.from(JSON.stringify({...m,id:"example.other"}))}
  ])assert.throws(()=>inspectHarnessTrustArtifactPair({...a,files}));
  for(const patch of [{profileId:"other"},{publisher:"foreign"},{provider:"pi"},{providerVersion:"1.2.4"},{appRelease:"1.0.0-preview.2"},{os:"windows"},{arch:"aarch64"},{executableSha256:"f".repeat(64)},{requestedCapabilities:["steer_active_run"]},{requestedCapabilities:["cancel_run","subscribe_events"]},{requestedCapabilities:[]}])assert.throws(()=>inspectHarnessTrustArtifactPair({...a,expected:{...a.expected,...patch}}));
});
test("detached artifacts never enter a package whose digest is being signed",()=>{
  const a=args(first);
  for(const name of ["profile.json","binding.json","signature","LICENSE.txt"]) {
    const files={...a.files,[name]:Buffer.from("new file")};
    // LICENSE.txt is allowed package documentation, but changes full digest.
    assert.throws(()=>inspectHarnessTrustArtifactPair({...a,files}));
  }
  const circular=JSON.parse(a.profileBody);circular.packageDigest=first.packageDigest;
  assert.throws(()=>inspectHarnessTrustInputs({...a,profileBody:JSON.stringify(circular)}));
});

test("provider profile can prepare a narrower descriptor without authorizing the old package binding",()=>{
  const a=args(first),m=JSON.parse(first.manifestBody);
  m.contributes.agentAdapters[0].capabilities=["subscribeEvents"];
  const narrowed={...a,files:{"manifest.json":Buffer.from(JSON.stringify(m))}};
  const inputs=inspectHarnessTrustInputs(narrowed);
  assert.equal(inputs.profileSha256,first.profileSha256);
  assert.notEqual(inputs.packageDigest,first.packageDigest);
  assert.notEqual(inputs.descriptorProjectionSha256,first.projectionSha256);
  assert.equal(inputs.authority,false);
  assert.throws(()=>inspectHarnessTrustArtifactPair(narrowed));
});
