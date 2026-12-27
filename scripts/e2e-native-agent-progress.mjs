// Production Hook command + normal native IPC, with strictly synthetic input.
// This module is a candidate for an isolated hosted native-agent supplemental
// job, never a renderer pass, real provider pass, or positive external app open.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync,
  unlinkSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import { prepareAgentFixture, validateAgentFixtureRoot } from "./e2e-native-agent-bridge.mjs";
import { assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";

export const HOOK_CANDIDATE_SCENARIO = "agent-hook-candidate";
const MARKER = "giteverything-agent-progress-v1";
const SESSION = "00000000-0000-4000-8000-000000000077";
const CLAUDE_SESSION = "fixture-claude-session";
const CANARY = "synthetic-hook-payload-must-not-persist";
const FILE_A = "fixture-codex.txt";
const FILE_B = "fixture-claude.txt";

export function nativeHookPaths(root, home, binary) {
  validateAgentFixtureRoot(root, home);
  assert.equal(binary, path.join(root, "gitdesktop"));
  const file = lstatSync(binary);
  assert.ok(file.isFile() && !file.isSymbolicLink() && (file.mode & 0o100) !== 0);
  assert.equal(realpathSync(binary), binary);
  const paths = { home, binary, data: path.join(root, "data"), config: path.join(root, "config"), cache: path.join(root, "cache") };
  for (const p of [paths.data, paths.config, paths.cache]) {
    assert.equal(realpathSync(p), p);
    assert.ok(lstatSync(p).isDirectory());
  }
  return paths;
}

export function hookInvocation(paths, fixture, provider, cwd, event, call, name, input, response = {}) {
  assert.ok(provider === "codex" || provider === "claude");
  assert.ok([fixture.repo, fixture.worktree, path.join(path.dirname(paths.home), "home", "FixtureCheckout")].includes(cwd));
  assert.equal(realpathSync(cwd), cwd);
  assert.ok(["PreToolUse", "PostToolUse", "PostToolUseFailure", "PermissionDenied"].includes(event));
  assert.ok((provider === "codex" ? ["apply_patch", "Bash"] : ["Edit", "Bash"]).includes(name));
  assert.match(call, /^fixture-[a-z-]+$/);
  return {
    binary: paths.binary,
    argv: ["agent-progress", provider, MARKER],
    options: {
      cwd,
      env: {
        PATH: "/usr/bin:/bin",
        HOME: paths.home,
        XDG_DATA_HOME: paths.data,
        XDG_CONFIG_HOME: paths.config,
        XDG_CACHE_HOME: paths.cache,
        LANG: "C.UTF-8",
        LC_ALL: "C.UTF-8",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_SYSTEM: "/dev/null",
        GIT_CONFIG_GLOBAL: "/dev/null",
        GIT_ALLOW_PROTOCOL: "file",
        GIT_TERMINAL_PROMPT: "0",
      },
      input: JSON.stringify({
        cwd, session_id: provider === "codex" ? SESSION : CLAUDE_SESSION,
        tool_use_id: call, hook_event_name: event, tool_name: name,
        tool_input: input, tool_response: response,
      }),
      encoding: "utf8",
      timeout: 10_000,
      maxBuffer: 64 * 1024,
    },
  };
}

export function assertHookSilent(result) {
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 0);
  assert.equal(result.stdout, "", "Hooks cannot inject text into agent");
  assert.equal(result.stderr, "", "Hooks cannot inject diagnostics into agent");
}

export function assertExactHookMetadata(event, provider, cwd, call, paths, status) {
  assert.deepEqual(Object.keys(event).sort(), ["paths", "provider", "sessionId", "status", "timestamp", "toolUseId", "worktreePath"]);
  assert.equal(event.provider, provider);
  assert.equal(event.sessionId, provider === "codex" ? SESSION : CLAUDE_SESSION);
  assert.equal(event.worktreePath, cwd);
  assert.equal(event.toolUseId, call);
  assert.deepEqual(event.paths, paths);
  assert.equal(event.status, status);
  assert.ok(Number.isSafeInteger(event.timestamp) && event.timestamp > 0);
  assert.ok(!JSON.stringify(event).includes(CANARY));
}

export function inspectRawInbox(data, events) {
  // The released fork's identity is distinct from the Tauri test package ID.
  // Only known exact fixture paths are inspected; no search of real home.
  const candidates = ["io.github.flowforever.gitdesktop", "com.thebguy.gitdesktop"]
    .map((id) => path.join(data, id, "agent-progress-v1", "events"))
    .filter(existsSync);
  assert.equal(candidates.length, 1, "Expected one exact stable native hook inbox");
  const inbox = candidates[0];
  assert.equal(realpathSync(inbox), inbox);
  const files = readdirSync(inbox).filter((name) => name.endsWith(".json"));
  assert.equal(files.length, events.length);
  const entries=[];
  for (const filename of files.sort()) {
    const p = path.join(inbox, filename);
    const stat = lstatSync(p);
    assert.ok(stat.isFile() && !stat.isSymbolicLink());
    assert.equal(stat.mode & 0o077, 0);
    const bytes = readFileSync(p, "utf8");
    assert.ok(!bytes.includes(CANARY));
    const value = JSON.parse(bytes);
    const match=events.filter(event=>value.event.toolUseId===event.toolUseId &&
      value.event.provider===event.provider && value.event.sessionId===event.sessionId &&
      value.event.worktreePath===event.worktreePath);
    assert.equal(match.length,1);
    assert.deepEqual(value.event,match[0]);
    assert.ok(!Object.hasOwn(value, "tool_input") && !Object.hasOwn(value, "tool_response"));
    entries.push({filename,sha256:createHash("sha256").update(bytes).digest("hex"),mode:stat.mode&0o777,event:value.event});
  }
  return entries;
}

export async function testNativeAgentProgress({ dom, record, out }) {
  // Hard gate: cannot run this against a user's local desktop.
  assertSupplementalIsolation();
  assert.equal(process.env.GE_NATIVE_SCENARIO, HOOK_CANDIDATE_SCENARIO);
  assert.equal(out,process.env.GE_E2E_OUTPUT_DIR);
  assert.equal(realpathSync(out),out);
  const root = process.env.GE_NATIVE_DIR;
  const env = nativeHookPaths(root, process.env.HOME, process.env.GE_NATIVE_BIN);
  for (const [name, expected] of [["XDG_DATA_HOME",env.data],["XDG_CONFIG_HOME",env.config],["XDG_CACHE_HOME",env.cache]]) {
    assert.equal(process.env[name], expected);
  }
  assert.equal(process.env.CODEX_HOME, undefined);
  const outside = path.join(env.home, "FixtureCheckout");
  assert.equal(process.env.GE_NATIVE_REPO, outside);
  assert.equal(realpathSync(outside), outside);
  const fixture = prepareAgentFixture(root, env.home);
  const paths = {
    codex: path.join(env.home, ".codex", "hooks.json"),
    claude: path.join(env.home, ".claude", "settings.json"),
  };
  const original = {
    fixtureSetting: "preserve me",
    hooks: { Stop: [{ hooks: [{ type: "command", command: "fixture-user-hook-never-run" }] }] },
  };
  const seed = JSON.stringify(original);
  const invoke = (command,args={}) => dom(
    "return window.__TAURI_INTERNALS__.invoke(arguments[0],arguments[1])",
    [command,args],
  );
  const config = (provider,action) => invoke("agent_progress_configure", {
    provider, action, configRoot: provider === "codex" ? path.dirname(paths.codex) : null,
  });
  const settings = () => invoke("agent_progress_settings");
  const read = (repoPath) => invoke("agent_progress_read", { repoPath });
  const active = () => invoke("agent_progress_active");
  const recent = () => invoke("agent_progress_recent_repositories");
  const hook = (...args) => {
    const x = hookInvocation(env, fixture, ...args);
    const receipt=spawnSync(x.binary, x.argv, x.options);
    assertHookSilent(receipt);
    const payload=JSON.parse(x.options.input);
    observed.hookReceipts.push({provider:x.argv[1],cwd:payload.cwd,event:payload.hook_event_name,call:payload.tool_use_id,exitCode:receipt.status,stdoutBytes:Buffer.byteLength(receipt.stdout),stderrBytes:Buffer.byteLength(receipt.stderr)});

  };
  const recordNative = (id,name,details) => record(id,name,{
    ...details, entry:"direct-native-ipc-and-shipped-hook-process", syntheticProvider:true,
    noUserFiles:true, notUiOrRealProvider:true,
  });
  const observed={schemaVersion:1,scope:"native-hook-candidate-only-not-admission",fixtureRoot:root,repo:fixture.repo,worktree:fixture.worktree,outside,hookReceipts:[],providers:[]};
  const installed = [];
  let scoped = false;
  const seeded = [];
  try {
    const initial = await settings();
    assert.deepEqual(initial.scopeRoots, []);
    assert.equal(initial.autoTrackRegistered, false);
    assert.ok(initial.providers.every(p=>!p.installed && p.supported));
    for (const [provider, p] of Object.entries(paths)) {
      assert.equal(initial.providers.find(x=>x.provider===provider).configPath,p);
      assert.ok(!existsSync(p), "Refusing to replace pre-existing config");
      if (!existsSync(path.dirname(p))) mkdirSync(path.dirname(p), {mode:0o700});
      assert.equal(realpathSync(path.dirname(p)),path.dirname(p));
      writeFileSync(p,seed,{flag:"wx",mode:0o600});
      seeded.push(p);
      const preview=await config(provider,"preview");
      assert.equal(preview.configPath,p);
      assert.equal(preview.installed,false);
      assert.equal(readFileSync(p,"utf8"),seed);
      installed.push(provider); // cleanup even if an install changed files then failed
      const result=await config(provider,"install");
      assert.equal(result.installed,true);
      assert.equal(result.lastEventAt,null);
      const doc=JSON.parse(readFileSync(p,"utf8"));
      assert.deepEqual(doc.hooks.Stop,original.hooks.Stop);
      assert.equal(doc.fixtureSetting,original.fixtureSetting);
      assert.ok(JSON.stringify(doc).includes(MARKER));
      const reinstall=await config(provider,"install");
      observed.providers.push({provider,preview,installed:result,reinstall,remainingUserHook:doc.hooks.Stop});
      assert.deepEqual(JSON.parse(readFileSync(p,"utf8")),doc,"Idempotent install");
    }
    const scope=await invoke("agent_progress_set_scope",{repoPath:fixture.repo,enabled:true});
    scoped=true;
    assert.deepEqual(scope.scopeRoots,[fixture.repo]);
    assert.deepEqual(await active(),[]);
    const codexInput={command:"*** Begin Patch\n*** Add File: "+FILE_A+"\n+"+CANARY+"\n*** End Patch"};
    const claudeInput={file_path:FILE_B,new_string:CANARY};
    hook("claude",outside,"PreToolUse","fixture-outside","Edit",claudeInput);
    observed.outsideRead=await read(outside);
    assert.deepEqual(observed.outsideRead,{scopeEnabled:false,events:[]});
    hook("codex",fixture.worktree,"PreToolUse","fixture-codex","apply_patch",codexInput);
    hook("claude",fixture.repo,"PreToolUse","fixture-claude","Edit",claudeInput);
    const pending=await active();
    observed.activeBefore=pending;
    assert.equal(pending.length,2);
    assertExactHookMetadata(pending.find(x=>x.provider==="codex"),"codex",fixture.worktree,"fixture-codex",[FILE_A],"pending");
    assertExactHookMetadata(pending.find(x=>x.provider==="claude"),"claude",fixture.repo,"fixture-claude",[FILE_B],"pending");
    observed.recentBefore=await recent();
    assert.deepEqual(observed.recentBefore.map(r=>[r.repoPath,r.editing]),[[fixture.repo,true]]);
    // This is test-owned real filesystem mutation, not invocation of a provider.
    writeFileSync(path.join(fixture.worktree,FILE_A),"fixture edited\n",{flag:"wx",mode:0o600});
    writeFileSync(path.join(fixture.repo,FILE_B),"fixture edited\n",{flag:"wx",mode:0o600});
    observed.gitChanges={
      linked:fixture.git(fixture.worktree,"status","--porcelain=v1"),
      main:fixture.git(fixture.repo,"status","--porcelain=v1"),
    };
    assert.deepEqual(observed.gitChanges,{linked:"?? "+FILE_A,main:"?? "+FILE_B});
    for(const [provider,cwd,call,tool,input] of [
      ["codex",fixture.worktree,"fixture-codex","apply_patch",codexInput],
      ["claude",fixture.repo,"fixture-claude","Edit",claudeInput],
    ]) {
      hook(provider,cwd,"PostToolUse",call,tool,input,{result:CANARY});
      hook(provider,cwd,"PostToolUse",call,tool,input,{result:CANARY});
      hook(provider,cwd,"PreToolUse",call,tool,input);
    }
    observed.activeAfter=await active();
    assert.deepEqual(observed.activeAfter,[]);
    const terminal=(await read(fixture.worktree)).events;
    observed.terminal=terminal;
    assert.equal(terminal.length,2);
    assertExactHookMetadata(terminal.find(x=>x.provider==="codex"),"codex",fixture.worktree,"fixture-codex",[FILE_A],"reported");
    assertExactHookMetadata(terminal.find(x=>x.provider==="claude"),"claude",fixture.repo,"fixture-claude",[FILE_B],"reported");
    // Group-level read can contain both checkouts, but exact per-event path is mandatory.
    const terminalMain=(await read(fixture.repo)).events;
    assert.deepEqual(terminalMain,terminal);
    observed.recentAfter=await recent();
    assert.deepEqual(observed.recentAfter.map(r=>[r.repoPath,r.editing]),[[fixture.repo,false]]);
    observed.rawInboxBefore=inspectRawInbox(env.data,terminal);
    const rejectOpen=async(repoPath,sessionId)=>{
      const response=await dom(
        "return window.__TAURI_INTERNALS__.invoke('agent_progress_open_codex_session', {repoPath:arguments[0],sessionId:arguments[1]}).then(()=>({ok:true}),error=>({ok:false,refusal:String(typeof error==='string'?error:JSON.stringify(error))}))",
        [repoPath,sessionId],
      );
      assert.equal(response.ok,false);
      return {repoPath,sessionId,error:response.refusal};
    };
    observed.wrongCheckout=await rejectOpen(fixture.repo,SESSION);
    assert.match(observed.wrongCheckout.error,/not recorded for the selected worktree/i);
    observed.invalidSession=await rejectOpen(fixture.worktree,"invalid?prompt=fixture");
    assert.match(observed.invalidSession.error,/Invalid Codex session ID/i);
    // Never invoke a positive external codex:// URL; it is out of this test's scope.
    recordNative("GE-AG-001","native hook preview install both providers exact checked-out metadata and existing config preservation",{providers:2,exactNativeHookProcess:true});
    recordNative("GE-AG-002","native hook distinct worktrees and duplicate late pre/post preserve two terminal metadata rows",{worktrees:2,duplicateSuppressed:true});
    recordNative("GE-AG-005","native hook real active/recent repository command snapshots change pending to reported without duplicates",{active:0,recent:1});
    recordNative("GE-AG-001","native hook refuses wrong-checkout and malformed Codex session opens and inbox excludes payload",{negativeOnly:true});
    // Disabling scope rejects later events and hides previously visible rows.
    const off=await invoke("agent_progress_set_scope",{repoPath:fixture.repo,enabled:false});
    scoped=false;
    assert.deepEqual(off.scopeRoots,[]);
    hook("claude",fixture.repo,"PreToolUse","fixture-after-disable","Edit",claudeInput);
    observed.disabledRead=await read(fixture.repo);
    observed.disabledActive=await active();
    observed.disabledRecent=await recent();
    assert.deepEqual(observed.disabledRead,{scopeEnabled:false,events:[]});
    assert.deepEqual(observed.disabledActive,[]);
    assert.deepEqual(observed.disabledRecent,[]);
    observed.rawInboxAfter=inspectRawInbox(env.data,terminal);
    assert.deepEqual(observed.rawInboxAfter,observed.rawInboxBefore);
    for(const provider of [...installed].reverse()) {
      const response=await config(provider,"remove");
      assert.equal(response.installed,false);
      const preserved=JSON.parse(readFileSync(paths[provider],"utf8"));
      assert.deepEqual(preserved,original);
      observed.providers.find(x=>x.provider===provider).removed={response,preserved};
    }
    installed.length=0;
    recordNative("GE-AG-001","native hook disable scope and remove own config preserves unrelated user handlers",{scopeDisabled:true,selectiveRemoval:true});
    unlinkSync(path.join(fixture.worktree,FILE_A));
    unlinkSync(path.join(fixture.repo,FILE_B));
    fixture.assertUnchanged();
    observed.restoredCheckout=true;
    writeFileSync(path.join(out,"native-agent-hook-observations.json"), JSON.stringify(observed,null,2)+"\n",{flag:"wx",mode:0o600});
  } finally {
    // All writes were restricted to startup-verified fresh fixture files.
    if(scoped) await invoke("agent_progress_set_scope",{repoPath:fixture.repo,enabled:false});
    for(const provider of installed.reverse()) await config(provider,"remove");
    for(const p of seeded) {
      assert.equal(realpathSync(p),p);
      unlinkSync(p);
    }
    fixture.cleanup();
  }
}
