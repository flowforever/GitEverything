// Read-only native popup capability diagnostic. Exact fixture and process
// identity are independently checked by the Swift helper. No input.
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {lstatSync,realpathSync,readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import path from "node:path";
export function validateMacSortPassive(p,pid){
  assert.equal(p.operation,"passive exact sort popup observation only");
  assert.equal(p.pid,pid);assert.ok(Number.isInteger(pid)&&pid>0);
  assert.equal(p.inputPosted,false);assert.equal(p.permissionsChanged,false);assert.equal(p.caseCredit,false);
  assert.equal(typeof p.existingAXGrant,"boolean");
  assert.ok(Array.isArray(p.ownedWindows)&&p.ownedWindows.length<=8&&p.ownedWindows.filter(w=>w.layer===0).length===1);
  for(const w of p.ownedWindows){assert.ok(Number.isInteger(w.windowID)&&w.windowID>0);assert.ok(["layer","x","y","width","height"].every(k=>Number.isFinite(w[k])));}
  assert.ok(Number.isInteger(p.examinedNodes)&&p.examinedNodes>=0&&p.examinedNodes<=40);
  assert.ok(Array.isArray(p.nodes)&&p.nodes.length<=p.examinedNodes);
  if(!p.existingAXGrant){assert.equal(p.examinedNodes,0);assert.deepEqual(p.nodes,[]);}
  for(const n of p.nodes){
    assert.ok(["AXMenu","AXMenuItem","AXPopUpButton","AXComboBox","AXList","AXRow","AXOption"].includes(n.role));
    for(const key of ["exactTitle","exactValue"])if(key in n)assert.ok(["Newest HEAD first","Oldest HEAD first"].includes(n[key]));
  }
}
export function prepareMacSortPassive(root){
  assert.equal(process.platform,"darwin");
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");
  assert.equal(process.env.GE_NATIVE_DESKTOP_GIT_SCENARIO,"desktop-global-worktrees");
  assert.equal(process.env.GE_NATIVE_MAC_SORT_PASSIVE_ONLY,"1");
  assert.equal(process.env.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");
  assert.equal(process.env.GITHUB_EVENT_NAME,"workflow_dispatch");
  assert.equal(process.env.GE_FROZEN_DESKTOP_RUNTIME,"1");
  assert.equal(realpathSync(root),root);
  assert.equal(root,realpathSync(process.env.GE_NATIVE_DIR));
  assert.equal(path.dirname(root),realpathSync(process.env.RUNNER_TEMP));
  const binary=path.join(root,"native-sort-passive");
  try{lstatSync(binary);assert.fail("Refusing preexisting passive helper");}catch(e){if(e.code!=="ENOENT")throw e;}
  const compile=spawnSync("/usr/bin/xcrun",["swiftc","test/e2e/native/macos-sort-passive.swift","-o",binary],{encoding:"utf8",timeout:120000});
  assert.equal(compile.status,0,compile.stderr||String(compile.error));
  const check=()=>{const s=lstatSync(binary);assert.ok(s.isFile()&&!s.isSymbolicLink()&&realpathSync(binary)===binary);return createHash("sha256").update(readFileSync(binary)).digest("hex")};
  const digest=check();
  return ()=>{assert.equal(check(),digest);const r=spawnSync(binary,[],{encoding:"utf8",timeout:15000});assert.equal(r.status,0,r.stderr||String(r.error));const p=JSON.parse(r.stdout.trim());validateMacSortPassive(p,Number(process.env.GE_NATIVE_PID));return p;};
}
