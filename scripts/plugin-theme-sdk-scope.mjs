// Exact isolated inert external theme and private SDK regression. No runtime grant.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { SDK_TITLES as PREVIOUS_SDK } from "./plugin-opencode-sdk-observation-scope.mjs";
export const BASE="bb34adda4301039d42ea555cc0cdc77016af188b";
export const TREE="f791246eee1ab30dbcf0a9eb20501002e054d0ef";
export const MODE="theme-sdk-resources";
export const GUARD="scripts/plugin-theme-sdk-scope.mjs";
export const TEST_GUARD="scripts/plugin-theme-sdk-scope.test.mjs";
// Reviewed source-only bytes and exact CI plumbing; guard's own blob cannot be self-pinned.
export const PINS=Object.freeze({
  ".github/workflows/e2e-regression.yml": "100644 blob 1b27389b3dc2c0adcfe88f4cddb21179dda6b7ea\t.github/workflows/e2e-regression.yml",
  "examples/plugins/theme-resource/README.md": "100644 blob 00403102554c7e86c745457fe70862d195bffb37\texamples/plugins/theme-resource/README.md",
  "examples/plugins/theme-resource/manifest.json": "100644 blob aa117a170bb96a150949f746002cedbcf68dee68\texamples/plugins/theme-resource/manifest.json",
  "packages/plugin-api/README.md": "100644 blob d07b02eb4ab2f7c0e87cd0f579308de48c9b50fa\tpackages/plugin-api/README.md",
  "packages/plugin-api/index.d.mts": "100644 blob e310ecd8925b7b6ef0133da6cd01bd89de59fd2c\tpackages/plugin-api/index.d.mts",
  "packages/plugin-api/manifest.schema.json": "100644 blob 54ea124135ade928d19e12df9e05b4ed1778f9fe\tpackages/plugin-api/manifest.schema.json",
  "packages/plugin-api/package.json": "100644 blob 34b857dc5f6ed075675c59257c63624d04eed885\tpackages/plugin-api/package.json",
  "packages/plugin-api/theme-resource.d.mts": "100644 blob 2af92da8037754671e1edd351d166c9cbbfbab3c\tpackages/plugin-api/theme-resource.d.mts",
  "packages/plugin-api/theme-resource.mjs": "100644 blob bcae8879d40e6643a03db72d0b5646cbc8d648a5\tpackages/plugin-api/theme-resource.mjs",
  "packages/plugin-sdk/distribution.mjs": "100644 blob ff1815514bdb4697551e7695e77c7107c3557c75\tpackages/plugin-sdk/distribution.mjs",
  "packages/plugin-sdk/distribution.test.mjs": "100644 blob ff442519dfc2225b2837dc108a9a110f3959a2b6\tpackages/plugin-sdk/distribution.test.mjs",
  "packages/plugin-sdk/index.d.mts": "100644 blob d036b74ff0fd3dc77c371290ff154870de0fc19d\tpackages/plugin-sdk/index.d.mts",
  "packages/plugin-sdk/index.mjs": "100644 blob 03717d73ea1862bee428047407f106b1eab5657b\tpackages/plugin-sdk/index.mjs",
  "scripts/plugin-theme-resource.test.mjs": "100644 blob 580ebfaf4e8fdeaf5bddd657786c407b46dd00e3\tscripts/plugin-theme-resource.test.mjs",
  "scripts/plugin-theme-sdk-scope.test.mjs": "100644 blob 6da1575086c9804b89a1fbff6fc8a7004efc7423\tscripts/plugin-theme-sdk-scope.test.mjs",
  "src-tauri/src/extensions/manifest.rs": "100644 blob fb704728c31cc2098ad169e37d1f67aaafb11d72\tsrc-tauri/src/extensions/manifest.rs",
  "src-tauri/src/extensions/mod.rs": "100644 blob 7e94dde4ff00935bce17a245b65fb3821d653376\tsrc-tauri/src/extensions/mod.rs",
  "src-tauri/src/extensions/registry.rs": "100644 blob 5d8d910ba1074e9f8ce9015467edbcf2e5d79552\tsrc-tauri/src/extensions/registry.rs",
  "src-tauri/src/extensions/theme_tokens.rs": "100644 blob 00b3169e9659302473a6967a8798a92eef91d54f\tsrc-tauri/src/extensions/theme_tokens.rs",
  "src/features/extensions/ExtensionsSection.tsx": "100644 blob 03acea260a0ece6fb3ae48acd25b82f0ab0660f1\tsrc/features/extensions/ExtensionsSection.tsx",
  "src/features/extensions/api.ts": "100644 blob 1b03e82c2ca083fb1719d0c585b0f047a6953752\tsrc/features/extensions/api.ts",
  "src/features/settings/AppearanceSection.tsx": "100644 blob 67ebf0f551e90e8439d9be03adf925763143a146\tsrc/features/settings/AppearanceSection.tsx",
  "src/lib/extensions/appearance-resources.md": "100644 blob 7c6f05c63e2999b6f6dfd39e2c04073282c63bd4\tsrc/lib/extensions/appearance-resources.md",
  "src/lib/extensions/external-theme-host.ts": "100644 blob 599258cffc61f89c661a34d5595a772221ffd9de\tsrc/lib/extensions/external-theme-host.ts",
  "src/lib/i18n/zh-CN.ts": "100644 blob edf3cd114697196c08a21f80bcbc64e263c7c555\tsrc/lib/i18n/zh-CN.ts",
  "src/lib/settings/queries.ts": "100644 blob f3b9f5ebc80ca2b75e2771ea582d9a514d192e9b\tsrc/lib/settings/queries.ts",
  "src/lib/theme.ts": "100644 blob 6c3e896e9a0205ab30428d3acc43dc88421a88d0\tsrc/lib/theme.ts",
  "src/main.tsx": "100644 blob bfb5d149fdb9137b9eb20cc76b9044364145cb19\tsrc/main.tsx",
  "src/test/external-theme-host.test.tsx": "100644 blob c3710285ac3c29b78b8ad7af317b1e1c26060ec8\tsrc/test/external-theme-host.test.tsx",
  "src/test/external-theme-tray-bootstrap.test.tsx": "100644 blob 80d812b53466c1f21a4b0c620d12e63f5eb3afb6\tsrc/test/external-theme-tray-bootstrap.test.tsx",
  "src/tray-popover-entry.tsx": "100644 blob 7a4d32e1bb12cf9c7c64cda1901b22c763094379\tsrc/tray-popover-entry.tsx"
});
export const FRONTEND=Object.freeze({
  "appearance-resources.test.tsx": [
    "consumes the fixed catalog in real Appearance Settings and commits remembered light/dark/system themes without new store keys",
    "uses the real interface language chooser with unchanged UI preference and literal fallback",
    "keeps fallback themes safe and actual file icons bundled with neutral folder expansion in both schemes"
  ],
  "appearance-zoom.test.tsx": [
    "Settings → Appearance interface zoom names the stepper group by its label and reads the level politely",
    "Settings → Appearance interface zoom drives the controller with the settings source",
    "Settings → Appearance interface zoom blocks Reset at 100% and its click calls nothing",
    "Settings → Appearance interface zoom blocks zoom out at the minimum",
    "Settings → Appearance interface zoom blocks zoom in at the display's maximum with its own reason",
    "Settings → Appearance interface zoom blocks zoom in at the hard maximum",
    "Settings → Appearance interface zoom keeps Reset live for a clamped saved level, as Ctrl+0 does",
    "Settings → Appearance interface zoom blocks Reset on a display capped at 100% once both levels are there",
    "Settings → Appearance interface zoom tabs through theme, interface language and zoom controls at { level: 1.25, max: 2 }",
    "Settings → Appearance interface zoom tabs through theme, interface language and zoom controls at { level: 1, max: 1 }",
    "Settings → Appearance interface zoom tabs through theme, interface language and zoom controls at { level: 0.8, max: 2 }",
    "Settings → Appearance interface zoom hints the default chords, one Kbd per whole chord",
    "Settings → Appearance interface zoom follows a rebind",
    "Settings → Appearance interface zoom drops unbound chords: { 'app-zoom-out': null }",
    "Settings → Appearance interface zoom drops unbound chords: { 'app-zoom-in': null, …(1) }",
    "Settings → Appearance interface zoom drops unbound chords: { 'app-zoom-reset': null }",
    "Settings → Appearance interface zoom drops unbound chords: { 'app-zoom-in': null, …(2) }"
  ],
  "extensions-settings.test.tsx": [
    "Curated native Harness catalog in actual Extensions Settings presents the native closed status, explicitly navigates to legacy settings without execution",
    "Curated native Harness catalog in actual Extensions Settings shows the exact Pi host catalog row without an execution or saved-default action",
    "Curated native Harness catalog in actual Extensions Settings refuses no host status without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses duplicate Pi without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses foreign Pi provider without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses legacy route claim for Pi without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses fake Pi execution grant without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses reversed catalog without consulting installed declarative metadata",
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
  "external-theme-host.test.tsx": [
    "zero-authority extension appearance resources accepts enabled exact v1 snapshots alone and fails closed for duplicates and tampering",
    "zero-authority extension appearance resources persists only exact resource identity, clears on revoke/removal/replacement, never auto-selects update",
    "zero-authority extension appearance resources rejects untrusted stored bytes and discards late registry results after clear",
    "zero-authority extension appearance resources applies only fixed colors on neutral host bases, keeps 31 built-ins and removes tokens on fallback",
    "zero-authority extension appearance resources actual Appearance presents exact enabled choices and a built-in fallback control"
  ],
  "external-theme-tray-bootstrap.test.tsx": [
    "boots the independent Tray transport and authenticates its persisted external theme against native IPC and revocation events"
  ],
  "theme-preferences.test.ts": [
    "GitEverything themes lists ten light, ten independent white workspace and ten dark presets",
    "GitEverything themes does not propagate a tinted theme into repository rails or toolbars",
    "GitEverything themes changes only the chosen family and does not overwrite either on Follow system",
    "GitEverything themes follows the OS using each remembered palette on startup and on changes",
    "GitEverything themes preserves legacy Slate and removes custom tokens when returning to a built-in",
    "GitEverything themes shares Classic White surfaces and changes only first-group accent tokens",
    "GitEverything themes keeps every white-workspace surface neutral except the navigation tint",
    "GitEverything themes shares neutral dark workspace surfaces and retains every accent identity",
    "GitEverything themes restores a new white workspace and dark pair after restarting",
    "GitEverything themes keeps explicit themes pinned and heals an invalid cached family"
  ]
});
export const THEME_SDK_ADDITIONS=Object.freeze([
 "theme-only v1 example validates both canonical accessible light/dark resources",
 "unknown keys, noncanonical colors, low contrast and invalid resource versions are rejected",
 "no theme permissions, activation, mixed contributions, duplicate entries or v2 descriptors"
]);
export const SDK_TITLES=Object.freeze([...PREVIOUS_SDK,...THEME_SDK_ADDITIONS]);
export const NATIVE_ADDITIONS=Object.freeze([
 "extensions::manifest::tests::theme_resources_are_versioned_bounded_resource_only_no_authority",
 "extensions::registry::tests::theme_resource_snapshot_uses_same_exact_declarative_lifecycle",
 "extensions::theme_tokens::tests::exact_light_and_dark_canonical_palettes_only",
 "extensions::theme_tokens::tests::low_contrast_and_foreign_modes_fail_closed"
]);
const NATIVE_REGRESSION=Object.freeze([
 "extensions::manifest::tests::versioned_harness_descriptor_is_inert_and_strict",
 "extensions::registry::tests::declarative_lifecycle_requires_explicit_nullable_source_lock_and_complete_identity",
 "extensions::registry::tests::declarative_lifecycle_stale_identity_cannot_mutate_replacement_in_other_store",
 "extensions::registry::tests::structured_views_preserve_exact_immutable_snapshot_and_do_not_grant_authority",
 "extensions::registry::tests::declarative_update_local_is_atomic_disabled_and_rejects_stale_preview",
 "extensions::registry::tests::declarative_update_denies_descriptor_and_new_permissions_never_enable",
 "extensions::registry::tests::dev_directory_snapshot_enable_revoke_uninstall",
 "extensions::registry::tests::permissions_and_untrusted_files_fail_closed"
]);
const UNIX="extensions::registry::tests::denied_symlink_hardlink_exec_and_changed_digest";
const need=(x,label)=>{if(!x)throw Error(MODE+":"+label);};
const eq=(a,b,label)=>need(isDeepStrictEqual(a,b),label);
const sorted=a=>[...a].sort();
export function nativeRoster(platform){
 need(["linux","windows","macos-intel"].includes(platform),"exact actual hosted platform");
 const all=[...NATIVE_ADDITIONS,...NATIVE_REGRESSION,...(platform==="windows"?[]:[UNIX])];
 eq(all.length,platform==="windows"?12:13,"native total");eq(new Set(all).size,all.length,"native unique");return all;
}
export function validateScope(o,e){
 for(const [k,v] of Object.entries({GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
 need(/^[a-f0-9]{40}$/.test(o.head)&&/^[a-f0-9]{40}$/.test(o.tree),"source shape");eq(o.head,e.GITHUB_SHA,"head");eq(o.head,e.GITHUB_WORKFLOW_SHA,"workflow head");eq(o.parent,BASE,"exact direct base");eq(o.parentTree,TREE,"actual original base tree");eq(o.dirty,"","clean tracked source");
 eq(sorted(o.paths),sorted([...Object.keys(PINS),GUARD]),"exact changed paths");
 for(const [p,v] of Object.entries(PINS))eq(o.entries[p],v,"byte pin "+p);
 need(/^100644 blob [a-f0-9]{40}\t/.test(o.entries[GUARD]??"")&&o.entries[GUARD].split("\t")[1]===GUARD,"guard regular mode");
 return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,parentSha:BASE,parentTree:TREE,originalBaseTree:TREE,expectedNative:{linux:13,windows:12,macosIntel:13},frontendTests:77,frontendExplicitlyExcluded:0,sdkTests:90,appPackageBuilds:0,nativeLibraryBuilds:3,providerLaunch:false,installedWorkerLaunch:false,pluginRuntimeLaunch:false,productionAuthority:false,formalE2EAdmission:false,published:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
 const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();g("diff","--check",BASE,"HEAD");const paths=g("diff","--no-renames","--name-only",BASE,"HEAD").split("\n").filter(Boolean);
 return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",BASE+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries(paths.map(p=>[p,g("ls-tree","HEAD","--",p)]))},e);
}
export function validateNative(platform,raw){
 const names=nativeRoster(platform),count=names.length,rows=raw.replaceAll("\r","").split("\n");
 eq(sorted(rows.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(names.map(n=>"test "+n+" ... ok")),"native exact roster");
 eq(rows.filter(l=>/^running \d+ tests?$/.test(l)),["running "+count+" tests"],"one libtest");
 const end=rows.filter(l=>l.startsWith("test result: "));need(end.length===1&&new RegExp("^test result: ok\\. "+count+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(end[0]),"native exact summary");
 return {platform,passed:count,names,newThemeTests:4,existingFocusedRegression:count-4,providerLaunch:false,installedWorkerLaunch:false,pluginRuntimeLaunch:false,productionAuthority:false,packageBuild:false};
}
export function validateFrontend(report,app,test){
 for(const [k,v] of Object.entries({success:true,numTotalTests:77,numPassedTests:77,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(report[k],v,k);
 eq(report.testResults.length,6,"suite count");const seen=[];
 for(const f of report.testResults){const n=f.name.replaceAll("\\","/").split("/").pop();seen.push(n);need(Object.hasOwn(FRONTEND,n),"foreign suite");eq(f.status,"passed","suite state");eq(f.assertionResults.length,FRONTEND[n].length,"suite total");need(f.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),"test statuses");eq(sorted(f.assertionResults.map(t=>t.fullName)),sorted(FRONTEND[n]),"exact titles");}
 eq(sorted(seen),sorted(Object.keys(FRONTEND)),"suite roster");eq(app.trim(),"Application TypeScript: PASS","app strict TSC");eq(test.trim(),"Test TypeScript: PASS","test strict TSC");return {frontendTests:77,frontendExplicitlyExcluded:0,providerExecutionAuthorized:false,pluginRuntimeLaunch:false,productionAuthority:false,appPackageBuild:false};
}
export function validateSdk(raw){const rows=raw.replaceAll("\r","").split("\n");const names=rows.flatMap(l=>{const m=l.match(/^ok \d+ - (.+)$/);return m?[m[1]]:[];});eq(sorted(names),sorted(SDK_TITLES),"exact SDK titles");eq(names.length,90,"SDK total");need(!rows.some(l=>/^not ok |^ok .* # (SKIP|TODO)/i.test(l)),"failed or skipped SDK");for(const [k,v] of Object.entries({tests:90,suites:0,pass:90,fail:0,cancelled:0,skipped:0,todo:0}))eq(rows.filter(l=>l.startsWith("# "+k+" ")),["# "+k+" "+v],"SDK summary "+k);eq(rows.filter(l=>/^1\.\.\d+$/.test(l)),["1..90"],"SDK single plan");return {sdkTests:90,privateDistribution:true,published:false,providerLaunch:false,pluginRuntimeLaunch:false,productionAuthority:false};}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(process.argv[2]==="frontend"){need(process.argv.length===6,"frontend args");const [r,a,t]=process.argv.slice(3).map(p=>readFileSync(p,"utf8"));console.log(JSON.stringify(validateFrontend(JSON.parse(r),a,t),null,2));}
 else if(process.argv[2]==="sdk"){need(process.argv.length===4,"SDK args");console.log(JSON.stringify(validateSdk(readFileSync(process.argv[3],"utf8")),null,2));}
 else{need(process.argv.length===2,"scope args");console.log(JSON.stringify(readScope(),null,2));}
}
