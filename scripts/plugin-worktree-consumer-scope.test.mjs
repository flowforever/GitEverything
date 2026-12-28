import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validate,PARENT,TREE,PINS,UNCHANGED,GUARDS} from "./plugin-worktree-consumer-scope.mjs";
const env={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"a".repeat(40)};
function shape(){return {head:env.GITHUB_SHA,tree:"b".repeat(40),parent:PARENT,parentTree:TREE,dirty:"",paths:Object.keys(PINS).concat(GUARDS),entries:{...PINS,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+"c".repeat(40)+"\t"+p]))},unchanged:{...UNCHANGED}};}
test("exact consumer-only source/parent/product unchanged and immutable producer pins",()=>{
  const r=validate(shape(),env);assert.equal(r.expectedNewBuilds,0);assert.equal(r.expectedFixedSyntheticParityCases,3);assert.equal(r.productionAuthority,false);
  for(const alter of [o=>o.parent="c".repeat(40),o=>o.paths.push("src-tauri/src/lib.rs"),o=>o.paths.pop(),o=>o.dirty="M",o=>o.entries[Object.keys(PINS)[0]]="wrong",o=>o.unchanged.src="wrong"]){const o=shape();alter(o);assert.throws(()=>validate(o,env));}
  assert.throws(()=>validate(shape(),{...env,PROFILE:"daily"}));
});
test("exact three consumer targets no producers/builds and credentials isolated to restore",()=>{
  const w=readFileSync(".github/workflows/e2e-regression.yml","utf8");const block=w.split("\n  plugin-platform-forward-worktree-reference-consumer:\n")[1].split("\n  plugin-platform-forward-result:")[0];
  for(const target of ["x86_64-unknown-linux-gnu","x86_64-pc-windows-msvc","x86_64-apple-darwin"])assert.ok(block.includes(target));
  assert.doesNotMatch(block,/rustup|cargo |tauri build|pnpm build/);
  assert.match(block,/actions: read/);assert.match(block,/GH_TOKEN: \$\{\{ github.token \}\}/);
  assert.match(block,/test -z "\$\{GH_TOKEN\+x\}"/);assert.match(block,/test -z "\$\{GITHUB_TOKEN\+x\}"/);
  assert.match(w,/test "\$WORKTREE_PRODUCER" = skipped/);assert.match(w,/test "\$WORKTREE_CONSUMER" = success/);
  assert.match(w,/test "\$DYNAMIC_FRONTEND" = skipped/);assert.match(w,/test "\$DYNAMIC_NATIVE" = skipped/);
});
test("consumer runtime only pinned first-party exact bytes and independent typed parity",()=>{
  const s=readFileSync("examples/plugins/rust-worktree-status-reference/reference-runner.py","utf8");
  for(const token of ["REVIEWED_PRODUCER_PARENT","producer-identities.json","proof.native_format","proof.verify_parity","actualFixedSyntheticChildParity","installedSandboxVerified","SystemRoot"])assert.ok(s.includes(token),token);
  assert.doesNotMatch(s,/GE_WORKTREE_REFERENCE_EXPECTED_(?:COMPONENT|SIDECAR|WORKER|EXPORTER)_SHA256/);
  const c=readFileSync("scripts/plugin-worktree-reference-consumer.py","utf8");
  assert.match(c,/validate_archive/);assert.match(c,/verify_metadata/);assert.match(c,/archive.testzip\(\)/);assert.doesNotMatch(c,/extractall\(/);assert.match(c,/"curl","--disable"/);assert.match(c,/"--header","@-"/);assert.match(c,/fixed_curl\(signed,path,limit\)/);assert.match(c,/bearer_headers\(token\)/);assert.match(c,/1<=len\(token\)<=4096/);assert.doesNotMatch(c,/--location-trusted|--location"/);
});
