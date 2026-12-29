import assert from "node:assert/strict";
import test from "node:test";
import {checkIsolationEvidence,validateNativeScenario} from "./e2e-native-supplemental.mjs";
const fixtureRoot="/tmp/ge-native-e2e.fixture";
const evidence={fixtureRoot,uid:1001,parentNetns:"net:[100]",privateNetns:"net:[200]",parentMountns:"mnt:[101]",privateMountns:"mnt:[201]",credentialEnvironmentAllowlistOnly:true,freshGhConfig:true,freshGlabConfig:true,loopbackOnly:true,noNonLoopbackRoutes:true,defaultRoute:false,schemaVersion:1,capabilitiesDropped:true,noNewPrivileges:true,supplementaryGroups:[],networkBefore:{interfaces:["lo"],nonLoopbackRoutes:0,defaultRoute:false}};
const actual={root:fixtureRoot,uid:1001,namespace:"net:[200]",mountNamespace:"mnt:[201]",interfaces:["lo"]};
test("reviewed supplemental scenarios only",()=>{
  for (const scenario of ["preferences","profile-restart","clone","diff","agent","diagnostics","diagnostics-export","global-worktrees","stash-refusal","cross-repo-create","sync-failure","branch-gap","stash-pop-gap","picker-refusal","agent-hook-candidate","app-window-handoff","app-lifecycle","app-legacy-profile","app-keyboard-focus","app-settings-damage","app-optional-missing","app-optional-empty","app-optional-mixed","int003-terminal","int003-research","int003-automation"]) assert.equal(validateNativeScenario(scenario),scenario);
  for (const scenario of ["core","",undefined,"../../other","clone;rm","agent-hook-candidate;rm","agent-hook-candidate-extra","int003-terminal-extra","int003-research-extra","int003-automation-extra"]) assert.throws(()=>validateNativeScenario(scenario));
});
test("network isolation requires genuine distinct namespace, nonroot and loopback only",()=>{
  checkIsolationEvidence(evidence,actual);
  for (const e of [{...evidence,fixtureRoot:"/home/user"},{...evidence,privateNetns:evidence.parentNetns},{...evidence,loopbackOnly:false},{...evidence,noNonLoopbackRoutes:false},{...evidence,uid:0}]) assert.throws(()=>checkIsolationEvidence(e,actual));
  assert.throws(()=>checkIsolationEvidence(evidence,{...actual,namespace:evidence.parentNetns}));
  assert.throws(()=>checkIsolationEvidence(evidence,{...actual,mountNamespace:evidence.parentMountns}));
  assert.throws(()=>checkIsolationEvidence(evidence,{...actual,interfaces:["eth0","lo"]}));
  assert.throws(()=>checkIsolationEvidence({...evidence,uid:0},{...actual,uid:0}));
});
