import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {PINS,UNCHANGED,PARENT,PARENT_TREE,nativeRoster,validateScope,validateNative,validatePi} from "./plugin-sealed-image-pi-lifecycle-scope.mjs";
const e={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"1".repeat(40)};
const guards=["scripts/plugin-sealed-image-pi-lifecycle-scope.mjs","scripts/plugin-sealed-image-pi-lifecycle-scope.test.mjs"];
const obs=()=>({head:e.GITHUB_SHA,tree:"2".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:Object.keys(PINS).concat(guards),entries:{...PINS,...Object.fromEntries(guards.map(p=>[p,"100644 blob "+"3".repeat(40)+"\t"+p]))},unchanged:{...UNCHANGED}});
test("exact immutable scope includes only Linux provenance and two Pi fixtures, previous proofs historical",()=>{
 const x=obs();const r=validateScope(x,e);assert.equal(r.expectedLinuxNativeTests,16);assert.equal(r.expectedPiLifecycleCases,2);assert.equal(r.nativeLibtestBuilds,1);assert.equal(r.productionAuthority,false);
 for(const change of [x=>x.paths.push("src/lib/agent.ts"),x=>x.parent="0".repeat(40),x=>x.unchanged["src"]="0".repeat(40),x=>x.entries[Object.keys(PINS)[0]]="wrong",x=>x.dirty=" M source"]){const y=obs();change(y);assert.throws(()=>validateScope(y,e));}
 assert.throws(()=>validateScope(x,{...e,PROFILE:"daily"}));
});
test("exact Linux-only 16 provenance libtests; missing, duplicate, ignored and foreign tests fail closed",()=>{
 const names=nativeRoster("linux");assert.equal(names.length,16);assert.equal(names.filter(n=>n.includes("::sealed_linux_")).length,3);assert.throws(()=>nativeRoster("windows"));
 const rows=["running 16 tests",...names.map(n=>"test "+n+" ... ok"),"test result: ok. 16 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.01s"];
 assert.equal(validateNative("linux",rows.join("\n")).passed,16);
 for(const raw of [rows.slice(1),rows.concat(rows[1]),rows.map((l,i)=>i===1?l.replace("ok","ignored"):l),rows.map((l,i)=>i===1?"test foreign ... ok":l)])assert.throws(()=>validateNative("linux",raw.join("\n")));
});
test("Pi scope refuses missing evidence or fabricated production authority",()=>{
 assert.throws(()=>validatePi({}, {}, {}));
 assert.throws(()=>validatePi({piVersion:"1.12.0",cliSha256:"e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774",externalInference:false,productionAuthority:true}, {}, {}));
});
test("only one Linux native libtest and two fixed Pi commands, old lanes skipped; no packaging",()=>{
 const root=execFileSync("git",["rev-parse","--show-toplevel"],{encoding:"utf8"}).trim();
 const w=readFileSync(root+"/.github/workflows/e2e-regression.yml","utf8");
 const n=w.split("  plugin-platform-forward-sealed-image-native:\n")[1].split("  plugin-platform-forward-pi-lifecycle:\n")[0];
 const p=w.split("  plugin-platform-forward-pi-lifecycle:\n")[1].split("  plugin-platform-forward-result:\n")[0];
 assert.match(n,/runs-on: ubuntu-24\.04/);assert.equal(n.match(/cargo \+1\.98\.0 test/g).length,1);assert.doesNotMatch(n,/matrix:|tauri build|cargo \+1\.98\.0 build|plugin-host\/Cargo.toml|sysctl|memfd_noexec/);
 assert.match(p,/runs-on: ubuntu-22\.04/);assert.ok(p.indexOf("plugin-pi-official-scope.mjs namespace")<p.indexOf("run.sh session"));
 assert.equal(p.match(/run.sh session/g).length,1);assert.equal(p.match(/run.sh queue/g).length,1);assert.match(p,/lifecycle-replay\.mjs/);assert.doesNotMatch(p,/run.sh (all|stream|idle)|pnpm install|cargo |tauri build/);
 const z=w.split("  plugin-platform-forward-result:\n")[1];for(const name of ["PI_OFFICIAL","WORKTREE_PRODUCER","WORKTREE_CONSUMER","DYNAMIC_NATIVE","DYNAMIC_FRONTEND","INVOCATION_NATIVE","INVOCATION_FRONTEND"])assert.ok(z.includes('test "$'+name+'" = skipped'));
 assert.ok(z.includes('test "$SEALED_IMAGE" = success'));assert.ok(z.includes('test "$PI_LIFECYCLE" = success'));
});
