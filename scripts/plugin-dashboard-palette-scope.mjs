// Exact repository dashboard palette frontend scope; native/SDK evidence historical only.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
export const PARENT="4f62efa0680a4eb49358ad4f828b8e5516d3272a";
export const PARENT_TREE="4713a8d50b4dfc68fa5e9f5b2962d0c2c62451d1";
export const SOURCE_ONLY_TREE="48ce299d7f325bfcc0681169274f5d3ad4d7a3b8";
export const MODE="dashboard-palette-frontend";
export const GUARDS=["scripts/plugin-dashboard-palette-scope.mjs","scripts/plugin-dashboard-palette-scope.test.mjs"];
export const PRIOR_SDK=Object.freeze({runId:52235429961,sourceSha:"9790d842a57269059e96163ad6cd4151ac943046",sourceTree:"2c2d7722661abbdfbb31f5d046970376fd15cdf4",sdkTree:"ce9747f7122aaa2d2c233c5bd60d1a735f114568",cliTree:"dd911aba2579a85c223747cc69547b3de017db2d",resultJob:161533805208,jobId:161532683781,artifactId:18026091534,sha256:"6b9836d6ccfdb18219dd3b8428c763690d263cd9acf648b7f72fc5882ee6d2a7",sdkCliPassed:52,componentPassed:114,syntheticPiDemos:3});
export const PRIOR_NATIVE=Object.freeze({runId:52228887378,sourceSha:"d53e41eec11f5bf8c4e94de082019c875d713cd4",sourceTree:"cfd13e4842c8227976d1a3b320d182de91eb4282",nativeTree:"5bd524d46b242c376a65ea890911bbb48324ae59",resultJob:161516741667,
  lanes:[{platform:"linux",jobId:161512017940,artifactId:18024051242,sha256:"1f6e619d70b52b3aeeea57f50dd8c02d1e50ec2ae05474c09f5fe93203bb27fa",passed:5},{platform:"windows",jobId:161512017873,artifactId:18023916772,sha256:"c12775e487dc55663ed21dc4c1dc4cf6d19184a87f7979d94b656a63695a734c",passed:5},{platform:"macos-intel",jobId:161512017837,artifactId:18024365782,sha256:"9c259063d45e35ce09db566c6e77ecbebe7c1e6be6267c907ca85664edf680fd",passed:5}]});
export const PRIOR_RESEARCH_JIRA=Object.freeze({runId:52237241833,sourceSha:"2449a5082622b74ee2fda46b511cfac732daa0d5",sourceTree:"3a2ff41ad4f5f0f6b65e6ffbdc2efe15b48d0f62",resultJob:161539691193,jobId:161538519558,artifactId:18026427149,sha256:"7ccd3e8206f56ce4884aaa87a3fac6fa7fd8c2d6ed3dcbf55962657ba324b622",researchPassed:16,jiraPassed:15});
export const PRIOR_DESKTOP_MYWORK=Object.freeze({runId:52238803001,sourceSha:"c9e202a067115615d18899a25636010fb34aeaca",sourceTree:"63e89e3fe7b17c5e7b198de9da7692b440b6d746",resultJob:161544428904,jobId:161543452356,artifactId:18027327288,sha256:"4530a52432a3e6492da21bd355d0d3f07b90f3a6d3085e219b11dc61b64af712",desktopLauncherPassed:71,myWorkPassed:46});
export const PRIOR_APPEARANCE_FORGE_COMPANION=Object.freeze({runId:52241043806,sourceSha:"58f17d486c6ca9441be8c997943b96cdc544fcb2",sourceTree:"d3a76f7d0df1afec77f91838f2e0e71183cbbe4a",jobId:161550549128,resultJob:161552010774,artifactId:18028257554,sha256:"cdd93401032e6dea035cb1df7ed372c71d119f0e21826b207f0e847501ebe5b7",componentPassed:190,settingsSchemaPassed:23,ipcStaticRegistered:738,ipcStaticInvoked:738});
export const PRIOR_LIFECYCLE=Object.freeze({runId:52243238833,sourceSha:"6b3821e27607325e3355232bc2471ddfca842dc5",sourceTree:"b12f432de8edcbdea2304c2a457226dfcbdc2079",nativeTree:"3071df20f4ee6f6db1d81e9c9e54dbba81816852",resultJob:161564438828,frontend:{jobId:161557535537,artifactId:18029525595,sha256:"e20295e6dc2d4d15be7a2765eb57b71587f730fc9cd2884cad6449821794fd27",passed:40},lanes:[{platform:"linux",jobId:161557535668,artifactId:18030070230,sha256:"b228fc8a8a94a7dfc673cf4d79dc3fa2bd9ee4594f958c74e1e5566d9e8a9c2b",passed:32},{platform:"windows",jobId:161557535723,artifactId:18027749286,sha256:"7e4ea5991c0a37bc43dfa8a715bdc28b173cb869a229873352ba42413b919733",passed:30},{platform:"macos-intel",jobId:161557535721,artifactId:18028989260,sha256:"7575fbe7971f06376d62d851174232a5abcd32edc9c4500becb513fa9b275701",passed:32}]});
export const PRIOR_PROVENANCE=Object.freeze({runId:52247450814,sourceSha:PARENT,sourceTree:PARENT_TREE,resultJob:161572096816,jobId:161570888500,artifactId:18029209516,sha256:"a24340aadb94bba5e63a46c5a4bedd226945a8cf14424d621b3883de1c0ac543",componentPassed:52});
export const PINNED_ENTRIES={
  "src/features/extensions/ExtensionDashboardPanel.tsx": "100644 blob 53af6242751b6e98d77d8c6e2bda38f523bf175f\tsrc/features/extensions/ExtensionDashboardPanel.tsx",
  "src/features/extensions/dashboard-palette.ts": "100644 blob abb283e39010b9955b3124a4c4ef707db5fc05c7\tsrc/features/extensions/dashboard-palette.ts",
  "src/features/repository/RepositoryView.tsx": "100644 blob c2446d0fde0a7222bdf0c5d043ddb1d1a2746f99\tsrc/features/repository/RepositoryView.tsx",
  "src/features/shortcuts/CommandPalette.tsx": "100644 blob 2b4225d79a010326f982bf36e91a0c37f344888e\tsrc/features/shortcuts/CommandPalette.tsx",
  "src/test/repo-global-search.test.tsx": "100644 blob 99bf1c7e9205fef9510a8981624267da3a12389e\tsrc/test/repo-global-search.test.tsx",
  ".github/workflows/e2e-regression.yml": "100644 blob 6e85af35040cfdf3da173567d30ea9b5a2ec0c97\t.github/workflows/e2e-regression.yml"
};
export const UNCHANGED={
  "src-tauri": "3071df20f4ee6f6db1d81e9c9e54dbba81816852",
  "src-tauri/Cargo.toml": "7de104ddd7931bacb7498cfa389fe3c99333a016",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/build.rs": "bd3821cd615a7247385e6ccea5f47a5597027915",
  "src-tauri/src/extensions": "30ceb65388444401d2c0ab8c2406ac3d281bc71a",
  "src-tauri/src/lib.rs": "9beab58309e7ff7adac4e3f007a050d60390dbf9",
  "packages/plugin-api": "f29f752f59125b926363b7a56e908e78fc7411dc",
  "packages/plugin-cli": "dd911aba2579a85c223747cc69547b3de017db2d",
  "packages/plugin-sdk": "ce9747f7122aaa2d2c233c5bd60d1a735f114568",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "scripts/plugin-companion-context-dossier-scope.mjs": "d2b8b6ce44e3a85a16d46b26af6132bab4d91712",
  "scripts/plugin-next-surface-scope.mjs": "6ba839a3cacd4366428df7be24b3a0d97cb0c5f4",
  "scripts/plugin-research-jira-scope.mjs": "e7a0235da50f397355e684ab4f48e01ae9987c47",
  "scripts/plugin-desktop-mywork-scope.mjs": "59fb7989dde00e79d6a2c45f23a6a3c29c6389dc",
  "scripts/plugin-appearance-forge-companion-scope.mjs": "f2ba4c1dfea43f1ffc27231852670b99089ed653",
  "scripts/plugin-declarative-lifecycle-scope.mjs": "ae597ae9a213982460881fc0cc94bcb640f943d8",
  "scripts/plugin-declarative-lifecycle-scope.test.mjs": "a9b0a069173e3dbf65f294e20fd29870eae93d79",
  "scripts/check-dead-surface.mjs": "7e159650981731a14255828a8cfcf471a148c70a",
  "src/features/extensions/ExtensionsSection.tsx": "b72bcfa78c34d9d8bf7f251798944dd733a93c5a",
  "src/features/extensions/api.ts": "ab8f44edebb8a5db21cc07b197d1318d99de28b9",
  "src/test/extension-snapshot-lifecycle.test.tsx": "6bdbc4958ef357612ca0a6cda37b11028c269955",
  "src/test/extensions-settings.test.tsx": "ac6abdc170a62e4f90189054e473e35f1bff8ea3",
  "scripts/plugin-declarative-provenance-scope.mjs": "55ef67cf86a31944ce69dcbdef8a5668648a58db",
  "scripts/plugin-declarative-provenance-scope.test.mjs": "302eac099947f106434443650e7826c90531d315",
  "scripts/hotkey-registry.test.mjs": "28d7c971cb1d6848b0f522b637aeb9bce71a3a79",
  "src/features/extensions/registry.ts": "e088e9bdc858bf9c531653505d16bc7204729220",
  "src/features/pulls/ReviewQuickRun.tsx": "f303a73f764e1513763a877cd9fca39c4ee9f12a",
  "src/lib/pulls/review-workbench.ts": "3604feb21947b83129aa6797a62d54c347e89368",
  "src/test/extension-contribution-host.test.tsx": "23a0545b9e5c881b510b04ab173cbcdd03def628",
  "src/test/review-profile-adapter.test.ts": "960f6062a516bd20d012e17451650daf7ff7c022",
  "src/lib/hotkeys": "3c19b9a9a6240178a64e7f4f29bb48f6b9b0bffc"
};
export const COMPONENT_ROSTER={
  "extension-contribution-host.test.tsx": [
    "declarative extension host distinguishes local and remote snapshots with identical package bytes by immutable source identity",
    "declarative extension host does not retain a selected repository dashboard across a same-package origin replacement",
    "declarative extension host invalidates the host registry on a Core change event and removes contributions",
    "declarative extension host loads an editable profile without running, then revalidates exact digest before an explicit user run",
    "declarative extension host mounts an enabled remote contribution only with matching immutable source lock and no permissions",
    "declarative extension host mounts only enabled valid declarative zero-permission contributions, keyed by immutable identity",
    "declarative extension host refuses stale selected profiles when the fresh registry disables or replaces them",
    "declarative extension host rejects stale local-to-remote review selection for identical package bytes, then permits explicit new selection",
    "declarative extension host rejects stale remote-to-different-remote review selection for identical package bytes, then permits explicit new selection",
    "declarative extension host rejects stale remote-to-local review selection for identical package bytes, then permits explicit new selection",
    "declarative extension host renders dashboard data as text only and removes revoked or verifying content",
    "host declarative review profile parity legacy built-in MR suggestion remains byte-identical and explicit even when extension loading fails",
    "host declarative review profile parity legacy saved profile requires explicit opt-in, preserves recency and feedback, and never runs when selected",
    "host declarative review profile parity refuses delayed external profile validation after exact comparison changes in a retained component",
    "host declarative review profile parity refuses delayed external profile validation after exact provider changes in a retained component"
  ],
  "extension-snapshot-lifecycle.test.tsx": [
    "binds remote source lock in an explicit uninstall and never removes a same-package replacement racing the cached confirmation",
    "enables and deactivates exact installed declarative contributions only from authoritative state and explicitly uninstalls with bound local identity",
    "rejects an old same-ID confirmation after another window refreshes a replacement snapshot and leaves its contribution active"
  ],
  "extensions-settings.test.tsx": [
    "Curated native Harness catalog in actual Extensions Settings never turns Developer Mode or an enabled declarative extension into a grant",
    "Curated native Harness catalog in actual Extensions Settings presents the native closed status, explicitly navigates to legacy settings without execution",
    "Curated native Harness catalog in actual Extensions Settings refuses duplicate host without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses fake grant without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses foreign identity without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses inexact provider without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses no host status without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses unexpected path without consulting installed declarative metadata",
    "Curated native Harness catalog in actual Extensions Settings refuses unknown runtime without consulting installed declarative metadata",
    "Extensions Settings native transport contract explicit enable, deactivate and confirmed uninstall consume authoritative returned state",
    "Extensions Settings native transport contract is off by default, requires explicit folder selection and confirms digest-bound disabled install",
    "Extensions Settings native transport contract keeps the exact pending mutation identity and waits for authoritative error refresh before another write",
    "Extensions Settings native transport contract permission requests are visible and never enabled; cancel and failed previews do not install",
    "Installed snapshot conflict preview already-installed local snapshot has exact identity and View installed, never repeats install or modifies enable state",
    "Installed snapshot conflict preview blocks an open preview while registry revalidation is pending/failed and reclassifies a newly installed ID after retry",
    "Installed snapshot conflict preview keeps exact package and provenance identity separate from same-ID conflicts",
    "Installed snapshot conflict preview remote same-ID conflict with different locked origin is displayed and canceled on View installed, not uninstalled or replaced",
    "Remote extension source consent discards canceled late native receipt without installing or reopening",
    "Remote extension source consent requires a new explicit preview after a rejected installation",
    "Remote extension source consent requires explicit network preview and exact second consent for https://github.com/fixture/review",
    "Remote extension source consent requires explicit network preview and exact second consent for npm:@fixture/review@1.0.0",
    "Remote extension source consent validates exact remote lock bindings and refuses invalid previews",
    "Versioned separate Harness descriptors in actual Extensions Settings installs an exact local v2 descriptor, stays disabled across Developer Mode off, and uninstalls exact version/digest",
    "Versioned separate Harness descriptors in actual Extensions Settings installs https://github.com/fixture/review metadata only after the exact remote source lock consent",
    "Versioned separate Harness descriptors in actual Extensions Settings installs npm:@fixture/review@1.0.0 metadata only after the exact remote source lock consent",
    "Versioned separate Harness descriptors in actual Extensions Settings isolates downgrade collisions, corrupt descriptor status, and never mounts into legacy contributions",
    "Versioned separate Harness descriptors in actual Extensions Settings rejects spoofed descriptor grants, endpoints, versions, capability IDs and v1 mixing"
  ],
  "repo-global-search.test.tsx": [
    "denies a deferred dashboard command after exact same package is replaced with a different source lock",
    "denies deferred dashboard selection if repository identity changes as the palette closes",
    "denies deferred dashboard selection when the registry is invalidated before the dispatch",
    "does not navigate a stale mutable worktree match",
    "does not register extension dashboard actions from a detached detail-only repository surface",
    "keeps dashboard selection scoped to a mounted checkout without reviving the previous repo selection",
    "keeps the actual repository file tree toolbar in a hover popover, with its retained commit form",
    "lands an exact staged line in the actual worktree staging renderer",
    "opens an exact unchanged Markdown search result in Source despite Preview default",
    "opens global keyword search from the actual RepositoryView header",
    "opens the exact enabled plugin dashboard from the real repository command palette, with duplicate titles scoped by plugin",
    "places the repository collapse control in the file toolbar in both file scopes, and restores focus on expansion",
    "removes a revoked dashboard palette action while open and keeps the other plugin and Core actions",
    "searches actual Repo Changes, preserving staged and unstaged sides and opening unchanged files only on opt-in",
    "uses exact commit file reads and retires old search sessions when commit changes"
  ],
  "review-profile-adapter.test.ts": [
    "host-owned declarative Review Profile adapter an external profile with a matching display id cannot acquire built-in authority",
    "host-owned declarative Review Profile adapter local habits remain opt-in, deterministic recency only, and never mutate input",
    "host-owned declarative Review Profile adapter preserves the exact existing deterministic suggestion for <script>never echo untrusted prose</script>",
    "host-owned declarative Review Profile adapter preserves the exact existing deterministic suggestion for auth test cache",
    "host-owned declarative Review Profile adapter preserves the exact existing deterministic suggestion for coverage latency",
    "host-owned declarative Review Profile adapter preserves the exact existing deterministic suggestion for perf issue",
    "host-owned declarative Review Profile adapter scope changes across repo, revision, comparison, provider and agent without reading Diff"
  ]
};
export const HOTKEY_ROSTER=[
  "the newest enabled registration runs",
  "a disabled newer registration falls through to an enabled older one",
  "unregister removes exactly its own entry",
  "nothing runs when no registration is enabled",
  "a disabled-only registration owns the chord but runs nothing",
  "the availability snapshot changes identity only with the registry"
];
const eq=(a,b,code)=>{if(a!==b)throw Error("dashboard-palette-scope:"+code);};
const sorted=a=>JSON.stringify([...a].sort());
const sha=/^[a-f0-9]{40}$/;

export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  eq(sha.test(o.head)&&sha.test(o.tree),true,"source-hash");eq(o.head,e.GITHUB_SHA,"source-sha");eq(o.parent,PARENT,"direct-parent");eq(o.parentTree,PARENT_TREE,"parent-tree");eq(o.dirty,"","tracked-clean");
  const paths=[...Object.keys(PINNED_ENTRIES),...GUARDS];eq(sorted(o.paths),sorted(paths),"exact-changed-paths");
  for(const [p,v] of Object.entries(PINNED_ENTRIES))eq(o.entries[p],v,"pinned-entry:"+p);
  for(const p of GUARDS)eq(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,true,"guard-mode");
  for(const [p,v] of Object.entries(UNCHANGED))eq(o.unchanged[p],v,"unchanged:"+p);
  eq(o.unchanged["src-tauri"],PRIOR_LIFECYCLE.nativeTree,"exact-prior-native-tree");
  eq(o.unchanged["packages/plugin-sdk"],PRIOR_SDK.sdkTree,"exact-prior-sdk-tree");
  eq(o.unchanged["packages/plugin-cli"],PRIOR_SDK.cliTree,"exact-prior-cli-tree");
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,base:PARENT,baseTree:PARENT_TREE,sourceOnlyTree:SOURCE_ONLY_TREE,changedPaths:paths.sort(),pinnedEntries:PINNED_ENTRIES,nativeTree:PRIOR_LIFECYCLE.nativeTree,nativeSourceBytesUnchangedFromPrior:true,sdkCliSourceBytesUnchangedFromPrior:true,
    priorHostContextEvidence:PRIOR_NATIVE,priorLifecycleEvidenceSourceSubset:PRIOR_LIFECYCLE,priorSdkCliEvidenceSourceSubset:PRIOR_SDK,priorResearchJiraEvidence:PRIOR_RESEARCH_JIRA,priorDesktopMyWorkEvidence:PRIOR_DESKTOP_MYWORK,priorAppearanceForgeCompanionEvidence:PRIOR_APPEARANCE_FORGE_COMPANION,priorContributionProvenanceEvidence:PRIOR_PROVENANCE,priorProofReusedAsCurrent:false,
    freshNativeTests:0,nativeBuilds:0,freshSdkCliTests:0,componentTests:67,componentSuiteCount:5,hotkeyGuardTests:6,ipcStaticRegistered:738,ipcStaticInvoked:738,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,nativeLauncherExecution:false,productionAuthority:false,packageBuild:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries([...Object.keys(PINNED_ENTRIES),...GUARDS].map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateFrontend(component,deadSurfaceLog,hotkeyLog){
  const rows=hotkeyLog.replaceAll("\r","").split("\n");
  eq(sorted(rows.filter(l=>l.startsWith("✔ ")).map(l=>l.replace(/^✔ /,"").replace(/ \([0-9.]+ms\)$/,""))),sorted(HOTKEY_ROSTER),"hotkey-roster");
  for(const marker of ["ℹ tests 6","ℹ pass 6","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"])eq(rows.filter(l=>l===marker).length,1,"hotkey-summary:"+marker);
  eq(deadSurfaceLog.replaceAll("\r","").trim(),"738 command(s) registered in src-tauri/src/lib.rs\n738 command(s) invoked from src/\nIPC surface is in sync — no drift.","exact-ipc-static-equality");
  for(const [k,v]of Object.entries({success:true,numTotalTests:67,numPassedTests:67,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(component[k],v,"component-summary:"+k);
  eq(component.testResults.length,5,"component-files");const seen=[];
  for(const file of component.testResults){
    const name=file.name.replaceAll("\\","/").split("/").pop();seen.push(name);
    eq(file.status,"passed","component-file-status");eq(Object.hasOwn(COMPONENT_ROSTER,name),true,"component-file-name");
    eq(file.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),true,"component-assertions");
    eq(sorted(file.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[name]),"component-roster");
  }
  eq(sorted(seen),sorted(Object.keys(COMPONENT_ROSTER)),"component-exact-files");
  return {componentTests:67,componentSuites:5,repositoryGlobalSearchTests:15,hotkeyGuardTests:6,exactLifecycleTests:3,settingsTests:27,contributionHostTests:15,reviewProfileAdapterTests:7,ipcStaticRegistered:738,ipcStaticInvoked:738,componentSyntheticTransport:true,freshSdkCliTests:0,freshNativeTests:0,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,nativeLauncherExecution:false,productionAuthority:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
