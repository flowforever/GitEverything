// Fixed actual native keyboard, scoped to the two named disposable scenarios.
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {lstatSync,realpathSync} from "node:fs";
import path from "node:path";
export function fixedDesktopInputOperation(scenario) {
  assert.ok(["desktop-global-worktrees","desktop-diagnostics"].includes(scenario),"unapproved fixed native scenario");
  return scenario==="desktop-global-worktrees"?"fixed native oldest sort keys":"fixed native settings shortcut";
}
export function verifyFixedDesktopInputProof(proof,pid,scenario) {
  assert.ok(Number.isInteger(pid)&&pid>0);
  assert.equal(proof.pid,pid);assert.equal(proof.operation,fixedDesktopInputOperation(scenario));
  if(process.platform==="win32"){assert.ok(Number.isInteger(proof.hwnd)&&proof.hwnd>0);assert.equal(proof.focusForced,false);}
  else {assert.ok(Number.isInteger(proof.windowID)&&proof.windowID>0);assert.equal(proof.globalInputPosted,false);assert.equal(proof.permissionsChanged,false);}
  if(scenario==="desktop-global-worktrees")assert.deepEqual(proof.keys,["Down","Enter"]);
  else assert.deepEqual(proof.keys,process.platform==="win32"?["Ctrl+,"]:["Cmd+,"]);
}
export function prepareDesktopFixedInput(root,scenario) {
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");
  assert.equal(process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO,scenario);
  fixedDesktopInputOperation(scenario);
  assert.ok(["win32","darwin"].includes(process.platform));
  const norm=p=>process.platform==="win32"?p.replaceAll("\\","/").toLowerCase():p;
  assert.equal(norm(realpathSync(root)),norm(path.resolve(root)));
  assert.equal(norm(root),norm(realpathSync(process.env.GE_NATIVE_DIR)));
  assert.equal(norm(path.dirname(root)),norm(realpathSync(process.env.RUNNER_TEMP)));
  const pid=Number(process.env.GE_NATIVE_PID);
  const invoke=(command,args)=>{
    const r=spawnSync(command,args,{encoding:"utf8",timeout:15000,windowsHide:true});
    assert.equal(r.status,0,r.stderr||String(r.error));const proof=JSON.parse(r.stdout.trim());
    verifyFixedDesktopInputProof(proof,pid,scenario);return proof;
  };
  if(process.platform==="win32")return ()=>invoke("pwsh",["-NoProfile","-NonInteractive","-STA","-File","test/e2e/native/windows-fixed-keys.ps1"]);
  const binary=path.join(root,"native-fixed-keys");
  try{lstatSync(binary);assert.fail("Refusing preexisting native key helper")}catch(e){if(e.code!=="ENOENT")throw e}
  const compile=spawnSync("/usr/bin/xcrun",["swiftc","test/e2e/native/macos-fixed-keys.swift","-o",binary],{encoding:"utf8",timeout:120000});
  assert.equal(compile.status,0,compile.stderr||String(compile.error));
  assert.equal(realpathSync(binary),binary);const st=lstatSync(binary);assert.ok(st.isFile()&&!st.isSymbolicLink());
  return ()=>invoke(binary,[]);
}
