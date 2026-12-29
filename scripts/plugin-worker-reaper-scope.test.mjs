import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {BASE,TREE,MODE,GUARD,PINS,UNCHANGED,ENV,REF,WORKFLOW,nativeRoster,validateNative,validateScope,validateWorkflow} from "./plugin-worker-reaper-scope.mjs";
const SHA="1".repeat(40);
const e={...ENV,GITHUB_SHA:SHA,GITHUB_WORKFLOW_SHA:SHA};
const good={head:SHA,tree:"2".repeat(40),parent:BASE,parentTree:TREE,dirty:"",paths:[...Object.keys(PINS),GUARD],entries:{...PINS,[GUARD]:"100644 blob "+"3".repeat(40)+"\t"+GUARD},unchanged:{...UNCHANGED}};
test("dedicated hosted Linux owner and source gate",()=>{
 const r=validateScope(good,e);assert.equal(r.scope,MODE);assert.equal(r.expectedNative,14);assert.equal(r.productionWorkerLaunch,false);assert.equal(r.externalProcessExec,false);assert.equal(r.appPackageBuilds,0);assert.equal(r.formalE2EAdmission,false);
 for(const [k,v] of Object.entries(ENV))assert.throws(()=>validateScope(good,{...e,[k]:v+"x"}));
 assert.throws(()=>validateScope(good,{...e,GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile"}));
 for(const [k,v] of Object.entries({head:"x",tree:"x",parent:"4".repeat(40),parentTree:"5".repeat(40),dirty:" M source",paths:good.paths.slice(1)}))assert.throws(()=>validateScope({...good,[k]:v},e));
 assert.throws(()=>validateScope({...good,paths:[...good.paths,good.paths[0]]},e));
 for(const p of Object.keys(PINS))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"foreign"}},e));
 for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:"foreign"}},e));
 assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARD]:"120000 blob "+"3".repeat(40)+"\t"+GUARD}},e));
});
test("one exact native 8 reaper + 6 transport success receipt",()=>{
 const names=nativeRoster("linux");const raw=["running 14 tests",...names.map(n=>"test "+n+" ... ok"),"","test result: ok. 14 passed; 0 failed; 0 ignored; 0 measured; 422 filtered out; finished in 0.10s"].join("\n");
 assert.equal(validateNative("linux",raw).passed,14);assert.equal(names.filter(n=>n.includes("::reaper_")).length,8);assert.equal(names.filter(n=>n.includes("::transport_")).length,6);
 const line="test "+names[0]+" ... ok";
 for(const bad of [raw.replace(line,""),raw.replace(line,line+"\n"+line),raw.replace(line,line.replace("ok","FAILED")),raw.replace(line,line.replace("ok","ignored")),raw.replace("0 failed","1 failed"),raw+"\nrunning 1 test",raw+"\ntest foreign ... ok"])assert.throws(()=>validateNative("linux",bad));
 for(const p of ["windows","macos-intel","macos-arm64"])assert.throws(()=>nativeRoster(p));
});
test("actual source contains exact cfg-test fixed atomic syscall child and no exec in transport fixture",()=>{
 const p="src-tauri/src/extensions/broker/worker_provenance/linux_image/supervisor/transport.rs";
 const source=readFileSync(p,"utf8"), fixture=source.split("#[cfg(test)]\nmod tests",2)[1];
 assert.ok(fixture);assert.match(fixture,/create_atomic_child\(AtomicLaunchAuthority::FixedSyntheticChild\)/);
 assert.doesNotMatch(fixture,/Command::new|\.spawn\(|execve|posix_spawn|current_exe/);
 const names=[...fixture.matchAll(/#\[test\]\s*fn (\w+)/g)].map(m=>m[1]).sort();
 assert.deepEqual(names,nativeRoster("linux").map(n=>n.split("::").at(-1)).sort());
});
test("one new job and exactly nine ordinary-ref exclusions; old plugin lane untouched",()=>{
 const old=execFileSync("git",["show",BASE+":"+WORKFLOW],{encoding:"utf8"}), current=readFileSync(WORKFLOW,"utf8");
 const r=validateWorkflow(old,current);assert.equal(r.jobsAfter,r.jobsBefore+1);assert.equal(r.exactOrdinaryExclusions,9);
 for(const bad of [current.replace("cargo +1.98.0 test --locked --manifest-path src-tauri/Cargo.toml --lib --jobs 2 -- --exact --test-threads=1","cargo build"),current.replace(" && github.ref != '"+REF+"'",""),current.replace("if: github.ref == '"+REF+"'","if: true"),current+"\n  foreign-job:\n    runs-on: ubuntu-24.04\n"])assert.throws(()=>validateWorkflow(old,bad));
});
