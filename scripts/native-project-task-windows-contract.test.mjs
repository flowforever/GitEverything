import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
const src=(p)=>readFileSync(new URL(p,import.meta.url),"utf8");
const win=src("../src-tauri/src/extensions/broker/project_task_plan/supervisor/windows_task.rs");
const supervisor=src("../src-tauri/src/extensions/broker/project_task_plan/supervisor.rs");
const proof=src("../src-tauri/src/extensions/broker/project_task_plan/installation.rs");
test("Windows host owns exact direct suspended process; verify private job before resume",()=>{
  const spawn=win.slice(win.indexOf("fn spawn(ready:"),win.indexOf("pub(super) fn run("));
  for (const value of ["ready.tool.node.path","ready.tool.entry.path","ready.cwd.path()","command_line(&args)","CREATE_SUSPENDED","CreateProcessW(app.as_ptr()","AssignProcessToJobObject","IsProcessInJob","verify_local_child_process","ready.tool.node.verify","ready.tool.entry.verify","ResumeThread"]) assert.ok(spawn.includes(value),value);
  assert.ok(spawn.indexOf("CreateProcessW(app.as_ptr()")<spawn.indexOf("AssignProcessToJobObject"));
  assert.ok(spawn.indexOf("AssignProcessToJobObject")<spawn.indexOf("ResumeThread"));
  assert.ok(spawn.indexOf("verify_local_child_process")<spawn.indexOf("ResumeThread"));
  assert.ok(spawn.indexOf("ready.verify_source")>spawn.indexOf("ready.tool.entry.verify"));
  assert.ok(spawn.indexOf("ready.verify_source")<spawn.indexOf("ResumeThread"));
  assert.match(supervisor,/ready.verify_source\(&mut \|\|live\(\)&&!handle.cancelled\(\)\)/);
  assert.doesNotMatch(spawn,/Command::new\(|OpenProcess\(/);
  assert.match(win,/JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE/);
  assert.match(win,/QueryInformationJobObject/);
  assert.match(win,/fn cleanup\(&self\)/);
  assert.match(win,/TerminateJobObject\(self.job.as_raw_handle\(\)/);
  assert.match(supervisor,/windows_task::run\(ready,handle.clone\(\),live\)/);
});
test("Windows uses explicit inherited handles, bounded reads and private cleared env",()=>{
  for(const pattern of [/bInheritHandle:0/, /DuplicateHandle\(/, /HANDLE_LIST/, /PeekNamedPipe\(/, /available as usize/, /for _ in 0\.\.16/, /Environment::create\(&ready\)/, /verify_local_profile_owner\(/, /npmrc-user/, /npmrc-global/, /env_block\(entries\)/, /YARN_IGNORE_PATH/, /pnpm_config_manage_package_manager_versions/, /npm_config_verify_deps_before_run/]) assert.match(win,pattern);
  assert.doesNotMatch(win,/std::env::vars\(/);
});
test("Windows Node trust checks actual PE executable header, not just filename or MZ",()=>{
  assert.ok(proof.includes('b"PE\\0\\0"'));
  assert.match(proof,/machine,0x014c\|0x8664\|0xaa64/);
  assert.match(proof,/characteristics&2!=0&&characteristics&0x2000==0/);
  assert.match(proof,/file.seek\(SeekFrom::Start\(0x3c\)\)/);
});
