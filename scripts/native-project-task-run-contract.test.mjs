import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decodeProjectRunStatus, decodeProjectRunCapability } from "../src/features/project-tools/native-project-run-contract.ts";

const file = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const owner = file("../src-tauri/src/extensions/broker/project_context/native_issuer.rs");
const supervisor = file("../src-tauri/src/extensions/broker/project_task_plan/supervisor.rs");
const plan = file("../src-tauri/src/extensions/broker/project_task_plan.rs");
const api = file("../src/features/project-tools/native-project-run-api.ts");
const app = file("../src-tauri/src/lib.rs");

test("native response contract rejects malformed/oversized status and preserves typed terminal state", () => {
  const value = { phase: "succeeded", output: "fixture\n", truncated: false, exitCode: 0 };
  assert.deepEqual(decodeProjectRunStatus(value), value);
  for (const patch of [{ phase: "unknown" }, { output: "x".repeat(256 * 1024 + 1) }, { truncated: 1 }, { exitCode: 1.25 }, { exitCode: undefined }]) {
    assert.equal(decodeProjectRunStatus({ ...value, ...patch }), null);
  }
  assert.deepEqual(decodeProjectRunStatus({ phase: "preparing", output: "", truncated: false, exitCode: null }), {
    phase: "preparing", output: "", truncated: false, exitCode: null,
  });
});

test("Run route accepts exact local source only and verifies observation, trust and owner", () => {
  const route = owner.slice(owner.indexOf("pub(crate) async fn project_tools_run("), owner.indexOf("pub(crate) fn project_tools_run_status("));
  for (const pattern of [/lease_id:String,revision:String/, /manifest_path:String,manifest_digest:String,script:String/, /window_owner\(&window,true\)/, /trusted_installation\(/, /reserve_run\(/, /plans.prepare\(/, /task_is_trusted\(/, /if !approved/, /plans.consume\(/, /remember_task\(/, /supervisor::run\(/, /builtin_epoch\(&watch_window\)/]) {
    assert.match(route, pattern);
  }
  assert.match(owner, /o.identity.revision==revision&&o.manifests.get\(manifest_path\)/);
  assert.match(owner, /state\.observation=if result\.complete/);
  assert.match(owner, /retire_run\(&mut state\)/);
  for (const command of ["run_available","run","run_status","stop"]) {
    assert.match(app,new RegExp("native_issuer::project_tools_"+command+","));
    assert.match(api,new RegExp('"project_tools_'+command+'"'));
  }
  assert.doesNotMatch(api, /executable:|argv:|cwd:|shell:|pid:/);
});

test("one-use exact task plan consumed before spawn and source is rechecked", () => {
  assert.match(plan,/self\.pending\.take\(\)/);
  assert.match(plan,/grant\.id!=id/);
  assert.match(plan,/p\.tool\.verify\(&mut live\)/);
  assert.match(plan,/let final_snapshot=fresh\(/);
  assert.match(plan,/resolve\(&final_snapshot/);
  assert.match(plan,/vec!\[tool\.entry\.path\.as_os_str\(\)\.to_owned\(\)\]/);
  assert.match(plan,/args.extend\(\[OsString::from\("run"\),OsString::from\(script\)\]\)/);
});

test("Linux/macOS candidate owned direct argv, bounded plain output, stop while group leader unreaped, unsupported platforms closed", () => {
  for (const pattern of [/cfg!\(any\(target_os="linux",target_os="macos",windows\)\)/, /Manager::Pnpm=>/, /Manager::Yarn=>/, /Command::new\(&ready\.tool\.node\.path\)/,
    /cmd.args\(&ready.argv\)/, /env_clear\(\)/, /process_group\(0\)/, /libc::WNOWAIT/, /libc::kill\(-self.pgid/, /self\.exited\(\)\.is_err\(\)/,
    /info.si_pid;/, /info.si_pid\(\)/, /self.kill_group\(\);\s*let result=self.child.wait\(\)/, /MAX_OUTPUT/, /MAX_RUN/, /PR_SET_PDEATHSIG/]) {
    assert.match(supervisor, pattern);
  }
  const profile=supervisor.slice(supervisor.indexOf("fn profile("),supervisor.indexOf("pub(super) fn run("));
  assert.doesNotMatch(profile,/Command::new\("(?:sh|bash|cmd|powershell)"/);
});


test("capability response is scoped and differentiates trust from platform support", () => {
  const noTrust={platformAvailable:true,available:false,toolchainLabel:null,manager:null};
  assert.deepEqual(decodeProjectRunCapability(noTrust),noTrust);
  const supported={platformAvailable:true,available:true,toolchainLabel:"pnpm 10.26.0",manager:"pnpm"};
  assert.deepEqual(decodeProjectRunCapability(supported),supported);
  const unsupported={...supported,platformAvailable:false,available:false};
  assert.deepEqual(decodeProjectRunCapability(unsupported),unsupported);
  assert.equal(decodeProjectRunCapability({...supported,platformAvailable:false}),null);
  assert.equal(decodeProjectRunCapability({...supported,manager:"yarn"}),null);
  assert.equal(decodeProjectRunCapability({...noTrust,available:true}),null);
  assert.match(owner,/pub\(crate\) fn project_tools_run_capability/);
  assert.match(api,/"project_tools_run_capability"/);
});

test("manager profiles block auto-switch and auto-install redirects; private npm rc files distinct", () => {
  for (const pattern of [/npmrc-user/, /npmrc-global/, /create_new\(true\)/, /npm_config_manage_package_manager_versions","false"/, /pnpm_config_verify_deps_before_run","false"/, /npm_config_offline","true"/, /YARN_IGNORE_PATH","1"/, /YARN_ENABLE_NETWORK","0"/]) assert.match(supervisor,pattern);
  for (const pattern of [/executionEnv","devEngines","pnpm","configDependencies"/, /"\.env\.yarn"/, /root.path\(\).ancestors\(\).skip\(1\)/, /"--no-default-rc"/, /"--offline"/, /let final_cwd=cwd_for/]) assert.match(plan,pattern);
});
