import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const native = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const issuer = native("../src-tauri/src/extensions/broker/project_context/native_issuer.rs");
const proof = native("../src-tauri/src/extensions/broker/project_task_plan/installation.rs");
const plan = native("../src-tauri/src/extensions/broker/project_task_plan.rs");
const app = native("../src-tauri/src/lib.rs");

test("native trust command chooses paths, confirms, and checks actual lease and registration", () => {
  const route = issuer.slice(issuer.indexOf("pub(crate) async fn project_tools_trust_node_toolchain"), issuer.indexOf("pub(crate) async fn project_tools_scan"));
  assert.match(route, /window:WebviewWindow,lease_id:String/);
  for (const expression of [/window_owner\(&window,true\)/, /builtin_epoch\(&window\)/, /host\.active\(/, /require_registered\(/, /pick_file\(/, /pick_folder\(/, /candidate\.summary\(/, /if !approved/, /proof\.recheck\(/, /publish_project_result\(/, /trusted_tools\.insert\(/]) {
    assert.match(route, expression);
  }
  assert.match(app, /native_issuer::project_tools_trust_node_toolchain,/);
  assert.doesNotMatch(route, /std::process|Command::new|tokio::process|\.spawn\(/);
});

test("trust is per registration and removed on native invalidation", () => {
  assert.match(issuer, /trusted_tools:HashMap<Uuid,Arc<InstalledProof>>/);
  assert.match(issuer, /trusted_tools\.clear\(\)/);
  assert.match(issuer, /trusted_tools\.retain\(\|id,_\|known\.contains_key\(id\)\)/);
  assert.match(issuer, /known\.active\.target\.account!=lease\.0\.target\.account/);
  assert.match(issuer, /trusted_tools\.get\(&lease\.registration\(\)\)/);
});

test("closed supported distributions and whole-tree check; no proxy or process", () => {
  for (const expression of [/manifest::names\(/, /tool_file_check\(/, /meta\.file_type\(\)\.is_symlink\(\)/, /MAX_DISTRIBUTION_BYTES/, /serde_json::from_slice::<Unique>/, /native_binary\(/, /\("npm",10\|11\)/, /\("pnpm",10\)/, /\("@yarnpkg\/cli-dist",4\)/, /Distribution::read\(&self.root,live\)\?!=self.tree/]) {
    assert.match(proof, expression);
  }
  assert.doesNotMatch(proof, /std::process|Command::new|tokio::process|\.spawn\(/);
  assert.match(plan, /if record\.proof\.is_none\(\)/);
  assert.match(plan, /if let Some\(proof\)=&self\.proof\{proof\.verify\(live\)\?;\}/);
  // Run receipts now originate only in the native owner, never in a renderer payload.
  assert.match(plan, /struct NativeClick\{pub\(super\) selection:Selection\}/);
  assert.match(plan, /struct NativeRunGrant\{pub\(super\) id:Uuid\}/);
});
