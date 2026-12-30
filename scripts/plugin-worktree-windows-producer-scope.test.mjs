import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validate,PARENT,TREE,PINS,GUARDS} from "./plugin-worktree-windows-producer-scope.mjs";
const env={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"a".repeat(40)};
function shape(){return {head:env.GITHUB_SHA,tree:"b".repeat(40),parent:PARENT,parentTree:TREE,dirty:"",paths:Object.keys(PINS).concat(GUARDS),entries:{...PINS,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+"c".repeat(40)+"\t"+p]))}};}
test("exact Windows-only proof repair, changed producer pins or nonlocal source rejected",()=>{
  const r=validate(shape(),env);assert.equal(r.onlyWindowsProducer,true);assert.equal(r.newAppBuilds,0);assert.equal(r.newSharedGuestBuilds,0);assert.equal(r.productionAuthority,false);
  for(const alter of [o=>o.parent="c".repeat(40),o=>o.paths.push("src-tauri/src/lib.rs"),o=>o.paths.pop(),o=>o.dirty="M",o=>o.entries[Object.keys(PINS)[0]]="wrong"]){const o=shape();alter(o);assert.throws(()=>validate(o,env));}
  assert.throws(()=>validate(shape(),{...env,PROFILE:"daily"}));
});
test("exact Windows matrix only, app frontend/native skipped and no compilation of the shared guest",()=>{
  const w=readFileSync(".github/workflows/e2e-regression.yml","utf8");const block=w.split("\n  plugin-platform-forward-worktree-reference-producer:\n")[1].split("\n  plugin-platform-forward-result:")[0];
  assert.match(block,/worktree-windows-producer-repair/);assert.match(block,/windows-2025, platform: windows, target: x86_64-pc-windows-msvc/);assert.doesNotMatch(block,/ubuntu-24.04|macos-26-intel/);
  assert.match(w,/test "\$DYNAMIC_FRONTEND" = skipped/);assert.match(w,/test "\$DYNAMIC_NATIVE" = skipped/);
  const aggregate=w.split("\n  plugin-platform-forward-result:")[1];assert.match(aggregate,/Windows-only producer repair: 8 exact standalone Rust tests/);assert.doesNotMatch(aggregate,/135 exact component|native 110\/104\/110/);
  const s=readFileSync("scripts/plugin-worktree-reference-producer.sh","utf8");assert.match(s,/test "\$\{PLATFORM:\?\}" = windows/);assert.match(s,/cmp "\$proof\/windows-acl-before.json" "\$proof\/windows-acl-after.json"/);
});
test("private ACL created exclusively and atomically, exact current SID and protected canonical inheritance",()=>{
  const s=readFileSync("scripts/plugin-worktree-reference-windows-private.ps1","utf8");
  assert.match(s,/EntryPoint="CreateDirectoryW"/);assert.match(s,/CreateExclusive\(\$path,\$descriptor\) -ne 183/);assert.match(s,/Marshal.GetLastWin32Error/);assert.match(s,/Marshal.FreeHGlobal/);
  assert.match(s,/\$node -isnot \[IO.DirectoryInfo\]/);assert.match(s,/\$node\.Refresh\(\)/);assert.match(s,/\$node\.Exists/);assert.match(s,/FileAttributes\]::Directory/);assert.match(s,/Assert-PlainDirectory \$leaf/);assert.match(s,/\$leaf\.GetAccessControl\(\$sections\)/);assert.doesNotMatch(s,/\.PSIsContainer\b/);
  assert.match(s,/SetOwner\(\$sid\)/);assert.match(s,/SetAccessRuleProtection\(\$true,\$false\)/);
  for(const token of ["ReparsePoint","FullControl","AreAccessRulesProtected","AreAccessRulesCanonical","GetAccessRules","GetOwner","IsInherited","EnumerateFileSystemEntries"])assert.ok(s.includes(token),token);
  assert.doesNotMatch(s,/\b(?:icacls|takeown|Set-Acl|ExecutionPolicy Bypass)\b/i);
});
