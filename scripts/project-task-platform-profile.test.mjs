import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import test from "node:test";

const source = readFileSync(new URL("../src-tauri/src/extensions/broker/project_task_plan/supervisor.rs", import.meta.url), "utf8");
test("Darwin and Linux use ABI-specific siginfo and Linux-only parent-death flag", () => {
  assert.match(source,/cfg\(target_os="linux"\)\] let observed=unsafe\{info.si_pid\(\)\}/);
  assert.match(source,/cfg\(target_os="macos"\)\] let observed=info.si_pid/);
  assert.match(source,/let mut info:libc::siginfo_t=unsafe\{std::mem::zeroed\(\)\}/);
  assert.match(source,/observed!=self.pgid/);
  assert.match(source,/cfg\(target_os="linux"\)\]\s*unsafe\{cmd.pre_exec/);
});
const node = process.env.GE_TASK_SYNTH_NODE;
const npm = process.env.GE_TASK_SYNTH_NPM_ENTRY;
// Explicit isolated test-only fixture paths, not discovery or production trust.
test("installed npm direct argv with two distinct empty rc files runs synthetic task", { skip: !node || !npm }, () => {
  assert.ok(isAbsolute(node) && isAbsolute(npm));
  assert.equal(realpathSync(node),node);
  assert.equal(realpathSync(npm),npm);
  assert.equal(basename(node),"node");
  assert.equal(basename(npm),"npm-cli.js");
  const metadata=JSON.parse(readFileSync(join(dirname(npm),"..","package.json"),"utf8"));
  assert.equal(metadata.name,"npm");
  assert.match(metadata.version,/^(10|11)\.\d+\.\d+$/);
  const temp=mkdtempSync(join(tmpdir(),"ge-native-task-profile-"));
  try {
    const project=join(temp,"project"),home=join(temp,"home");
    mkdirSync(project);mkdirSync(home);
    const user=join(home,"npmrc-user"),global=join(home,"npmrc-global");
    writeFileSync(user,"");writeFileSync(global,"");
    writeFileSync(join(project,"package.json"),JSON.stringify({name:"ge-native-profile-synthetic",private:true,packageManager:"npm@"+metadata.version,scripts:{fixture:"node -e \"process.stdout.write('GE_ACTIVE_TASK_OK\\n')\""}}));
    const result=spawnSync(node,[npm,"run","fixture"],{
      cwd:project,encoding:"utf8",timeout:10_000,maxBuffer:64*1024,
      env:{PATH:dirname(node)+":/usr/bin:/bin",HOME:home,XDG_CONFIG_HOME:home,XDG_CACHE_HOME:home,TMPDIR:home,
        LANG:"C.UTF-8",CI:"1",NO_COLOR:"1",npm_config_userconfig:user,npm_config_globalconfig:global,
        npm_config_script_shell:"/bin/sh",npm_config_update_notifier:"false",npm_config_audit:"false",npm_config_fund:"false",npm_config_cache:home,npm_config_prefix:home},
    });
    assert.equal(result.status,0,result.stderr);
    assert.match(result.stdout,/GE_ACTIVE_TASK_OK/);
  } finally { rmSync(temp,{recursive:true,force:true}); }
});
