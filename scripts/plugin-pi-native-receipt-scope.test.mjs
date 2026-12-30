import test from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {BASE,TREE,PINS,GUARD,EXPECTED,UNCHANGED,ENV,MODE,WIRE,nativeRoster,validateNative,validateScope,validateWorkflow,validateWire} from "./plugin-pi-native-receipt-scope.mjs";
const SHA="1".repeat(40);
const e={...ENV,GITHUB_SHA:SHA,GITHUB_WORKFLOW_SHA:SHA};
const good={head:SHA,tree:"2".repeat(40),parent:BASE,parentTree:TREE,dirty:"",paths:[...Object.keys(PINS),GUARD],entries:{...PINS,[GUARD]:"100644 blob "+"3".repeat(40)+"\t"+GUARD},unchanged:{...UNCHANGED}};
test("exact source gate no production authority or fresh Pi invocation",()=>{
 const r=validateScope(good,e);assert.equal(r.scope,MODE);assert.deepEqual(r.expectedNative,EXPECTED);assert.equal(r.productionAuthority,false);assert.equal(r.freshPiExecution,false);
 for(const [k,v] of Object.entries(ENV))assert.throws(()=>validateScope(good,{...e,[k]:v+"x"}));
 for(const [k,v] of Object.entries({head:"x",tree:"x",parent:"4".repeat(40),parentTree:"5".repeat(40),dirty:" M source",paths:good.paths.slice(1)}))assert.throws(()=>validateScope({...good,[k]:v},e));
 assert.throws(()=>validateScope({...good,paths:[...good.paths,good.paths[0]]},e));
 for(const p of Object.keys(PINS))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"foreign"}},e));
 for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:"foreign"}},e));
 assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARD]:"120000 blob "+"3".repeat(40)+"\t"+GUARD}},e));
});
const raw=(platform)=>{const names=nativeRoster(platform);return ["running "+names.length+" tests",...names.map(n=>"test "+n+" ... ok"),"","test result: ok. "+names.length+" passed; 0 failed; 0 ignored; 0 measured; 422 filtered out; finished in 0.10s"].join("\n");};
test("exact eight native receipt tests per platform and fail-closed parser",()=>{
 for(const [platform,count] of Object.entries(EXPECTED)){const names=nativeRoster(platform),r=validateNative(platform,raw(platform));assert.equal(names.length,count);assert.equal(r.passed,count);assert.equal(r.existingReceiptTests,4);assert.equal(r.newReceiptTests,4);assert.equal(r.freshPiExecution,false);assert.equal(r.productionAuthority,false);
  const line="test "+names[0]+" ... ok";for(const bad of [raw(platform).replace(line,""),raw(platform).replace(line,line+"\n"+line),raw(platform).replace(line,line.replace("ok","FAILED")),raw(platform).replace(line,line.replace("ok","ignored")),raw(platform).replace("0 failed","1 failed"),raw(platform)+"\nrunning 1 test",raw(platform)+"\ntest foreign ... ok"])assert.throws(()=>validateNative(platform,bad));
 }
 assert.throws(()=>nativeRoster("macos-arm64"));
});
test("synthetic wire exact seven fixtures including LF and declared record counts",()=>{
 const fixtures=Object.fromEntries(Object.keys(WIRE).map(p=>[p,readFileSync(p)]));const r=validateWire(fixtures);assert.equal(r.length,7);
 for(const p of Object.keys(WIRE)){assert.throws(()=>validateWire({...fixtures,[p]:Buffer.concat([fixtures[p],Buffer.from("x")])}));assert.throws(()=>validateWire({...fixtures,[p]:Buffer.from(fixtures[p].toString().replaceAll("\n","\r\n"))}));}
 const missing={...fixtures};delete missing[Object.keys(missing)[0]];assert.throws(()=>validateWire(missing));assert.throws(()=>validateWire({...fixtures,"foreign.jsonl":Buffer.from("{}\n")}));
});
test("only two added jobs, all prior trust and Pi/other results skipped",()=>{
 const old=execFileSync("git",["show",BASE+":.github/workflows/e2e-regression.yml"],{encoding:"utf8"});const current=readFileSync(".github/workflows/e2e-regression.yml","utf8");validateWorkflow(old,current);
 for(const bad of [current.replace("cargo +1.98.0 test --locked --manifest-path src-tauri/Cargo.toml --lib --jobs 2 -- --exact --test-threads=1","cargo build"),current.replace("test \"$PI_RECEIPT_NATIVE\" = success","test \"$PI_RECEIPT_NATIVE\" = skipped"),current.replace("test \"$OLD_00\" = skipped","test \"$OLD_00\" = success"),current.replace("pi-native-receipt-parity","foreign-scope"),current+"\n  foreign-job:\n    runs-on: ubuntu-24.04\n"])assert.throws(()=>validateWorkflow(old,bad));
});

test("synthetic wire fields and scenarios contain no recorded payload or metadata",()=>{
 const byName=Object.fromEntries(Object.keys(WIRE).map(p=>[p.split("/").at(-1),readFileSync(p,"utf8").trimEnd().split("\n").map(JSON.parse)]));
 const strings=new Set(["response","get_state","agent_start","prompt","started","message_end","assistant","stopReason","stop","aborted","agent_end","agent_settled","message_update","text_delta","synthetic checkpoint","queue_update","clear_queue","abort","toolUse","tool_execution_end","write","synthetic queued item","switch_session"]);
 const keys=new Set(["type","command","id","success","data","sessionId","isStreaming","isCompacting","pendingMessageCount","messageCount","disposition","message","role","stopReason","messages","willRetry","aborted","assistantMessageEvent","delta","steering","followUp","toolName","isError","cancelled"]);
 function visit(v){if(Array.isArray(v))v.forEach(visit);else if(v!==null&&typeof v==="object"){for(const [k,x] of Object.entries(v)){assert.ok(keys.has(k),k);visit(x);}}else if(typeof v==="string"){assert.ok(strings.has(v)||/^synthetic-rpc-[0-6]$/.test(v)||/^11111111-2222-4333-8444-00000000010[1-9]$/.test(v),v);}else assert.ok(typeof v==="boolean"||Number.isInteger(v));}
 Object.values(byName).flat().forEach(visit);
 const state=r=>r.command==="get_state",settled=r=>r.type==="agent_settled";
 for(const name of ["complete","cancel","denied"]){const rows=byName[name+".jsonl"];const states=rows.filter(state);assert.equal(new Set(states.map(r=>r.data.sessionId)).size,1);assert.equal(states.at(-1).data.pendingMessageCount,0);assert.equal(rows.filter(settled).length,1);assert.equal(rows.find(settled).aborted,name==="cancel");assert.ok(rows.indexOf(rows.find(settled))<rows.indexOf(states.at(-1)));}
 assert.equal(byName["idle.jsonl"].filter(settled).length,0);
 assert.equal(byName["denied.jsonl"].find(r=>r.type==="tool_execution_end").isError,true);
 const queued=byName["queue.jsonl"];assert.ok(queued.findIndex(r=>r.type==="queue_update"&&r.steering.length)>0);assert.ok(queued.findIndex(settled)>queued.findIndex(r=>r.type==="queue_update"&&r.steering.length));
 const first=byName["session-first.jsonl"].filter(state).map(r=>r.data.sessionId),second=byName["session-second.jsonl"].filter(state).map(r=>r.data.sessionId);
 assert.equal(first[0],first.at(-1));assert.notEqual(first[0],first[1]);assert.notEqual(first[1],first[2]);assert.notEqual(first[0],second[0]);assert.equal(first[1],second.at(-1));
});
