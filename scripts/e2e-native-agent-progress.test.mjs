// Unit-test the fixture safety and evidence guard only; not the product binary.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, chmodSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import {
  assertExactHookMetadata, assertHookSilent, hookInvocation,
  inspectRawInbox, nativeHookPaths, testNativeAgentProgress,
} from "./e2e-native-agent-progress.mjs";

function sandbox() {
  const root=mkdtempSync(path.join(os.tmpdir(),"ge-native-e2e."));
  const home=path.join(root,"home");
  for(const name of ["home","data","config","cache","repo","worktree","home/FixtureCheckout"]) {
    mkdirSync(path.join(root,name),{mode:0o700});
  }
  const binary=path.join(root,"gitdesktop");
  // Real child fixture only: does not parse hook payload or stand in for app.
  writeFileSync(binary,"#!/bin/sh\n/bin/cat >/dev/null\n",{mode:0o700});
  return {root,home,binary,repo:path.join(root,"repo"),worktree:path.join(root,"worktree")};
}

test("native hook fixture refuses nonexact executable or symlink, and passes payload as silent child stdin only",{skip:process.platform!=="linux"},()=>{
  const f=sandbox();
  try {
    const paths=nativeHookPaths(f.root,f.home,f.binary);
    const x=hookInvocation(paths,f,"codex",f.worktree,"PreToolUse","fixture-codex","apply_patch",{command:"synthetic"});
    assert.deepEqual(x.argv,["agent-progress","codex","giteverything-agent-progress-v1"]);
    assert.equal(x.binary,f.binary);
    assert.equal(x.options.cwd,f.worktree);
    assert.deepEqual(JSON.parse(x.options.input).tool_input,{command:"synthetic"});
    assert.deepEqual(Object.keys(x.options.env).sort(),[
      "GIT_ALLOW_PROTOCOL","GIT_CONFIG_GLOBAL","GIT_CONFIG_NOSYSTEM","GIT_CONFIG_SYSTEM","GIT_TERMINAL_PROMPT",
      "HOME","LANG","LC_ALL","PATH","XDG_CACHE_HOME","XDG_CONFIG_HOME","XDG_DATA_HOME",
    ]);
    assertHookSilent(spawnSync(x.binary,x.argv,x.options));
    assert.throws(()=>hookInvocation(paths,f,"codex","/tmp","PreToolUse","fixture-test","Bash",{}));
    assert.throws(()=>hookInvocation(paths,f,"anything",f.repo,"PreToolUse","fixture-test","Bash",{}));
    assert.throws(()=>hookInvocation(paths,f,"codex",f.repo,"SessionEnd","fixture-test","Bash",{}));
    assert.throws(()=>nativeHookPaths(f.root,f.home,"/bin/sh"));
    rmSync(f.binary);
    symlinkSync("/bin/sh",f.binary);
    assert.throws(()=>nativeHookPaths(f.root,f.home,f.binary));
  } finally {rmSync(f.root,{recursive:true});}
});

test("hook evidence rejects missing/extra metadata, wrong checkout, late status and raw payload leakage",{skip:process.platform!=="linux"},()=>{
  const f=sandbox();
  try {
    const meta={provider:"codex",sessionId:"00000000-0000-4000-8000-000000000077",toolUseId:"fixture-codex",worktreePath:f.worktree,paths:["x"],status:"reported",timestamp:10};
    const check=(event)=>assertExactHookMetadata(event,"codex",f.worktree,"fixture-codex",["x"],"reported");
    check(meta);
    for(const event of [{...meta,status:"pending"},{...meta,worktreePath:f.repo},{...meta,toolInput:"secret"},{...meta,paths:[]},{...meta,timestamp:0}]) assert.throws(()=>check(event));
    const data=path.join(f.root,"data");
    const inbox=path.join(data,"io.github.flowforever.gitdesktop","agent-progress-v1","events");
    mkdirSync(inbox,{recursive:true,mode:0o700});
    const p=path.join(inbox,"fixture-event.json");
    const save=(record)=>writeFileSync(p,JSON.stringify(record),{mode:0o600});
    save({event:meta,common:"fixture"});
    inspectRawInbox(data,[meta]);
    save({event:meta,tool_response:"synthetic-hook-payload-must-not-persist"});
    assert.throws(()=>inspectRawInbox(data,[meta]));
    save({event:{...meta,paths:["other"]}});
    assert.throws(()=>inspectRawInbox(data,[meta]));
    save({event:meta});
    chmodSync(p,0o644);
    assert.throws(()=>inspectRawInbox(data,[meta]));
  } finally {rmSync(f.root,{recursive:true});}
});

test("hosted native progress refuses a local or unverified desktop before touching it",async()=>{
  await assert.rejects(()=>testNativeAgentProgress({dom:()=>{throw Error("unexpected IPC");},record:()=>{throw Error("unexpected result");}}));
});
