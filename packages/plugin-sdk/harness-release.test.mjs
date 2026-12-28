import test from "node:test";
import assert from "node:assert/strict";
import {createHash,generateKeyPairSync,sign} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {harnessReleaseCapabilityStatus,inspectHarnessReferenceReleaseTrace,prepareHarnessReleaseBuild,inspectHarnessReleaseBuild} from "@giteverything/plugin-sdk/harness-release";

const sha=b=>createHash("sha256").update(b).digest("hex");
const fixture=JSON.parse(readFileSync(new URL("../../src-tauri/src/extensions/broker/harness_selection/external-trust-test-vectors.json",import.meta.url),"utf8"));
const script=fileURLToPath(new URL("./harness-reference.py",import.meta.url));
const python=process.platform==="win32"?"python":"python3";
const trace=execFileSync(python,[script,"--emit-fixture"],{timeout:5000,maxBuffer:4*1024*1024});
const pin=(publicKey,bodySha256,signer,epoch)=>({publicKey,bodySha256,signer,epoch,minimumEpoch:epoch,revoked:false});
function material(provider="opencode"){
  const v=fixture.vectors.find(x=>x.provider===provider);
  const {privateKey,publicKey}=generateKeyPairSync("ed25519");
  const key=publicKey.export({type:"spki",format:"der"}).subarray(-32).toString("hex");
  const executable=Buffer.from("synthetic opaque executable bytes");
  const pair={profileBody:v.profileBody,profileSignature:v.profileSignature,bindingBody:v.bindingBody,bindingSignature:v.bindingSignature,
    files:{"manifest.json":Buffer.from(v.manifestBody)},appVersion:"0.14.0",providerPin:pin(fixture.providerPublicKey,v.profileSha256,"synthetic-provider-fixture-only",17),packagePin:pin(fixture.packagePublicKey,v.bindingSha256,"synthetic-package-fixture-only",29),nowUnix:1800001000,
    expected:{profileId:"example.provider-profile",publisher:"example",provider:v.provider,providerVersion:"1.2.3",appRelease:"1.0.0-preview.1",os:v.os,arch:v.arch,executableSha256:sha(executable),requestedCapabilities:["subscribe_events","cancel_run"]}};
  const inputs={pair,executable,source:{commit:"a".repeat(40),tree:"b".repeat(40),dependencyLockSha256:"c".repeat(64)},buildRecipe:Buffer.from("synthetic fixture recipe, not an executable command"),referenceTrace:trace,builder:{signer:"synthetic-independent-build-signer",publicKey:key}};
  const prepared=prepareHarnessReleaseBuild(inputs);
  return {inputs,prepared,privateKey,signed:{...inputs,body:prepared.body,signature:sign(null,prepared.signingMessage,privateKey).toString("hex")}};
}
test("actual isolated Python reference emits and verifies exact negotiated trace, all unsupported operations remain unavailable",()=>{
  const proof=inspectHarnessReferenceReleaseTrace(trace);
  assert.equal(execFileSync(python,[script,"--verify-fixture"],{input:trace,timeout:5000,maxBuffer:1024}).toString().trim(),"synthetic-fixture-verified");
  assert.equal(proof.frameCount,8);
  assert.deepEqual(proof.observedWireCapabilities,["subscribe_events","send_message","cancel_run"]);
  for(const cap of ["startSession","review","skills","usage","subAgentUsage","reconnectSession","steerActiveRun"])assert.ok(proof.unsupportedInReleaseProtocol.includes(cap));
  assert.equal(proof.providerInteropVerified,false);assert.equal(proof.nativeTransportVerified,false);
  for(const altered of [trace.subarray(0,-1),Buffer.from(trace.toString().replace('"state":"cancelled"','"state":"completed"')),Buffer.from(trace.toString().replace('"seq":2','"seq":1')),Buffer.from(trace.toString().replace('"sendMessage","cancelRun"','"usage","cancelRun"'))])assert.throws(()=>inspectHarnessReferenceReleaseTrace(altered),/reference-vector-mismatch/);
});
test("all three provider names preserve exact version but never imply actual provider support",()=>{
  for(const provider of ["opencode","pi","python"]){
    const r=harnessReleaseCapabilityStatus(provider,"1.2.3");
    assert.equal(r.provider,provider);assert.equal(r.providerVersion,"1.2.3");
    assert.equal(r.providerInteropVerified,false);assert.equal(r.releaseEligible,false);
    assert.equal(Object.keys(r.capabilities).length,15);
    for(const c of Object.values(r.capabilities))assert.equal(c.status,"unverified");
  }
  for(const p of ["codex","claude","unknown"])assert.throws(()=>harnessReleaseCapabilityStatus(p,"1.2.3"));
  for(const v of ["latest","1.2","01.2.3","99999999999.2.3"])assert.throws(()=>harnessReleaseCapabilityStatus("pi",v));
});
test("real Ed25519 third role signed dossier binds dual artifact, exact executable/source/recipe and synthetic proof across provider families",()=>{
  for(const provider of ["opencode","pi","python"]){
    const {signed,prepared}=material(provider);const p=inspectHarnessReleaseBuild(signed),body=JSON.parse(signed.body);
    assert.equal(body.provider,provider);assert.equal(body.executableSha256,sha(signed.executable));assert.equal(body.packageBindingSha256,sha(signed.pair.bindingBody));assert.deepEqual(body.requestedWireCapabilities,["subscribe_events","cancel_run"]);assert.equal(body.scope,"synthetic-reference-only");assert.equal(body.sourceCommit,"a".repeat(40));assert.equal(body.buildRecipeSha256,sha(signed.buildRecipe));
    assert.equal(p.metadataConsistent,true);assert.equal(p.buildSignatureConsistent,true);assert.equal(p.buildBodySha256,prepared.bodySha256);
    assert.equal(p.actualBuildIndependentlyVerified,false);assert.equal(p.releaseEligible,false);assert.equal(p.providerInteropVerified,false);assert.equal(p.connectionAuthorized,false);
  }
});
test("mismatched artifact/source/recipe/dual profile or forged expanded claims never retain signature consistency",()=>{
  const {signed,privateKey}=material();
  for(const patch of [
    {executable:Buffer.from("changed")},{source:{...signed.source,commit:"d".repeat(40)}},{source:{...signed.source,tree:"c".repeat(40)}},
    {source:{...signed.source,dependencyLockSha256:"d".repeat(64)}},{buildRecipe:Buffer.from("different")},
    {pair:{...signed.pair,profileBody:signed.pair.profileBody+" "}},{pair:{...signed.pair,bindingBody:signed.pair.bindingBody+" "}},
    {pair:{...signed.pair,expected:{...signed.pair.expected,requestedCapabilities:["subscribe_events"]}}},
    {referenceTrace:Buffer.from("forged")},{body:signed.body+"\n"},{signature:"0".repeat(128)}])assert.throws(()=>inspectHarnessReleaseBuild({...signed,...patch}));
  const forged=JSON.stringify({...JSON.parse(signed.body),providerInteropVerified:true,releaseEligible:true});
  const raw=Buffer.from(forged),len=Buffer.alloc(4);len.writeUInt32BE(raw.length);
  const signature=sign(null,Buffer.concat([Buffer.from("GitEverything External Harness Build Provenance V1\0"),len,raw]),privateKey).toString("hex");
  assert.throws(()=>inspectHarnessReleaseBuild({...signed,body:forged,signature}),/build-body-mismatch/);
});
test("builder role cannot reuse provider or publisher identity/key, detached provenance never grants authority",()=>{
  const {signed}=material("pi");
  for(const role of [signed.pair.providerPin,signed.pair.packagePin]){
    assert.throws(()=>prepareHarnessReleaseBuild({...signed,builder:{...signed.builder,publicKey:role.publicKey}}),/distinct-build-signer/);
    assert.throws(()=>prepareHarnessReleaseBuild({...signed,builder:{...signed.builder,signer:role.signer}}),/distinct-build-signer/);
  }
  assert.throws(()=>prepareHarnessReleaseBuild({...signed,builder:{...signed.builder,publicKey:"0".repeat(64)}}),/distinct-build-signer/);
});
