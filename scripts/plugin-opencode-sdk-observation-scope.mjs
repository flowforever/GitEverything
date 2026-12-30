// Exact isolated SDK distribution and metadata-only OpenCode regression.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { nativeRoster as previousNative, COMPONENT_ROSTER as previousFrontend } from "./plugin-signed-enrollment-pi-observation-scope.mjs";
export const BASE="91a91212eda85298bbeefa65e2b8047c587264b1";
export const TREE="a75d74bd3d71157ea4ce982f3e12ddc671759b51";
export const MODE="opencode-sdk-observation";
export const GUARD="scripts/plugin-opencode-sdk-observation-scope.mjs";
export const TEST_GUARD="scripts/plugin-opencode-sdk-observation-scope.test.mjs";
export const NATIVE_ADDITIONS=Object.freeze([
 "extensions::broker::harness_selection::pi_observation::tests::opencode_observation_provider_slots_never_alias",
 "extensions::broker::harness_selection::host_context::pi_selection::tests::opencode_observation_is_separate_from_pi_and_denies_cross_provider_receipts",
 "extensions::broker::harness_selection::host_context::pi_selection::tests::opencode_observation_file_substitution_expiry_and_old_window_are_closed"
]);
export const FRONTEND=Object.freeze({...previousFrontend,"pi-observation-panel.test.tsx":{passed:[...previousFrontend["pi-observation-panel.test.tsx"].passed,"Native OpenCode executable observation keeps separate closed Preview controls and Core OpenCode settings unchanged"],skipped:[]}});
// Exact pinned source bytes, including dedicated workflow and tests. No other paths.
export const PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob 78a9b623d5e67e964849e856c6b73ade2be198e8\t.github/workflows/e2e-regression.yml",
  "examples/plugins/README.md": "100644 blob d00b31d911e55b3337ef48cffc472adb6413ee2c\texamples/plugins/README.md",
  "packages/plugin-sdk/README.md": "100644 blob b7540de8f5a91409e6ecd5e37de5b7f6259d34d2\tpackages/plugin-sdk/README.md",
  "packages/plugin-sdk/distribution.mjs": "100644 blob 9cf3f5a3f40a46ff337f05e01fd57b35525aa9cc\tpackages/plugin-sdk/distribution.mjs",
  "packages/plugin-sdk/distribution.test.mjs": "100644 blob 4c06be2a4f84c604035a63498a5380fd55772ae2\tpackages/plugin-sdk/distribution.test.mjs",
  "scripts/plugin-opencode-sdk-observation-scope.test.mjs": "100644 blob 774cb09988369ff2d1871761fadc8d876686ac45\tscripts/plugin-opencode-sdk-observation-scope.test.mjs",
  "src-tauri/src/diagnostics.rs": "100644 blob 962bcb91baf12f6c3fd7576beaf4528e54472133\tsrc-tauri/src/diagnostics.rs",
  "src-tauri/src/extensions/broker/harness_selection/host_context.rs": "100644 blob 3b827dfa7cbe2030433c8e773784e3f75b20481f\tsrc-tauri/src/extensions/broker/harness_selection/host_context.rs",
  "src-tauri/src/extensions/broker/harness_selection/host_context/live_target.rs": "100644 blob 45868a7f88d0373e31bfeca42acecc6770af65a5\tsrc-tauri/src/extensions/broker/harness_selection/host_context/live_target.rs",
  "src-tauri/src/extensions/broker/harness_selection/host_context/pi_selection.rs": "100644 blob fe02057ab869c62d8f9fd0a543e642412fb233c9\tsrc-tauri/src/extensions/broker/harness_selection/host_context/pi_selection.rs",
  "src-tauri/src/extensions/broker/harness_selection/pi_observation.rs": "100644 blob edcf4070b11387f62627533e81135b1320c97ae3\tsrc-tauri/src/extensions/broker/harness_selection/pi_observation.rs",
  "src-tauri/src/lib.rs": "100644 blob 45fbf145b84e70395a61b0eca1f157353a549463\tsrc-tauri/src/lib.rs",
  "src/features/extensions/CuratedHarnessPanel.tsx": "100644 blob 85c9487310f5f6f11ea908e572330a6c2f2c421b\tsrc/features/extensions/CuratedHarnessPanel.tsx",
  "src/features/extensions/PiObservationPanel.tsx": "100644 blob 0d6e0085dba78d5fa3e79aade7dedd4fa3bd8e73\tsrc/features/extensions/PiObservationPanel.tsx",
  "src/features/extensions/curated-harness.md": "100644 blob c36258d7c393ce129435c39328a46b34276b8e8e\tsrc/features/extensions/curated-harness.md",
  "src/features/help/content.ts": "100644 blob eccc91fc3d7941dca9593004bfb8075960e6d643\tsrc/features/help/content.ts",
  "src/lib/i18n/zh-CN.ts": "100644 blob f27c5059012443ce6fbdef63ac482d366aeef4a1\tsrc/lib/i18n/zh-CN.ts",
  "src/test/pi-observation-panel.test.tsx": "100644 blob 15b0ef0932623d8e6d5c5eb611d8f3f3dee54e5d\tsrc/test/pi-observation-panel.test.tsx",
  "user-manual/en/settings.md": "100644 blob df082885c88a3d87ac56cff9297fbebcd267b7eb\tuser-manual/en/settings.md",
  "user-manual/zh-CN/settings.md": "100644 blob 0453c82c07ebca46163c9cc94d23a8a8fb1c1e8d\tuser-manual/zh-CN/settings.md"
});
export const SDK_TITLES=Object.freeze([
  "private distributables are byte reproducible, exact allowlist, no arbitrary paths",
  "exact structured-dashboard local, synthetic GitHub and npm sources converge on bytes",
  "exact harness-descriptor local, synthetic GitHub and npm sources converge on bytes",
  "actual offline local npm install imports every existing SDK export; no scripts or credentials",
  "fresh private proof only: external or ordinary host-launched session/queue denied",
  "one affine logical writer and one outstanding exact serialized command",
  "actual Pi queue update before ack mints only after both exact facts",
  "ack before queue update remains uncommitted until matching full roster",
  "separate Pi steering/follow-up order; stable minted identities across category insertion",
  "unknown approval, changed exact text, wrong request or capability never gets command packet",
  "duplicate text/digest across distinct queue IDs is ambiguous and denied",
  "wrong, missing, duplicate, reordered, altered or autonomous roster denied",
  "wrong correlated response, handled/failed/duplicate or foreign record deny",
  "exact child/transport/session/run/generation scope on every observation",
  "neutral snapshot read is explicit, immutable and not fresh provider read/continuing grant",
  "Pi clear/cancel fail closed even after verified owned snapshot; no command output",
  "expiry/regression/revocation prevent writer and late acknowledgment",
  "immutable proof/grant, bounded input and data properties only; no raw leakage",
  "exact switch retires old generation, never grants successor",
  "explicit same-session resume requires fresh transport and generation",
  "cancelled switch keeps exact old binding and consumes one-shot approval",
  "unsolicited, mismatched target, malformed cancellation, wrong history deny",
  "host-bound queue read and clear preserve exact owned draft IDs and digest, no replay",
  "queue receipt cannot assert unowned, reordered, duplicate or changed draft bytes",
  "clear requires exact previous read, revision and removal receipt",
  "cancel must follow verified empty queue; receipt distinct from actual terminal",
  "actual Pi order: settlement before abort ack, then independently confirmed idle",
  "early/foreign/late cancellation or idle evidence never manufactures terminal",
  "expiry, clock regression, revocation and request replay deny exact outstanding work",
  "no capability expansion, unknown grant, generation, transport, session, or scope rejected",
  "mutable originals cannot retarget a grant or pending DTO; getters/extra keys invalid",
  "strict limits on request count, drafts, counters and identity",
  "actual fixed generic reference process preserves exact protocol vector and distinct cancellation terminal",
  "fixed reference verifier rejects foreign stale malformed duplicate truncated extra and oversized bytes",
  "complete capability roster, closed unsupported declarations and no implicit capabilities",
  "exact identity and handshake, each foreign session field, run and transport denied",
  "event output copies and exact payloads; malformed, oversized, stale or unsupported events consume no sequence",
  "request/draft identity, cancellation acknowledgment remains working until exact terminal event",
  "all terminal outcomes distinct, revocation is disconnected not completed/cancelled",
  "immutable offline exact comparison, no review capability, no mutable branch or extra context",
  "existing Core tool lifecycle permits only exact scoped ID/category, no payload or replay authority",
  "actual local reference artifact bytes, real subprocess transcript and three external signatures through CLI prepare/verify across providers",
  "CLI fails closed on extra files, malformed config, capability escalation, changed byte artifacts and signature mismatch",
  "single-link regular inputs only, no symlink/hardlink path substitution",
  "currently expired correctly signed dual metadata cannot prepare a release request",
  "actual fixed generic reference process emits and verifies exact negotiated trace, all unsupported operations remain unavailable",
  "both supported descriptor provider names preserve exact version but never imply actual provider support",
  "real Ed25519 third role signed dossier binds dual artifact, exact executable/source/recipe and synthetic proof across provider families",
  "mismatched artifact/source/recipe/dual profile or forged expanded claims never retain signature consistency",
  "builder role cannot reuse provider or publisher identity/key, detached provenance never grants authority",
  "independent 12 signed provider/package pairs bind exact inert package and remain authority-free",
  "all 60 independently valid Ed25519 signatures over forbidden body policy deny",
  "separate signer roles, byte pins, signatures and epochs are not interchangeable",
  "descriptor byte or docs changes and foreign provider/context cannot retain binding",
  "detached artifacts never enter a package whose digest is being signed",
  "provider profile can prepare a narrower descriptor without authorizing the old package binding",
  "actual loopback HTTP+SSE completes exact fresh OpenCode synthetic session, streams and tools",
  "actual interrupt HTTP acknowledgement is nonterminal before distinct interrupted event and readback",
  "actual execution failure is distinct, sanitized and verified inactive with no provider error leakage",
  "actual HTTP/SSE rejects foreign location, replay, unreconciled text and false terminal readback",
  "strict context/version/capability/foreign admission and stale event refusal",
  "SSE byte fragments, invalid UTF8, duplicated JSON fields, truncation and unknown field are closed",
  "actual fixed subprocess negotiates exact synthetic session, stream, queue-clear, abort, recheck and terminal",
  "actual fixed subprocess reports completed versus provider-shaped failed without cancellation or fake usage",
  "actual fixed subprocess denies foreign session, queued prompt, retry, late events, wrong abort and foreign queued work",
  "version and source pinned exactly; synthetic capability subset copied; all other contexts denied",
  "prompt response and low-level agent_end are nonterminal; abort acknowledgment plus settled still require same idle session",
  "foreign/stale response, busy or queued session, duplicate start and unverified events permanently disconnect",
  "LF decoder handles byte fragments, CRLF and Unicode separators; duplicate/oversize/truncation/invalid UTF8 denied",
  "actual Pi-shaped child multi-turn tool lifecycle maps only scoped Core status, with no argument/result leakage",
  "actual Pi-shaped child denies foreign/misordered tool, mismatched arguments/result, late tool and dirty fresh session",
  "actual fixed child quarantines returned unsent text once, never aborts or replays an unapproved queue",
  "unsupported switch responses, including successful cancelled switch, never change a binding or admit a new run",
  "malformed and stale clear_queue replies never enable abort or expose a purported draft",
  "actual Pi idle empty queue_update shape is benign but does not grant, start or settle a run",
  "pinned real Pi system prelude and array text reconcile privately, reject foreign user or changed prelude",
  "source grammar rejects host, userinfo, traversal, range/slash ambiguity, arbitrary URLs",
  "GitHub default branch and pinned directory yield identical exact SHA256 package lock",
  "GitHub exact tree modes, path and blobs, no metadata-supplied URI followed",
  "npm exact dist-tag pin, SHA512, same Core-compatible digest; scripts remain inert",
  "npm integrity mismatch, registry host confusion and manifest mismatch fail closed",
  "tar rejects links, traversal, duplicate case-folded, exec, invalid checksum and excess data",
  "strict ZIP validates stored and deflate, rejects links, scripts, traversal, duplicate paths and byte tampering",
  "GitHub release immutable asset ID plus SHA256, not unverified tag or guessed signature",
  "credential-free bounded transport rejects redirects except exact allowlisted asset host",
  "duplicate metadata keys and arbitrary redirect allowlists fail closed",
  "real source resolver accepts exact inert v2 descriptor across GitHub/npm, never enables it"
]);
const need=(x,label)=>{if(!x)throw Error(MODE+":"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sorted=a=>[...a].sort();
export function nativeRoster(platform){const old=previousNative(platform);eq(old.length,25,"exact retained native roster");const all=[...old,...NATIVE_ADDITIONS];eq(all.length,28,"native total");eq(new Set(all).size,28,"native unique");return all;}
export function validateScope(o,e){
 for(const [k,v] of Object.entries({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
 need(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),"source shape");eq(o.head,e.GITHUB_SHA,"head");eq(o.head,e.GITHUB_WORKFLOW_SHA,"workflow head");eq(o.parent,BASE,"exact direct base");eq(o.parentTree,TREE,"base tree");eq(o.dirty,"","clean tracked source");
 eq(sorted(o.paths),sorted([...Object.keys(PINS),GUARD]),"exact changed paths");
 for(const [p,v] of Object.entries(PINS))eq(o.entries[p],v,"byte pin "+p);
 need(/^100644 blob [a-f0-9]{40}\t/.test(o.entries[GUARD]??"")&&o.entries[GUARD].split("\t")[1]===GUARD,"guard regular mode");
 return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,parentSha:BASE,parentTree:TREE,expectedNative:{linux:28,windows:28,macosIntel:28},frontendTests:19,frontendExplicitlyExcluded:26,sdkTests:87,appPackageBuilds:0,nativeLibraryBuilds:3,providerLaunch:false,installedWorkerLaunch:false,productionAuthority:false,formalE2EAdmission:false,published:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
 const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();g("diff","--check",BASE,"HEAD");const paths=g("diff","--no-renames","--name-only",BASE,"HEAD").split("\n").filter(Boolean);
 return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",BASE+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries(paths.map(p=>[p,g("ls-tree","HEAD","--",p)]))},e);
}
export function validateNative(platform,raw){
 const names=nativeRoster(platform),rows=raw.replaceAll("\r","").split("\n");eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"native exact roster");
 eq(rows.filter(l=>/^running \d+ tests?$/.test(l)),["running 28 tests"],"one libtest");const end=rows.filter(l=>l.startsWith("test result: "));need(end.length===1&&/^test result: ok\. 28 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in [0-9.]+s$/.test(end[0]),"native exact summary");
 return {platform,passed:28,names,priorRetained:25,openCodeObservationAdditions:3,providerLaunch:false,installedWorkerLaunch:false,productionAuthority:false,packageBuild:false};
}
export function validateFrontend(report,app,test){
 for(const [k,v] of Object.entries({success:true,numTotalTests:45,numPassedTests:19,numFailedTests:0,numPendingTests:26,numTodoTests:0}))eq(report[k],v,k);
 eq(report.testResults.length,2,"suite count");const seen=[];
 for(const f of report.testResults){const n=f.name.replaceAll("\\","/").split("/").pop();seen.push(n);need(Object.hasOwn(FRONTEND,n),"foreign suite");eq(f.status,"passed","suite state");const expect=FRONTEND[n];eq(f.assertionResults.length,expect.passed.length+expect.skipped.length,"suite total");need(f.assertionResults.every(t=>["passed","skipped"].includes(t.status)&&t.failureMessages.length===0),"test statuses");for(const status of ["passed","skipped"])eq(sorted(f.assertionResults.filter(t=>t.status===status).map(t=>t.fullName)),sorted(expect[status]),"exact titles "+status);}
 eq(sorted(seen),sorted(Object.keys(FRONTEND)),"suite roster");eq(app.trim(),"Application TypeScript: PASS","app strict TSC");eq(test.trim(),"Test TypeScript: PASS","test strict TSC");return {frontendTests:19,frontendExplicitlyExcluded:26,providerExecutionAuthorized:false,productionAuthority:false,appPackageBuild:false};
}
export function validateSdk(raw){const rows=raw.replaceAll("\r","").split("\n");const names=rows.flatMap(l=>{const m=l.match(/^ok \d+ - (.+)$/);return m?[m[1]]:[];});eq(sorted(names),sorted(SDK_TITLES),"exact SDK titles");eq(names.length,87,"SDK total");need(!rows.some(l=>/^not ok |^ok .* # (SKIP|TODO)/i.test(l)),"failed or skipped SDK");for(const [k,v] of Object.entries({tests:87,suites:0,pass:87,fail:0,cancelled:0,skipped:0,todo:0}))eq(rows.filter(l=>l.startsWith("# "+k+" ")),["# "+k+" "+v],"SDK summary "+k);eq(rows.filter(l=>/^1\.\.\d+$/.test(l)),["1..87"],"SDK single plan");return {sdkTests:87,privateDistribution:true,published:false,providerLaunch:false,productionAuthority:false};}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==="frontend"){need(process.argv.length===6,"frontend args");const [r,a,t]=process.argv.slice(3).map(p=>readFileSync(p,"utf8"));console.log(JSON.stringify(validateFrontend(JSON.parse(r),a,t),null,2));}
 else if(process.argv[2]==="sdk"){need(process.argv.length===4,"SDK args");console.log(JSON.stringify(validateSdk(readFileSync(process.argv[3],"utf8")),null,2));}
 else{need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
}
