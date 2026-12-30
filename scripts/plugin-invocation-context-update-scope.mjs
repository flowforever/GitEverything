// Exact reviewed grouped source, focused UI, and one native libtest per platform.
// Historical Pi and Worktree proofs are not counted as fresh in this scope.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
import {NATIVE_COMMON_ROSTER,NATIVE_UNIX_ROSTER} from "./plugin-dynamic-worktree-adapters-scope.mjs";
export const PARENT="8edbe8f89ea6f2886364783abd6a006695a574e6";
export const PARENT_TREE="0b329be3c3b05e8cbde5205748e63552cb5df5d1";
export const MODE="invocation-context-update";
export const PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob 6042a5d24c7fcf310dafa05aff11480e90d5334e\t.github/workflows/e2e-regression.yml",
  "design.md": "100644 blob bfc6d3d2631595601d8b21e5c4f9a760ee065044\tdesign.md",
  "src-tauri/src/extensions/acquisition/mod.rs": "100644 blob 53bf0aa5d9aa7ea5f4f3953355667aca370993be\tsrc-tauri/src/extensions/acquisition/mod.rs",
  "src-tauri/src/extensions/acquisition/tests.rs": "100644 blob 42edb98ba14eb3d0af436a82547b1f0b7eb70b16\tsrc-tauri/src/extensions/acquisition/tests.rs",
  "src-tauri/src/extensions/broker/worker_activation/executable.rs": "100644 blob 74b04ba59bae01a37a5623730f3a14dd110df434\tsrc-tauri/src/extensions/broker/worker_activation/executable.rs",
  "src-tauri/src/extensions/broker/worker_activation/executable/invocation.md": "100644 blob e274821b479fda21278a4dac55d9b3b7d58acf6b\tsrc-tauri/src/extensions/broker/worker_activation/executable/invocation.md",
  "src-tauri/src/extensions/broker/worker_activation/executable/invocation.rs": "100644 blob 43d6d9d549623e2122c4a3b604d37300b765f32a\tsrc-tauri/src/extensions/broker/worker_activation/executable/invocation.rs",
  "src-tauri/src/extensions/manifest.rs": "100644 blob 2d9ba2bda7e0e38937213f56ba2e44dbdf84459d\tsrc-tauri/src/extensions/manifest.rs",
  "src-tauri/src/extensions/mod.rs": "100644 blob 176475db04085520296e2cb5f733d57ad61c8028\tsrc-tauri/src/extensions/mod.rs",
  "src-tauri/src/extensions/registry.rs": "100644 blob 1ff910f452e0cd73ad714e80e119d3c0aa66c3a1\tsrc-tauri/src/extensions/registry.rs",
  "src-tauri/src/extensions/source_ipc.rs": "100644 blob 109f4d1882143fcea2a7c5d671ff31757b07cbaf\tsrc-tauri/src/extensions/source_ipc.rs",
  "src/features/extensions/ExtensionDashboardPanel.tsx": "100644 blob f49f2eb8f425669a85d6ceb2619841cd0e7c4408\tsrc/features/extensions/ExtensionDashboardPanel.tsx",
  "src/features/extensions/ExtensionsSection.tsx": "100644 blob d8c6a00c0f140193917881d87f6b2deef4a940c3\tsrc/features/extensions/ExtensionsSection.tsx",
  "src/features/extensions/HostContextProjection.tsx": "100644 blob 777ea39663361c44952df668899a69b9243998ee\tsrc/features/extensions/HostContextProjection.tsx",
  "src/features/extensions/api.ts": "100644 blob b001d776f69119db8baa0fddc02a528c2f44b843\tsrc/features/extensions/api.ts",
  "src/features/extensions/install-preview.ts": "100644 blob d2f5f827c825b396eb5fda7e213a987a01495217\tsrc/features/extensions/install-preview.ts",
  "src/features/mywork/MyWorkScreen.tsx": "100644 blob a5ab0ecf828c3777ec27d3d058264a8c65aacd8a\tsrc/features/mywork/MyWorkScreen.tsx",
  "src/features/pulls/ReviewQuickRun.tsx": "100644 blob 0def33e4d877307ec95fca471b7d040731f8d424\tsrc/features/pulls/ReviewQuickRun.tsx",
  "src/features/repository/RepositoryView.tsx": "100644 blob 9ded0d1d2ddef78f2923829d95c5cab439f9e907\tsrc/features/repository/RepositoryView.tsx",
  "src/lib/i18n/zh-CN.ts": "100644 blob 949224f68e9392b67fe6ec6400adc9155f9f633d\tsrc/lib/i18n/zh-CN.ts",
  "src/test/extension-contribution-host.test.tsx": "100644 blob 7029ecea12133f1a122fbd639602afcf02f078b8\tsrc/test/extension-contribution-host.test.tsx",
  "src/test/extensions-settings.test.tsx": "100644 blob fde81f093f31b5cf352a6aa223a42f9bb08efb1d\tsrc/test/extensions-settings.test.tsx",
  "src/test/host-context-projection.test.tsx": "100644 blob 1bba530a659d322a1c463a29cd321761eab05f67\tsrc/test/host-context-projection.test.tsx",
  "src/test/mywork-github-pagination.test.tsx": "100644 blob 92d07fedbc85e6c626821f07b25e3c6a01704b59\tsrc/test/mywork-github-pagination.test.tsx"
});
export const UNCHANGED=Object.freeze({
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/Cargo.toml": "7de104ddd7931bacb7498cfa389fe3c99333a016",
  "packages/plugin-sdk": "cdf4a65877fdd378c23ec4c8d4699ff01da1878a",
  "packages/plugin-api": "f0d26e050339f34ea342911cd4dbb61c1023fc49",
  "packages/plugin-cli": "97ea1e57612370e2530984ad8fea95306f6f719c",
  "plugin-host": "f1b69e83ed1da227c454949a9fc50719ce27d38e",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "scripts/plugin-pi-official-scope.mjs": "89d47fef024ec22954c971bdd5da8e576f679a72",
  "scripts/plugin-dynamic-worktree-adapters-scope.mjs": "97bf90111728fafe72164a3f4a5caa0cfaf9265d",
  "scripts/plugin-worktree-consumer-pins.json": "6c2728156cb0a44adcd94a65f06060d88d8a75b5",
  "scripts/plugin-worktree-reference-consumer.py": "4eb85bc5523b0c23fb50caa6a0d036405defc71a",
  "examples/plugins/rust-worktree-status-reference": "649666312349c111fefeff405ac578b4e5e2fb8c"
});
export const COMPONENT_ROSTER=Object.freeze({
  "extension-contribution-host.test.tsx": [
    "declarative extension host mounts only enabled valid declarative zero-permission contributions, keyed by immutable identity",
    "declarative extension host mounts an enabled remote contribution only with matching immutable source lock and no permissions",
    "declarative extension host distinguishes local and remote snapshots with identical package bytes by immutable source identity",
    "declarative extension host does not retain a selected repository dashboard across a same-package origin replacement",
    "declarative extension host rejects stale remote-to-different-remote review selection for identical package bytes, then permits explicit new selection",
    "declarative extension host rejects stale local-to-remote review selection for identical package bytes, then permits explicit new selection",
    "declarative extension host rejects stale remote-to-local review selection for identical package bytes, then permits explicit new selection",
    "declarative extension host partitions exact My Work and repository slots and never mounts the other slot even with mixed host input",
    "declarative extension host renders dashboard data as text only and removes revoked or verifying content",
    "declarative extension host loads an editable profile without running, then revalidates exact digest before an explicit user run",
    "declarative extension host invalidates the host registry on a Core change event and removes contributions",
    "declarative extension host refuses stale selected profiles when the fresh registry disables or replaces them",
    "host declarative review profile parity selected extension context retires on A to B to A comparison switch until explicit reselection",
    "host declarative review profile parity legacy built-in MR suggestion remains byte-identical and explicit even when extension loading fails",
    "host declarative review profile parity legacy saved profile requires explicit opt-in, preserves recency and feedback, and never runs when selected",
    "host declarative review profile parity refuses delayed external profile validation after exact comparison changes in a retained component",
    "host declarative review profile parity refuses delayed external profile validation after exact provider changes in a retained component"
  ],
  "extension-snapshot-lifecycle.test.tsx": [
    "enables and deactivates exact installed declarative contributions only from authoritative state and explicitly uninstalls with bound local identity",
    "rejects an old same-ID confirmation after another window refreshes a replacement snapshot and leaves its contribution active",
    "binds remote source lock in an explicit uninstall and never removes a same-package replacement racing the cached confirmation"
  ],
  "extensions-settings.test.tsx": [
    "Curated native Harness catalog in actual Extensions Settings presents the native closed status, explicitly navigates to legacy settings without execution",
    "Curated native Harness catalog in actual Extensions Settings refuses no host status without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses duplicate host without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses foreign identity without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses unknown runtime without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses fake grant without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses unexpected path without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses inexact provider without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings never turns Developer Mode or an enabled declarative extension into a grant",
    "Extensions Settings native transport contract is off by default, requires explicit folder selection and confirms digest-bound disabled install",
    "Extensions Settings native transport contract previews the exact My Work dashboard slot distinctly from the repository slot without installing or granting",
    "Extensions Settings native transport contract permission requests are visible and never enabled; cancel and failed previews do not install",
    "Extensions Settings native transport contract explicit enable, deactivate and confirmed uninstall consume authoritative returned state",
    "Extensions Settings native transport contract keeps the exact pending mutation identity and waits for authoritative error refresh before another write",
    "Remote extension source consent validates exact remote lock bindings and refuses invalid previews",
    "Remote extension source consent requires explicit network preview and exact second consent for https://github.com/fixture/review",
    "Remote extension source consent requires explicit network preview and exact second consent for npm:@fixture/review@1.0.0",
    "Remote extension source consent discards canceled late native receipt without installing or reopening",
    "Remote extension source consent requires a new explicit preview after a rejected installation",
    "Installed snapshot conflict preview keeps exact package and provenance identity separate from same-ID conflicts",
    "Installed snapshot conflict preview offers update only for strictly newer declarative snapshots within the same source family",
    "Installed snapshot conflict preview local update displays both exact snapshots and sends a single disabled replacement",
    "Installed snapshot conflict preview remote update consumes exact source token and old lock without repeat acquisition",
    "Installed snapshot conflict preview stale open update cannot retarget a replaced old snapshot or fall back to fresh install",
    "Installed snapshot conflict preview already-installed local snapshot has exact identity and View installed, never repeats install or modifies enable state",
    "Installed snapshot conflict preview remote same-ID conflict with different locked origin is displayed and canceled on View installed, not uninstalled or replaced",
    "Installed snapshot conflict preview blocks an open preview while registry revalidation is pending/failed and reclassifies a newly installed ID after retry",
    "Versioned separate Harness descriptors in actual Extensions Settings preserves a native-marked retired descriptor for exact removal only, without exposing capabilities or blocking other installs",
    "Versioned separate Harness descriptors in actual Extensions Settings refuses a retired descriptor masquerading as a directory preview",
    "Versioned separate Harness descriptors in actual Extensions Settings installs an exact local v2 descriptor, stays disabled across Developer Mode off, and uninstalls exact version/digest",
    "Versioned separate Harness descriptors in actual Extensions Settings installs https://github.com/fixture/review metadata only after the exact remote source lock consent",
    "Versioned separate Harness descriptors in actual Extensions Settings installs npm:@fixture/review@1.0.0 metadata only after the exact remote source lock consent",
    "Versioned separate Harness descriptors in actual Extensions Settings isolates downgrade collisions, corrupt descriptor status, and never mounts into legacy contributions",
    "Versioned separate Harness descriptors in actual Extensions Settings rejects spoofed descriptor grants, endpoints, versions, capability IDs and v1 mixing",
    "previews a structured view with native controls but all package navigation buttons disabled before installation"
  ],
  "host-context-projection.test.tsx": [
    "host-owned dynamic context projection Reduces real Core status to counts, without file names or overlapping total",
    "host-owned dynamic context projection renders only current Repo context beside the unchanged installed declarative view, updates and retires immediately",
    "host-owned dynamic context projection scopes My Work counts to current queue and never accepts Repo or foreign contribution identity"
  ],
  "mywork-github-pagination.test.tsx": [
    "My Works GitHub aggregation projects only current painted My Work count beside installed dashboard and follows real provider/filter transitions",
    "My Works GitHub aggregation separates identical repo paths and opt-out removes GitHub rows and prevents new GitHub requests",
    "My Works GitHub aggregation keeps the Mentioned Me MR table and pipeline columns when every repository is collapsed",
    "My Works GitHub aggregation uses independent cursors and appends 200 + 60 unique rows without consuming another repo",
    "My Works GitHub aggregation continues short native pages until one click appends 200 rows",
    "My Works GitHub aggregation does not restore a late page if the selection switches away and back"
  ],
  "repo-global-search.test.tsx": [
    "searches actual Repo Changes, preserving staged and unstaged sides and opening unchanged files only on opt-in",
    "opens an exact unchanged Markdown search result in Source despite Preview default",
    "lands an exact staged line in the actual worktree staging renderer",
    "does not navigate a stale mutable worktree match",
    "uses exact commit file reads and retires old search sessions when commit changes",
    "opens global keyword search from the actual RepositoryView header",
    "places the repository collapse control in the file toolbar in both file scopes, and restores focus on expansion",
    "keeps the actual repository file tree toolbar in a hover popover, with its retained commit form",
    "opens the exact enabled plugin dashboard from the real repository command palette, with duplicate titles scoped by plugin",
    "removes a revoked dashboard palette action while open and keeps the other plugin and Core actions",
    "denies deferred dashboard selection if repository identity changes as the palette closes",
    "denies deferred dashboard selection when the registry is invalidated before the dispatch",
    "does not register extension dashboard actions from a detached detail-only repository surface",
    "denies a deferred dashboard command after exact same package is replaced with a different source lock",
    "keeps dashboard selection scoped to a mounted checkout without reviving the previous repo selection",
    "opens the real structured Repo view, searches/sorts local cells and uses a fresh exact explicit host navigation",
    "rejects a structured action after native fresh same-package origin replacement or read failure without navigating",
    "denies an in-flight structured Repo route after actual checkout changes"
  ],
  "review-quick-run.test.tsx": [
    "review Quick Run runs only a deliberately selected discovered skill; suggestions are local/editable"
  ]
});
const GUARDS=["scripts/plugin-invocation-context-update-scope.mjs","scripts/plugin-invocation-context-update-scope.test.mjs"];
const paths=Object.keys(PINS).concat(GUARDS).sort();
const need=(x,label)=>{if(!x)throw Error("invocation-context-update-scope:"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sorted=a=>[...a].sort();
const PREFIXES=["extensions::acquisition::","extensions::broker::component_snapshot::","extensions::broker::worker_activation::","extensions::manifest::","extensions::registry::","extensions::package::"];
const NEW_NAMES=[
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_production_preflight_never_grants_installed_fixture",
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_requires_independent_consent_and_enforcement_no_dispatch",
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_grant_cannot_cross_session_input_context_or_registry",
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_identical_reinstall_and_expiry_retire_prepared_authority",
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_fixture_uses_existing_exact_frame_and_rejects_late_completion",
  "extensions::broker::worker_activation::executable::invocation::tests::invocation_fixture_exact_completion_isolated_from_other_run",
  "extensions::registry::tests::declarative_update_local_is_atomic_disabled_and_rejects_stale_preview",
  "extensions::registry::tests::declarative_update_denies_descriptor_and_new_permissions_never_enable",
  "extensions::registry::tests::declarative_update_persist_failure_preserves_old_snapshot_without_restoring_lease",
  "extensions::acquisition::tests::remote_declarative_atomic_update_requires_same_source_and_consumes_exact_target"
];
export function nativeRoster(platform){
  need(["linux","windows","macos-intel"].includes(platform),"native platform");
  const relevant=[...NATIVE_COMMON_ROSTER,...(platform==="windows"?[]:NATIVE_UNIX_ROSTER)].filter(n=>PREFIXES.some(p=>n.startsWith(p)));
  eq(relevant.length,platform==="windows"?65:70,"prior affected roster");
  const names=sorted([...relevant,...NEW_NAMES]);eq(new Set(names).size,names.length,"no duplicate native test");eq(names.length,platform==="windows"?75:80,"exact native count");return names;
}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  need(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),"sha");
  eq(o.head,e.GITHUB_SHA,"head");eq(o.parent,PARENT,"direct parent");eq(o.parentTree,PARENT_TREE,"parent tree");eq(o.dirty,"","tracked clean");eq(sorted(o.paths),paths,"exact scope paths");
  for(const [p,pin] of Object.entries(PINS))eq(o.entries[p],pin,p);
  for(const [p,pin] of Object.entries(UNCHANGED))eq(o.unchanged[p],pin,p);
  for(const p of GUARDS)need(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,"guard mode");
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,parentSha:PARENT,parentTree:PARENT_TREE,expectedFrontendTests:83,expectedFrontendSuites:7,expectedNativeTests:{linux:80,windows:75,"macos-intel":80},nativeLibtestBuildsPerPlatform:1,expectedAppPackageBuilds:0,priorPiEvidenceHistorical:{run:52289429462,artifact:18046283748,sha256:"6f24b40437f5cae9e8df31b5dca75cbb805e21ee9e76c93d35329db58f1e798e"},priorWorkerProducerConsumerHistorical:true,productionAuthority:false,installedSandboxVerified:false,providerExecution:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...a)=>execFileSync("git",a,{cwd,encoding:"utf8"}).trim();
  g("diff","--check",PARENT,"HEAD");
  const diff=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths:diff,entries:Object.fromEntries(paths.map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateFrontend(report){
  for(const [k,v] of Object.entries({success:true,numTotalTests:83,numPassedTests:83,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(report[k],v,k);
  eq(report.testResults.length,7,"suite count");const seen=[];
  for(const f of report.testResults){const n=f.name.replaceAll("\\","/").split("/").pop();seen.push(n);need(Object.hasOwn(COMPONENT_ROSTER,n),"foreign suite");eq(f.status,"passed","suite state");need(f.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),"tests actual passed");eq(sorted(f.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[n]),"exact frontend titles");}
  eq(sorted(seen),sorted(Object.keys(COMPONENT_ROSTER)),"frontend suite roster");
  return {frontendTests:83,frontendSuites:7,hostOwnedProjection:true,atomicDisabledUpdate:true,installedWorkerExecution:false,providerExecution:false,appPackageBuild:false};
}
export function validateNative(platform,raw){
  const names=nativeRoster(platform),count=names.length,rows=raw.replaceAll("\r","").split("\n");
  eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"native exact roster");
  eq(rows.filter(l=>/^running \d+ tests?$/.test(l)),["running "+count+" tests"],"one native libtest");
  const end=rows.filter(l=>l.startsWith("test result: "));
  need(end.length===1&&new RegExp("^test result: ok\\. "+count+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(end[0]),"native exact summary");
  return {platform,passed:count,names,closedInvocationAuthority:true,atomicDeclarativeUpdate:true,installedSandboxVerified:false,providerExecution:false,productionAuthority:false,packageBuild:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  if(process.argv[2]==="frontend"){need(process.argv.length===4,"frontend args");console.log(JSON.stringify(validateFrontend(JSON.parse(readFileSync(process.argv[3],"utf8"))),null,2));}
  else {need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
}
