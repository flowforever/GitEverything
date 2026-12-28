import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {PARENT,PARENT_TREE,MODE,SOURCE_BLOBS,UNCHANGED,CI_PATHS,nativeRoster,validateScope,validateLog} from "./plugin-external-harness-trust-scope.mjs";
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"a".repeat(40)};
const f=()=>({head:env.GITHUB_SHA,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:[...Object.keys(SOURCE_BLOBS),...CI_PATHS],entries:{...Object.fromEntries(Object.entries(SOURCE_BLOBS).map(([p,v])=>[p,"100644 blob "+v+"\t"+p])),...Object.fromEntries(CI_PATHS.map(p=>[p,"100644 blob "+"c".repeat(40)+"\t"+p]))},unchanged:{...UNCHANGED}});
test("exact joined synthetic native/SDK scope makes no live peer or grant claim",()=>{const r=validateScope(f(),env);assert.equal(r.scope,MODE);assert.deepEqual(r.nativeTests,{linux:40,windows:39,"macos-intel":40});assert.equal(r.sdkTests,28);assert.equal(r.frontendTests,0);assert.equal(r.priorProofReusedAsCurrent,false);assert.equal(r.syntheticJoinedPeerOnly,true);assert.equal(r.osPeerProcessIdentityVerified,false);assert.equal(r.descriptorPairingAvailable,false);assert.equal(r.nativeConsentActivationAvailable,false);assert.equal(r.externalExecutionAuthorized,false);});
test("foreign owner/ref/event/profile/SHA and direct parent/tree dirty denied",()=>{for(const k of Object.keys(env))assert.throws(()=>validateScope(f(),{...env,[k]:"bad"}));for(const k of ["head","tree","parent","parentTree","dirty"])assert.throws(()=>validateScope({...f(),[k]:"bad"},env));});
test("missing duplicate extra paths and source mode or byte swaps denied",()=>{for(const paths of [f().paths.slice(1),[...f().paths,f().paths[0]],[...f().paths,"src-tauri/src/lib.rs"]])assert.throws(()=>validateScope({...f(),paths},env));for(const p of f().paths){const x=f();x.entries[p]=x.entries[p].replace("100644","120000");assert.throws(()=>validateScope(x,env));}for(const [p,v] of Object.entries(SOURCE_BLOBS)){const x=f();x.entries[p]=x.entries[p].replace(v,"d".repeat(40));assert.throws(()=>validateScope(x,env));}});
test("unchanged source trees, legacy profile, acquisition, config and lock pins",()=>{for(const p of Object.keys(UNCHANGED)){const x=f();x.unchanged[p]="d".repeat(40);assert.throws(()=>validateScope(x,env));}});
function good(p){const r=nativeRoster(p);return ["running "+r.length+" tests",...r.map(n=>"test "+n+" ... ok"),"test result: ok. "+r.length+" passed; 0 failed; 0 ignored; 0 measured; 4856 filtered out; finished in 1.0s"].join("\n");}
test("exact ten external trust and five peer paths all platforms, legacy V1 and direct resolver",()=>{for(const p of ["linux","windows","macos-intel"]){const r=nativeRoster(p);assert.equal(new Set(r).size,r.length);assert.equal(r.filter(n=>n.includes("external_trust::tests::external_trust_")).length,10);assert.equal(r.filter(n=>n.includes("harness_process::peer::tests::private_peer_")).length,5);assert.equal(r.filter(n=>n.includes("signed_profile::tests::")).length,6);assert.equal(r.filter(n=>n.includes("native_approval::tests::")).length,9);assert.equal(r.filter(n=>n.includes("harness_descriptor_locked_")||n.includes("harness_descriptor_projection_")).length,5);}});
test("exact native log refuses omitted/foreign/ignored/failing/duplicate counts or foreign platform",()=>{for(const p of ["linux","windows","macos-intel"]){const s=good(p),r=nativeRoster(p);assert.equal(validateLog(p,s).passed,r.length);for(const bad of [s.replace(r[0],"foreign"),s.replace(" ... ok"," ... ignored"),s.replace(" ... ok"," ... FAILED"),s.replace("running "+r.length,"running 1"),s.replace(r.length+" passed","1 passed"),s+"\ntest "+r[0]+" ... ok"])assert.throws(()=>validateLog(p,bad));}assert.throws(()=>validateLog("windows",good("linux")));});
test("historical workflow bodies preserved, new scoped SDK/native jobs only",()=>{
  const old=execFileSync("git",["show",PARENT+":.github/workflows/e2e-regression.yml"],{encoding:"utf8"});
  const now=execFileSync("git",["show","HEAD:.github/workflows/e2e-regression.yml"],{encoding:"utf8"});
  const blocks=s=>Object.fromEntries([...s.matchAll(/^  ([a-z][a-z0-9-]+):\n([\s\S]*?)(?=^  [a-z][a-z0-9-]+:\n|$(?![\s\S]))/gm)].map(m=>[m[1],m[2]]));
  const a=blocks(old),b=blocks(now);
  for(const [k,v] of Object.entries(a)){if(["plugin-platform-compile-gate","plugin-platform-forward-result"].includes(k))continue;if(k==="plugin-platform-forward-harness-descriptor-fixture")assert.equal(b[k],"    if: ${{ false }}\n"+v);else assert.equal(b[k],v,k);}
  assert.ok(b["plugin-platform-forward-external-trust-sdk"].includes("ℹ tests 28"));
  assert.ok(b["plugin-platform-forward-external-trust-native"].includes("cargo +1.98.0 test --locked"));
  assert.equal((b["plugin-platform-forward-external-trust-native"].match(/cargo \+1\.98\.0 test --locked/g)||[]).length,1);
  assert.ok(b["plugin-platform-forward-result"].includes('test "$TRUST_NATIVE" = success'));
  assert.ok(b["plugin-platform-forward-result"].includes('test "$TRUST_SDK" = success'));
});

test("workflow guard uses immutable Git blob independent of CRLF checkout conversion",()=>{
  const path="HEAD:.github/workflows/e2e-regression.yml";
  const lf=execFileSync("git",["show",path],{encoding:"utf8"});
  assert.ok(lf.includes("\n")&&!lf.includes("\r"));
  const crlf=lf.replaceAll("\n","\r\n");
  assert.notEqual(crlf,lf);
  const withAutocrlf=execFileSync("git",["-c","core.autocrlf=true","show",path],{encoding:"utf8"});
  assert.equal(withAutocrlf,lf);
});
