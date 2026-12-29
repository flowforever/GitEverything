import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync} from "node:fs";
import os from "node:os";import path from "node:path";import test from "node:test";
import {createTerminalFixture,exactReceipt,literalArgs} from "./e2e-native-integration-terminal.mjs";
import {parseProcessStart} from "./e2e-native-profile-restart.mjs";
test("actual private fixture observes literal argv, exact cwd and launching parent, unique receipt",()=>{
 const root=mkdtempSync(path.join(realpathSync(os.tmpdir()),"ge-native-int003-unit-")),repo=path.join(root,"home","FixtureCheckout"),old=process.env.GIT_ALLOW_PROTOCOL;
 try{
  process.env.GIT_ALLOW_PROTOCOL="file";mkdirSync(repo,{recursive:true});const f=createTerminalFixture(root,repo);
  assert.match(f.command,/"hello world" \| \$FIXTURE$/);
  const parent=parseProcessStart(readFileSync("/proc/self/stat","utf8"),process.pid),exe=realpathSync(process.execPath);
  assert.equal(spawnSync(f.program,literalArgs(repo),{cwd:repo}).status,0);
  const result=JSON.parse(readFileSync(f.receipt));assert.equal(exactReceipt(result,repo,parent,exe),true);
  for(const bad of [{...result,argv:["other"]},{...result,cwd:root},{...result,parentPid:parent.pid+1},{...result,parentStart:parent.start+"0"},{...result,parentExe:"/bin/sh"},{...result,extra:true}])assert.throws(()=>exactReceipt(bad,repo,parent,exe));
  assert.notEqual(spawnSync(f.program,literalArgs(repo),{cwd:repo}).status,0);
  assert.throws(()=>createTerminalFixture(root,repo));assert.throws(()=>createTerminalFixture(root,root));
 }finally{rmSync(root,{recursive:true,force:true});if(old===undefined)delete process.env.GIT_ALLOW_PROTOCOL;else process.env.GIT_ALLOW_PROTOCOL=old;}
});
