// Exact reviewed host-owned status and standalone Component engine tests.
// Historical grouped/Pi/Worktree proofs stay historical; no production launch.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
export const PARENT="2aff244f2209ab3bb981729aaf3a4829f73b788d";
export const PARENT_TREE="7830a83edb5535d6adb61cc355ad492efe6cbde8";
export const MODE="status-worker-budget";
export const PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob 258fb6a0ca58c97037573af5d436e059f60fe4d0\t.github/workflows/e2e-regression.yml",
  "plugin-host/src/runtime.rs": "100644 blob 40976b2f95db832436aa8a51bde23981827a1a12\tplugin-host/src/runtime.rs",
  "src/features/sessions/status.tsx": "100644 blob 63e68f2bf97c6f3ad0a9d5c3148c82e6dbcee333\tsrc/features/sessions/status.tsx",
  "src/lib/extensions/agent-session-metadata.md": "100644 blob cdd509db3265a2b3630e97e7cf714e0656e99b3b\tsrc/lib/extensions/agent-session-metadata.md",
  "src/lib/extensions/agent-session-metadata.ts": "100644 blob de5062a2c75bcc9b7b9fba5fe18950b76855a8b3\tsrc/lib/extensions/agent-session-metadata.ts",
  "src/test/agent-session-metadata.test.tsx": "100644 blob 70d69ce3f1616f8b0a8948575a56e8a7b6ca684b\tsrc/test/agent-session-metadata.test.tsx"
});
export const UNCHANGED=Object.freeze({
  "src-tauri": "1f8ccb4b2cb546f22a9c469ee933dbf47ba4642e",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "packages/plugin-api": "f0d26e050339f34ea342911cd4dbb61c1023fc49",
  "packages/plugin-cli": "97ea1e57612370e2530984ad8fea95306f6f719c",
  "packages/plugin-sdk": "fb7845d6c8084e3d068c82ddfa410856696fd72d",
  "plugin-host/Cargo.toml": "40b304a341b04d072d570c121a92542a8be79415",
  "plugin-host/Cargo.lock": "788e04341693eb7a0866280982882b38169ad361",
  "plugin-host/src/lib.rs": "2c55cd0bb3e62d4d94d68e374e3111bff0686bf8",
  "plugin-host/src/main.rs": "b7c8358ba67988aaf5a84d649c70b720a7f2b4bd",
  "plugin-host/src/protocol.rs": "9058c39661aed981af246dd4210a617f089199fe",
  "plugin-host/src/supervisor.rs": "cdca8935e24ecedb5abe08ce67f450fbcb782021",
  "plugin-host/tests": "05366031f807a3dd0bad414debc1d91c8e85ce0e",
  "plugin-host/ci": "4861026f29c60622a328352177f9a6057a5b3c2b",
  "plugin-host/examples": "08fb460d5697b5cfd69ac5bd180a8c170d1cad30",
  "plugin-host/wit": "19faf91540e4b3b7696a7f74e0da5de209077e5a",
  "scripts/plugin-pidfd-ledger-scope.mjs": "779cf2a27ba017d18f130afdd04dad4b743172f6"
});
export const NATIVE_NAMES=Object.freeze([
  "runtime::tests::actual_core_start_loop_is_bounded_before_any_export_runs",
  "runtime::tests::actual_canonical_realloc_loop_is_bounded_during_input_lowering",
  "runtime::tests::actual_forbidden_import_precedes_unbounded_core_start",
  "runtime::tests::actual_canonical_result_pointer_outside_linear_memory_never_publishes_bytes"
]);
export const COMPONENT_ROSTER=Object.freeze({
  "agent-provider-adapter.test.tsx": [
    "fixed host agent provider contribution shares the exact existing CLI identities, display labels and Core provider mapping",
    "fixed host agent provider contribution does not admit installed-manifest or arbitrary external adapter choices",
    "fixed host agent provider contribution retains default priority and only selected per-provider run defaults",
    "fixed host agent provider contribution uses the actual shared picker without probing agents or inventing plugin choices"
  ],
  "agent-session-metadata.test.tsx": [
    "host-owned neutral agent session display metadata keeps the actual Core display vocabulary and precedence for codex",
    "host-owned neutral agent session display metadata keeps the actual Core display vocabulary and precedence for opencode",
    "host-owned neutral agent session display metadata keeps the actual Core display vocabulary and precedence for claude",
    "host-owned neutral agent session display metadata keeps the actual Core display vocabulary and precedence for copilot",
    "host-owned neutral agent session display metadata runs the actual production indicator for Codex and OpenCode with no raw transcript exposure or invocation",
    "host-owned neutral agent session display metadata projects only fixed metadata and denies plugin context, native activity, attachment and execution"
  ]
});
const GUARDS=["scripts/plugin-status-worker-budget-scope.mjs","scripts/plugin-status-worker-budget-scope.test.mjs"];
const paths=Object.keys(PINS).concat(GUARDS).sort();
const need=(x,label)=>{if(!x)throw Error("status-worker-budget-scope:"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sorted=a=>[...a].sort();
const sha=v=>createHash("sha256").update(v).digest("hex");
const digest=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
export function nativeRoster(platform){eq(platform,"linux","Linux only");eq(NATIVE_NAMES.length,4,"native count");eq(new Set(NATIVE_NAMES).size,4,"native uniqueness");return [...NATIVE_NAMES];}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  need(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),"sha");
  eq(o.head,e.GITHUB_SHA,"head");eq(o.parent,PARENT,"direct parent");eq(o.parentTree,PARENT_TREE,"parent tree");eq(o.dirty,"","tracked clean");eq(sorted(o.paths),paths,"exact paths");
  for(const [p,pin] of Object.entries(PINS))eq(o.entries[p],pin,p);
  for(const [p,pin] of Object.entries(UNCHANGED))eq(o.unchanged[p],pin,p);
  for(const p of GUARDS)need(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,"guard mode");
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,parentSha:PARENT,parentTree:PARENT_TREE,expectedFrontendTests:10,expectedStandaloneComponentTests:4,standaloneWorkerLibtestBuilds:1,appNativeBuilds:0,expectedAppPackageBuilds:0,priorGroupedHistorical:{run:52311100232},productionAuthority:false,workerLaunch:false,installedSandboxVerified:false,externalInference:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();g("diff","--check",PARENT,"HEAD");
  const diff=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths:diff,entries:Object.fromEntries(paths.map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateNative(platform,raw){
  const names=nativeRoster(platform),rows=raw.replaceAll("\r","").split("\n");
  eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"native exact roster");
  eq(rows.filter(l=>/^running \d+ tests?$/.test(l)),["running 4 tests"],"one native libtest");
  const end=rows.filter(l=>l.startsWith("test result: "));need(end.length===1&&/^test result: ok\. 4 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in [0-9.]+s$/.test(end[0]),"native exact summary");
  return {platform,passed:4,names,standaloneComponentEngineTests:4,syntheticWATOnly:true,workerLaunch:false,productionAuthority:false,installedSandboxVerified:false,packageBuild:false};
}


export function validateFrontend(report,app,test){
  for(const [k,v] of Object.entries({success:true,numTotalTests:10,numPassedTests:10,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(report[k],v,k);
  eq(report.testResults.length,2,"suite count");const seen=[];
  for(const f of report.testResults){const n=f.name.replaceAll("\\","/").split("/").pop();seen.push(n);need(Object.hasOwn(COMPONENT_ROSTER,n),"foreign suite");eq(f.status,"passed","suite state");need(f.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),"tests actual passed");eq(sorted(f.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[n]),"exact frontend titles");}
  eq(sorted(seen),sorted(Object.keys(COMPONENT_ROSTER)),"frontend suite roster");
  eq(app.trim(),"Application TypeScript: PASS","app strict TSC");eq(test.trim(),"Test TypeScript: PASS","test strict TSC");
  return {frontendTests:10,frontendSuites:2,hostPresentationOnly:true,pluginContextAuthorized:false,nativeActivityVerified:false,sessionAttachAuthorized:false,executionAuthorized:false,installedWorkerExecution:false,providerExecution:false,appPackageBuild:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==="frontend"){need(process.argv.length===6,"frontend args");const [report,app,test]=process.argv.slice(3).map(p=>readFileSync(p,"utf8"));console.log(JSON.stringify(validateFrontend(JSON.parse(report),app,test),null,2));}
 else{need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
}
