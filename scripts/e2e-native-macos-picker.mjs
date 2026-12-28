import assert from "node:assert/strict";
import {spawnSync,execFile} from "node:child_process";
import {promisify} from "node:util";
import {lstatSync,readFileSync,realpathSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import path from "node:path";
export const MODES=["open-cancel","open-invalid","open-valid","scan-cancel","scan-select","scan-rescan"];
export function validateMacPickerProof(p,mode,pid,root){
 assert.ok(MODES.includes(mode));assert.equal(p.operation,"owned native Mac folder chooser");assert.equal(p.mode,mode);assert.equal(p.pid,pid);assert.ok(Number.isInteger(pid)&&pid>1);
 const scan=mode.startsWith("scan-");assert.equal(p.title,scan?"Choose a folder to scan for Git repositories":"Open repository");
 assert.equal(p.selected,mode.endsWith("-cancel")?null:path.join(root,"home",scan?"FixtureScanParent":mode==="open-invalid"?"FixtureNonRepository":"FixtureCheckout"));
 assert.equal(p.selectionWitnessCount,mode.endsWith("-cancel")?0:1);
 assert.equal(p.verifiedImmediatelyBeforeOpen,!mode.endsWith("-cancel"));
 assert.equal(p.selectionCollectionVerified,!mode.endsWith("-cancel"));
 assert.deepEqual(p.selectionWitnesses,mode.endsWith("-cancel")?[]:[{source:"selected-descendant",path:p.selected,actualSelected:true}]);
 for(const key of ["existingAXGrant","existingEventGrant","closed"])assert.equal(p[key],true);
 for(const key of ["permissionsChanged","globalInputPosted","focusForced"])assert.equal(p[key],false);
 assert.deepEqual(Object.keys(p).sort(),["operation","mode","pid","title","selected","existingAXGrant","existingEventGrant","closed","selectionWitnessCount","verifiedImmediatelyBeforeOpen","selectionCollectionVerified","selectionWitnesses","permissionsChanged","globalInputPosted","focusForced"].sort());
 return p;
}
export function prepareMacPicker(root,out){
 assert.equal(process.platform,"darwin");assert.equal(process.env.GITHUB_ACTIONS,"true");assert.equal(process.env.RUNNER_ENVIRONMENT,"github-hosted");
 assert.equal(process.env.GE_FROZEN_DESKTOP_SCENARIO,"desktop-repo-ingress-macos");assert.equal(process.env.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");
 assert.equal(root,realpathSync(process.env.GE_NATIVE_DIR));assert.equal(path.dirname(root),realpathSync(process.env.RUNNER_TEMP));
 const binary=path.join(root,"native-owned-folder-picker");
 try{lstatSync(binary);assert.fail("preexisting native picker helper")}catch(e){if(e.code!=="ENOENT")throw e}
 const compiled=spawnSync("/usr/bin/xcrun",["swiftc","test/e2e/native/macos-owned-folder-picker.swift","-o",binary],{encoding:"utf8",timeout:120000});
 writeFileSync(path.join(out,"mac-picker-compile.log"),String(compiled.stderr||compiled.error||""));assert.equal(compiled.status,0,compiled.stderr);
 const check=()=>{const st=lstatSync(binary);assert.ok(st.isFile()&&!st.isSymbolicLink()&&realpathSync(binary)===binary);return createHash("sha256").update(readFileSync(binary)).digest("hex")};
 const pin=check();
 return async(mode)=>{
  assert.ok(MODES.includes(mode));assert.equal(check(),pin);
  const r=await promisify(execFile)(binary,[mode],{encoding:"utf8",timeout:55000,maxBuffer:16384}).then(v=>({status:0,...v}),e=>({status:e.code,stdout:e.stdout,stderr:e.stderr??e.message}));
  writeFileSync(path.join(out,mode+"-native-picker.log"),String(r.stdout??"")+"\n"+String(r.stderr??""));
  assert.equal(r.status,0,"Mac picker exact owned capability unavailable: "+String(r.stderr??""));
  return validateMacPickerProof(JSON.parse(r.stdout),mode,Number(process.env.GE_NATIVE_PID),root);
 };
}
