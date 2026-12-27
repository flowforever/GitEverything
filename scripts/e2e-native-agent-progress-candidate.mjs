// Non-admitting candidate evidence check. No matrix policy or admission
// dispatch consumes this separate workflow's output.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { sourceIdentity } from "./e2e-source-identity.mjs";
import { assertExactHookMetadata, HOOK_CANDIDATE_SCENARIO as scenario } from "./e2e-native-agent-progress.mjs";
import { checkIsolationEvidence } from "./e2e-native-supplemental.mjs";
const sha=/^[a-f0-9]{40}$/;
const digest=/^[a-f0-9]{64}$/;
export const CANDIDATE_MARKERS=Object.freeze([
  ["GE-APP-001","real fresh-profile WebView starts"],
  ["GE-REP-001","native folder picker opens actual checkout and Changes"],
  ["GE-GIT-001","real GUI Stage changes only index"],
  ["GE-GIT-001","real GUI Unstage preserves working file and HEAD"],
  ["GE-AG-001","native hook preview install both providers exact checked-out metadata and existing config preservation"],
  ["GE-AG-002","native hook distinct worktrees and duplicate late pre/post preserve two terminal metadata rows"],
  ["GE-AG-005","native hook real active/recent repository command snapshots change pending to reported without duplicates"],
  ["GE-AG-001","native hook refuses wrong-checkout and malformed Codex session opens and inbox excludes payload"],
  ["GE-AG-001","native hook disable scope and remove own config preserves unrelated user handlers"],
].map(row=>Object.freeze(row)));
export function verifyCandidate(report,net,obs,expected) {
  assert.equal(report.schemaVersion,1);
  assert.equal(report.scope,"actual isolated Linux native supplemental partial subchecks; synthetic fixtures, no native pass until execution and independent audit");
  assert.equal(report.platform,"linux");
  assert.equal(report.layer,"native");
  assert.equal(report.scenario,scenario);
  assert.equal(report.outcome,"subchecks-passed");
  assert.match(report.sourceSha,sha);
  assert.match(report.sourceTree,sha);
  assert.equal(report.sourceSha,expected.sourceSha);
  assert.equal(report.sourceTree,expected.sourceTree);
  assert.equal(report.githubRunId,expected.runId);
  assert.match(report.githubRunId,/^[1-9]\d*$/);
  const identity=report.sourceIdentity;
  assert.equal(identity.sourceSha,report.sourceSha);
  assert.equal(identity.sourceTree,report.sourceTree);
  assert.equal(identity.baselineSha,expected.baselineSha);
  assert.equal(identity.baselineTree,expected.baselineTree);
  assert.equal(identity.checkedBase,identity.baselineSha);
  assert.equal(identity.sourceRelation,"exact-product-test-only-delta");
  assert.equal(identity.productEquivalent,true);
  assert.equal(identity.releaseVerified,false);
  assert.deepEqual(identity.nonTestChanges,[]);
  assert.deepEqual(report.checks.map(c=>[c.id,c.name]),CANDIDATE_MARKERS);
  assert.ok(report.checks.every(c=>c.result==="passed"));
  for(const c of report.checks.slice(4)) {
    const d=c.details;
    assert.equal(d.entry,"direct-native-ipc-and-shipped-hook-process");
    assert.equal(d.syntheticProvider,true);
    assert.equal(d.noUserFiles,true);
    assert.equal(d.notUiOrRealProvider,true);
  }
  const first=report.networkIsolation;
  assert.equal(first.result,"running");
  assert.equal(first.sourceSha,expected.sourceSha);
  assert.equal(first.githubRunId,expected.runId);
  assert.equal(first.scenario,scenario);
  assert.match(first.fixtureRoot,/^\/home\/runner\/work\/_temp\/ge-native-e2e\.[A-Za-z0-9]+$/);
  assert.equal(first.sysfsRemountedPrivate,true);
  checkIsolationEvidence(first,{root:first.fixtureRoot,uid:first.uid,namespace:first.privateNetns,mountNamespace:first.privateMountns,interfaces:["lo"]});
  assert.equal(first.gid>0,true);
  assert.deepEqual(first.networkBefore.sysfsInterfaces,["lo"]);
  assert.deepEqual([...first.networkBefore.loopbackAddresses].sort(),["127.0.0.1","::1"].sort());
  assert.equal(new Set(first.networkBefore.allRoutes).size,first.networkBefore.allRoutes.length);
  assert.ok(first.networkBefore.allRoutes.every(route=>["127.0.0.0/8","127.0.0.1/32","127.255.255.255/32","::1/128"].includes(route)));
  assert.ok(first.networkBefore.allRoutes.includes("127.0.0.1/32")&&first.networkBefore.allRoutes.includes("::1/128"));
  assert.equal(net.result,"passed");
  assert.equal(net.childExitCode,0);
  const {result,childExitCode,networkAfter,...persisted}=net;
  const {result:startup,...initial}=first;
  assert.deepEqual(persisted,initial);
  assert.deepEqual(networkAfter,first.networkBefore);
  assert.equal(obs.schemaVersion,1);
  assert.equal(obs.scope,"native-hook-candidate-only-not-admission");
  assert.equal(obs.fixtureRoot,first.fixtureRoot);
  const home=path.join(obs.fixtureRoot,"home");
  assert.equal(obs.repo,path.join(obs.fixtureRoot,"agent-bridge","repo"));
  assert.equal(obs.worktree,path.join(obs.fixtureRoot,"agent-bridge","worktree"));
  assert.equal(obs.outside,path.join(home,"FixtureCheckout"));
  assert.notEqual(obs.repo,obs.worktree);
  assert.equal(obs.restoredCheckout,true);
  assert.deepEqual(obs.gitChanges,{linked:"?? fixture-codex.txt",main:"?? fixture-claude.txt"});
  assert.deepEqual(obs.outsideRead,{scopeEnabled:false,events:[]});
  assert.deepEqual(obs.disabledRead,{scopeEnabled:false,events:[]});
  assert.deepEqual(obs.activeAfter,[]);
  assert.deepEqual(obs.disabledActive,[]);
  assert.deepEqual(obs.disabledRecent,[]);
  assert.deepEqual(obs.providers.map(p=>p.provider),["codex","claude"]);
  for(const p of obs.providers) {
    const file=path.join(home,p.provider==="codex"?".codex/hooks.json":".claude/settings.json");
    for(const info of [p.preview,p.installed,p.reinstall,p.removed.response]){
      assert.equal(info.configPath,file);
      assert.equal(info.provider,p.provider);
      assert.equal(info.supported,true);
    }
    assert.equal(p.preview.installed,false);
    assert.equal(p.installed.installed,true);
    assert.equal(p.reinstall.installed,true);
    assert.equal(p.removed.response.installed,false);
    assert.equal(p.installed.lastEventAt,null);
    assert.deepEqual(p.remainingUserHook,[{hooks:[{type:"command",command:"fixture-user-hook-never-run"}]}]);
    assert.deepEqual(p.removed.preserved,{fixtureSetting:"preserve me",hooks:{Stop:p.remainingUserHook}});
  }
  for(const [events,status] of [[obs.activeBefore,"pending"],[obs.terminal,"reported"]]) {
    assert.equal(events.length,2);
    assertExactHookMetadata(events.find(e=>e.provider==="codex"),"codex",obs.worktree,"fixture-codex",["fixture-codex.txt"],status);
    assertExactHookMetadata(events.find(e=>e.provider==="claude"),"claude",obs.repo,"fixture-claude",["fixture-claude.txt"],status);
  }
  assert.deepEqual(obs.recentBefore.map(x=>[x.repoPath,x.editing]),[[obs.repo,true]]);
  assert.deepEqual(obs.recentAfter.map(x=>[x.repoPath,x.editing]),[[obs.repo,false]]);
  assert.deepEqual(obs.rawInboxBefore,obs.rawInboxAfter);
  assert.equal(obs.rawInboxBefore.length,2);
  assert.equal(new Set(obs.rawInboxBefore.map(x=>x.filename)).size,2);
  for(const raw of obs.rawInboxBefore) {
    assert.match(raw.filename,/^[a-f0-9]{40}\.json$/);
    assert.match(raw.sha256,digest);
    assert.equal(raw.mode&0o077,0);
    assert.deepEqual(raw.event,obs.terminal.find(x=>x.provider===raw.event.provider));
  }
  assert.equal(obs.wrongCheckout.repoPath,obs.repo);
  assert.equal(obs.wrongCheckout.sessionId,obs.terminal.find(e=>e.provider==="codex").sessionId);
  assert.match(obs.wrongCheckout.error,/not recorded for the selected worktree/i);
  assert.equal(obs.invalidSession.repoPath,obs.worktree);
  assert.equal(obs.invalidSession.sessionId,"invalid?prompt=fixture");
  assert.match(obs.invalidSession.error,/Invalid Codex session ID/i);
  const receipts=obs.hookReceipts;
  const calls=[
    ["claude",obs.outside,"PreToolUse","fixture-outside"],
    ["codex",obs.worktree,"PreToolUse","fixture-codex"],
    ["claude",obs.repo,"PreToolUse","fixture-claude"],
    ...["codex","claude"].flatMap(provider=>["PostToolUse","PostToolUse","PreToolUse"].map(event=>[provider,provider==="codex"?obs.worktree:obs.repo,event,"fixture-"+provider])),
    ["claude",obs.repo,"PreToolUse","fixture-after-disable"],
  ];
  assert.deepEqual(receipts.map(x=>[x.provider,x.cwd,x.event,x.call]),calls);
  for(const x of receipts) assert.deepEqual([x.exitCode,x.stdoutBytes,x.stderrBytes],[0,0,0]);
  assert.ok(!JSON.stringify(obs).includes("synthetic-hook-payload-must-not-persist"));
  return {result:"candidate-subchecks-passed",scope:"native-hook-candidate-only-not-admission",candidateMarkers:5,nativeCellAdmitted:false,sourceSha:report.sourceSha,sourceTree:report.sourceTree,githubRunId:report.githubRunId};
}
export function expectedHookEvidencePath(runnerTemp,ref,event){
  const frozen=ref==="refs/heads/test/e2e-native-functional-frozen"&&event==="workflow_dispatch";
  const legacy=(ref==="refs/heads/test/e2e-parallel-full-product-coverage"&&event==="workflow_dispatch")||(ref==="refs/pull/351/merge"&&event==="pull_request");
  assert.ok(frozen||legacy,"unexpected native Hook candidate workflow identity");
  return path.join(realpathSync(runnerTemp),frozen?"ge-native-frozen-agent-hook-candidate-evidence":"ge-native-agent-hook-candidate-evidence");
}
function main(){
  assert.equal(process.env.GITHUB_ACTIONS,"true");
  assert.equal(process.env.RUNNER_OS,"Linux");
  assert.equal(process.env.GE_NATIVE_SCENARIO,scenario);
  assert.equal(process.env.GITHUB_REPOSITORY,"flowforever/GitEverything");
  const out=process.env.GE_E2E_OUTPUT_DIR;
  assert.equal(out,expectedHookEvidencePath(process.env.RUNNER_TEMP,process.env.GITHUB_REF,process.env.GITHUB_EVENT_NAME));
  assert.equal(realpathSync(out),out);
  const inputs=["native-case-evidence.json","network-isolation.json","native-agent-hook-observations.json"];
  const raw=inputs.map(name=>{
    const p=path.join(out,name);const stat=lstatSync(p);
    assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size>0&&stat.size<1024*1024);
    assert.equal(realpathSync(p),p);
    return readFileSync(p);
  });
  const identity=sourceIdentity();
  assert.equal(identity.sourceSha,process.env.GITHUB_SHA);
  const summary=verifyCandidate(...raw.map(x=>JSON.parse(x)),{...identity,runId:process.env.GITHUB_RUN_ID});
  summary.rawSha256=Object.fromEntries(inputs.map((name,i)=>[name,createHash("sha256").update(raw[i]).digest("hex")]));
  writeFileSync(path.join(out,"agent-hook-candidate-summary.json"),JSON.stringify(summary,null,2)+"\n",{flag:"wx",mode:0o600});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)main();
