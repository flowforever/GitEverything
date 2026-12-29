// Supplemental native tests run in their own discarded Linux job and profile.
// A marker requires a real WebKit/OS or real Tauri IPC interaction. No marker
// from this dispatcher alone is a pass, and "agent" uses a synthetic local CLI.
import assert from "node:assert/strict";
import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";

export const NATIVE_SCENARIOS = Object.freeze([
  "preferences", "profile-restart", "clone", "diff", "agent", "diagnostics", "diagnostics-export", "global-worktrees", "stash-refusal", "cross-repo-create", "sync-failure", "branch-gap", "stash-pop-gap", "picker-refusal", "agent-hook-candidate", "app-window-handoff", "app-lifecycle", "app-legacy-profile", "app-keyboard-focus", "app-settings-damage", "app-optional-missing", "app-optional-empty", "app-optional-mixed", "repo-auto-scan", "repo-library", "history-metadata", "repo-identity", "repo-layout-restart", "worktree-follow", "repo-external-actions", "tools-task", "security-preview", "int003-terminal", "int003-research", "int003-automation",
]);
export function validateNativeScenario(value) {
  assert.ok(NATIVE_SCENARIOS.includes(value), "Unknown native supplemental scenario");
  return value;
}
export function checkIsolationEvidence(e, { root, uid, namespace, mountNamespace, interfaces }) {
  assert.equal(e.fixtureRoot, root);
  assert.equal(e.schemaVersion,1);
  assert.equal(e.uid, uid);
  assert.equal(e.capabilitiesDropped,true);
  assert.equal(e.noNewPrivileges,true);
  assert.deepEqual(e.supplementaryGroups,[]);
  assert.ok(Number.isSafeInteger(uid) && uid > 0, "Native fixture must run unprivileged");
  assert.match(e.parentNetns, /^net:\[\d+\]$/);
  assert.match(e.privateNetns, /^net:\[\d+\]$/);
  assert.notEqual(e.parentNetns, e.privateNetns, "Network namespace not isolated");
  assert.equal(e.privateNetns, namespace);
  assert.match(e.parentMountns,/^mnt:\[\d+\]$/);
  assert.match(e.privateMountns,/^mnt:\[\d+\]$/);
  assert.notEqual(e.parentMountns,e.privateMountns);
  assert.equal(e.privateMountns,mountNamespace);
  assert.equal(e.credentialEnvironmentAllowlistOnly,true);
  assert.equal(e.freshGhConfig,true);
  assert.equal(e.freshGlabConfig,true);
  assert.deepEqual(interfaces, ["lo"], "Only loopback interface allowed");
  assert.equal(e.loopbackOnly, true);
  assert.equal(e.noNonLoopbackRoutes, true);
  assert.equal(e.defaultRoute,false);
  assert.deepEqual(e.networkBefore.interfaces,["lo"]);
  assert.equal(e.networkBefore.nonLoopbackRoutes,0);
  assert.equal(e.networkBefore.defaultRoute,false);
}
export function assertSupplementalIsolation(env = process.env) {
  assert.equal(process.platform, "linux");
  assert.equal(env.GITHUB_ACTIONS, "true");
  assert.equal(env.RUNNER_OS, "Linux");
  assert.equal(env.GE_NATIVE_NETWORK_ISOLATED, "1");
  const root=realpathSync(env.GE_NATIVE_DIR);
  assert.equal(path.dirname(root),realpathSync(env.RUNNER_TEMP));
  assert.match(path.basename(root), /^ge-native-e2e\.[a-zA-Z0-9]+$/);
  assert.equal(env.HOME,path.join(root,"home"));
  assert.equal(env.XDG_DATA_HOME,path.join(root,"data"));
  assert.equal(env.GH_CONFIG_DIR,path.join(root,"gh-config"));
  assert.equal(realpathSync(env.GH_CONFIG_DIR),env.GH_CONFIG_DIR);
  for (const token of ["GH_TOKEN","GITHUB_TOKEN","GH_ENTERPRISE_TOKEN","GITHUB_ENTERPRISE_TOKEN","GITLAB_TOKEN","GLAB_TOKEN"]) {
    assert.equal(env[token], undefined, "Inherited authentication environment is not allowed");
  }
  const file=path.join(root,"network-isolation.json");
  assert.ok(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink());
  assert.equal(realpathSync(file),file);
  const evidence=JSON.parse(readFileSync(file,"utf8"));
  const status=readFileSync("/proc/self/status","utf8");
  for(const capability of ["CapInh","CapPrm","CapEff","CapBnd","CapAmb"]) assert.match(status,new RegExp("^"+capability+":\\s+0+$","m"),"supplemental process has capabilities: "+capability);
  assert.match(status,/^NoNewPrivs:\s+1$/m);
  assert.equal(evidence.sourceSha,env.GITHUB_SHA);
  assert.equal(String(evidence.githubRunId),String(env.GITHUB_RUN_ID));
  assert.equal(evidence.scenario,env.GE_NATIVE_SCENARIO);
  assert.equal(evidence.result,"running");
  checkIsolationEvidence(evidence,{root,uid:process.getuid(),namespace:readlinkSync("/proc/self/ns/net"),mountNamespace:readlinkSync("/proc/self/ns/mnt"),interfaces:readdirSync("/sys/class/net").sort()});
  return evidence;
}
export async function runNativeSupplemental(scenario,args) {
  validateNativeScenario(scenario);
  const isolation=assertSupplementalIsolation();
  if (scenario==="preferences") {
    const {testNativeAppPreferences}=await import("./e2e-native-app-preferences.mjs");
    await testNativeAppPreferences(args);
  } else if (scenario==="profile-restart") {
    const {testNativeProfileRestart}=await import("./e2e-native-profile-restart.mjs");
    await testNativeProfileRestart(args);
  } else if (["app-window-handoff","app-lifecycle","app-legacy-profile","app-keyboard-focus","app-settings-damage"].includes(scenario)) {
    const {runNativeAppGlobal}=await import("./e2e-native-app-global.mjs");
    await runNativeAppGlobal(scenario,args);
  } else if (["app-optional-missing","app-optional-empty","app-optional-mixed"].includes(scenario)) {
    const {runNativeOptional}=await import("./e2e-native-app-optional.mjs");
    await runNativeOptional(scenario,args);
  } else if (scenario==="repo-auto-scan") {
    const {testNativeAutoScan}=await import("./e2e-native-auto-scan.mjs");
    await testNativeAutoScan(args);
  } else if (scenario==="repo-identity") {
    const {testNativeRepoIdentity}=await import("./e2e-native-repo-identity.mjs");
    await testNativeRepoIdentity(args);
  } else if (scenario==="repo-library" || scenario==="history-metadata") {
    const {testNativeClone}=await import("./e2e-native-clone.mjs");
    await testNativeClone(args);
    if(scenario==="repo-library") {
      const {testNativeRepoLibrary}=await import("./e2e-native-repo-library.mjs");
      await testNativeRepoLibrary(args);
    } else {
      const {testNativeHistoryMetadata}=await import("./e2e-native-history-metadata.mjs");
      await testNativeHistoryMetadata(args);
    }
  } else if (scenario==="repo-layout-restart") {
    const {testNativeRepoLayoutRestart}=await import("./e2e-native-repo-layout-restart.mjs");
    await testNativeRepoLayoutRestart(args);
  } else if (scenario==="worktree-follow") {
    const {testNativeWorktreeFollow}=await import("./e2e-native-worktree-follow.mjs");
    await testNativeWorktreeFollow(args);
  } else if (scenario==="repo-external-actions") {
    const {testNativeRepoExternalActions}=await import("./e2e-native-repo-external-actions.mjs");
    await testNativeRepoExternalActions(args);
  } else if (["int003-research","int003-automation"].includes(scenario)) {
    const {testNativeInt003Agent}=await import("./e2e-native-integration-agent.mjs");
    await testNativeInt003Agent(args);
  } else if (scenario==="int003-terminal") {
    const {testNativeInt003Terminal}=await import("./e2e-native-integration-terminal.mjs");
    await testNativeInt003Terminal(args);
  } else if (scenario==="tools-task") {
    const {testNativeToolsTask}=await import("./e2e-native-tools-task.mjs");
    await testNativeToolsTask(args);
  } else if (scenario==="security-preview") {
    const {testNativeSecurePreview}=await import("./e2e-native-security-preview.mjs");
    await testNativeSecurePreview(args);
  } else if (scenario==="clone") {
    const {testNativeClone}=await import("./e2e-native-clone.mjs");
    await testNativeClone(args);
  } else if (scenario==="global-worktrees" || scenario==="stash-refusal" || scenario==="cross-repo-create" || scenario==="sync-failure") {
    const {testNativeClone}=await import("./e2e-native-clone.mjs");
    await testNativeClone(args);
    if (scenario==="global-worktrees") {
      const {testNativeGlobalWorktrees}=await import("./e2e-native-global-worktrees.mjs");
      await testNativeGlobalWorktrees(args);
    } else if (scenario==="cross-repo-create") {
      const {testNativeCrossRepoCreate}=await import("./e2e-native-cross-repo-create.mjs");
      await testNativeCrossRepoCreate(args);
    } else if (scenario==="sync-failure") {
      const {testNativeSyncFailure}=await import("./e2e-native-sync-failure.mjs");
      await testNativeSyncFailure(args);
    } else {
      const {testNativeStashRefusal}=await import("./e2e-native-stash-refusal.mjs");
      await testNativeStashRefusal(args);
    }
  } else if (scenario==="branch-gap" || scenario==="stash-pop-gap" || scenario==="picker-refusal") {
    const {testNativeClone}=await import("./e2e-native-clone.mjs");
    if (scenario==="picker-refusal") {
      const {testNativePickerRefusal}=await import("./e2e-native-picker-refusal.mjs");
      await testNativePickerRefusal(args);
      await testNativeClone(args);
    } else {
      await testNativeClone(args);
      const {testNativeBranchGap,testNativeTwoStashPop}=await import("./e2e-native-git-gap-gui.mjs");
      await (scenario==="branch-gap"?testNativeBranchGap:testNativeTwoStashPop)(args);
    }
  } else if (scenario==="diff") {
    const {testNativeDiff}=await import("./e2e-native-diff.mjs");
    await testNativeDiff(args);
  } else if (scenario==="agent") {
    const {testNativeAgentBridge}=await import("./e2e-native-agent-bridge.mjs");
    await testNativeAgentBridge(args);
  } else if (scenario==="agent-hook-candidate") {
    const {testNativeAgentProgress}=await import("./e2e-native-agent-progress.mjs");
    await testNativeAgentProgress(args);
  } else if (["diagnostics","diagnostics-export"].includes(scenario)) {
    const {testNativeDiagnosticsPrivacy}=await import("./e2e-native-diagnostics-privacy.mjs");
    await testNativeDiagnosticsPrivacy({...args,exportOnly:scenario==="diagnostics-export"});
  }
  return isolation;
}
