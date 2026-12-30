import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {PARENT,PARENT_TREE,MODE,SOURCE_BLOBS,UNCHANGED,CI_PATHS,nativeRoster,validateScope,validateLog,validatePythonLog,KERNEL_MARKER,PYTHON_MARKER} from "./plugin-platform-companion-peer-scope.mjs";
import {nativeRoster as priorTrustRoster} from "./plugin-external-harness-trust-scope.mjs";
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"a".repeat(40)};
const f=()=>({head:env.GITHUB_SHA,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:[...Object.keys(SOURCE_BLOBS),...CI_PATHS],entries:{...Object.fromEntries(Object.entries(SOURCE_BLOBS).map(([p,v])=>[p,"100644 blob "+v+"\t"+p])),...Object.fromEntries(CI_PATHS.map(p=>[p,"100644 blob "+"c".repeat(40)+"\t"+p]))},unchanged:{...UNCHANGED}});
test("exact platform fixture scope makes no production peer or grant claim",()=>{const r=validateScope(f(),env);assert.equal(r.scope,MODE);assert.deepEqual(r.nativeTests,{linux:3,windows:41,"macos-intel":2});assert.equal(r.windowsPriorNativeFirstRun,39);assert.equal(r.linuxPythonTests,7);assert.equal(r.sdkTests,0);assert.equal(r.priorProofReusedAsCurrent,false);assert.equal(r.syntheticFixtureOnly,true);assert.equal(r.productionPeerAuthorityAvailable,false);assert.equal(r.externalExecutionAuthorized,false);});
test("foreign owner/ref/event/profile/SHA and direct parent/tree dirty denied",()=>{for(const k of Object.keys(env))assert.throws(()=>validateScope(f(),{...env,[k]:"bad"}));for(const k of ["head","tree","parent","parentTree","dirty"])assert.throws(()=>validateScope({...f(),[k]:"bad"},env));});
test("missing duplicate extra paths and source mode or byte swaps denied",()=>{for(const paths of [f().paths.slice(1),[...f().paths,f().paths[0]],[...f().paths,"src-tauri/src/lib.rs"]])assert.throws(()=>validateScope({...f(),paths},env));for(const p of f().paths){const x=f();x.entries[p]=x.entries[p].replace("100644","120000");assert.throws(()=>validateScope(x,env));}for(const [p,v] of Object.entries(SOURCE_BLOBS)){const x=f();x.entries[p]=x.entries[p].replace(v,"d".repeat(40));assert.throws(()=>validateScope(x,env));}});
test("unchanged prior native trust and SDK source trees, acquisition, lock pins",()=>{for(const p of Object.keys(UNCHANGED)){const x=f();x.unchanged[p]="d".repeat(40);assert.throws(()=>validateScope(x,env));}});
function good(p){const r=nativeRoster(p);return ["running "+r.length+" tests",...r.map(n=>"test "+n+" ... ok"),...(p==="linux"?[KERNEL_MARKER]:[]),"test result: ok. "+r.length+" passed; 0 failed; 0 ignored; 0 measured; 4856 filtered out; finished in 1.0s"].join("\n");}
test("only prior 39 unexecuted Windows plus two substantive peers, Linux3 and Mac2 no helper false passes",()=>{const w=nativeRoster("windows");assert.deepEqual(w.filter(n=>!n.includes("windows_companion_identity")),priorTrustRoster("windows"));assert.equal(w.filter(n=>n.includes("windows_companion_identity")).length,2);for(const p of ["linux","windows","macos-intel"]){const r=nativeRoster(p);assert.equal(new Set(r).size,r.length);assert.ok(r.every(n=>!n.includes("fixed_fixture_child")));}});
test("exact native log refuses omitted/foreign/ignored/failing/duplicate, absent marker or foreign platform",()=>{for(const p of ["linux","windows","macos-intel"]){const s=good(p),r=nativeRoster(p);assert.equal(validateLog(p,s).passed,r.length);for(const bad of [s.replace(r[0],"foreign"),s.replace(" ... ok"," ... ignored"),s.replace(" ... ok"," ... FAILED"),s.replace("running "+r.length,"running 1"),s.replace(r.length+" passed","1 passed"),s+"\ntest "+r[0]+" ... ok"])assert.throws(()=>validateLog(p,bad));}assert.throws(()=>validateLog("windows",good("linux")));assert.throws(()=>validateLog("linux",good("linux").replace(KERNEL_MARKER,"unavailable")));assert.throws(()=>validateLog("linux",good("linux")+"\n"+KERNEL_MARKER));});
test("independent Python real endpoint requires all exact7 tests and positive kernel marker",()=>{
 const names=["test_inherited_socket_foreign_process_packet_denied","test_process_exit_revokes_held_pidfd","test_real_signed_elf_selected_identity_and_per_packet_pidfd","test_received_fd_rights_denied_and_closed","test_same_byte_different_executable_inode_denied","test_same_bytes_selected_path_replacement_denied","test_truncated_packet_denied"];
 const raw=[...names.map(n=>n+" (__main__.LinuxCompanionKernel."+n+") ... ok"),"Ran 7 tests in 0.123s","OK",PYTHON_MARKER].join("\n");
 assert.equal(validatePythonLog(raw).passed,7);
 for(const bad of [raw.replace(names[0],"foreign"),raw.replace(" ... ok"," ... ERROR"),raw.replace("Ran 7","Ran 6"),raw.replace(PYTHON_MARKER,"unsupported"),raw+"\n"+PYTHON_MARKER,raw+"\nFAILED (errors=1)"])assert.throws(()=>validatePythonLog(bad));
});
test("historical workflow bodies preserved from immutable blobs and CRLF conversion cannot change guard input",()=>{
 const path=".github/workflows/e2e-regression.yml";
 const old=execFileSync("git",["show",PARENT+":"+path],{encoding:"utf8"});
 const now=execFileSync("git",["show","HEAD:"+path],{encoding:"utf8"});
 const crlf=now.replaceAll("\n","\r\n");assert.notEqual(crlf,now);
 assert.equal(execFileSync("git",["-c","core.autocrlf=true","show","HEAD:"+path],{encoding:"utf8"}),now);
 const blocks=s=>Object.fromEntries([...s.matchAll(/^  ([a-z][a-z0-9-]+):\n([\s\S]*?)(?=^  [a-z][a-z0-9-]+:\n|$(?![\s\S]))/gm)].map(m=>[m[1],m[2]]));
 const a=blocks(old),b=blocks(now);
 for(const [k,v] of Object.entries(a)){if(["plugin-platform-compile-gate","plugin-platform-forward-result"].includes(k))continue;if(["plugin-platform-forward-external-trust-sdk","plugin-platform-forward-external-trust-native"].includes(k))assert.equal(b[k],"    if: ${{ false }}\n"+v);else assert.equal(b[k],v,k);}
 const current=b["plugin-platform-forward-companion-peer"];
 assert.equal((current.match(/cargo \+1\.98\.0 test --locked/g)||[]).length,1);assert.ok(current.includes("--show-output"));assert.ok(current.includes("plugin-linux-companion-identity.test.py"));
 assert.ok(b["plugin-platform-forward-result"].includes('test "$PEER" = success'));
 assert.ok(b["plugin-platform-forward-result"].includes('test "$TRUST_NATIVE" = skipped'));assert.ok(b["plugin-platform-forward-result"].includes('test "$TRUST_SDK" = skipped'));
});
