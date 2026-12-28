// Exact private mixed compile scope; historical fixture proof is not relabeled.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
export const PARENT="1c9d7910cf22770f180bfd20f8387a89a713ceac";
export const PARENT_TREE="389cd4c296b26daa345b2d2defd53d95fb149c12";
export const MODE="companion-context-dossier-mixed";
export const GUARDS=["scripts/plugin-companion-context-dossier-scope.mjs","scripts/plugin-companion-context-dossier-scope.test.mjs"];
export const PINNED_ENTRIES={
  "packages/plugin-sdk/HARNESS-TRUST.md": "100644 blob 4961de5eb531e1987c80944df2c528fcd44352b2\tpackages/plugin-sdk/HARNESS-TRUST.md",
  "packages/plugin-sdk/harness-release-cli.mjs": "100755 blob 865b46ababe05ccee002aa09bfb3e6606cc0530c\tpackages/plugin-sdk/harness-release-cli.mjs",
  "packages/plugin-sdk/harness-release-cli.test.mjs": "100644 blob 00be1f820f4532660ddbb52469ce077f6e286641\tpackages/plugin-sdk/harness-release-cli.test.mjs",
  "packages/plugin-sdk/harness-release.d.mts": "100644 blob 529e4e8449a0a8172710cc0c95476c1c1a73156d\tpackages/plugin-sdk/harness-release.d.mts",
  "packages/plugin-sdk/harness-release.mjs": "100644 blob b91fafd85b0e84e51ca5ba2a5bf07a03d7d9a358\tpackages/plugin-sdk/harness-release.mjs",
  "packages/plugin-sdk/harness-release.test.mjs": "100644 blob 328a011b5edf9c1b199b423029c18e7107e360cb\tpackages/plugin-sdk/harness-release.test.mjs",
  "packages/plugin-sdk/harness-release.typecheck.mts": "100644 blob 612a35641b7ecd21532eec8b6cec11b5d0e95e61\tpackages/plugin-sdk/harness-release.typecheck.mts",
  "packages/plugin-sdk/package.json": "100644 blob d9196b2f68b37c15aa02ee8e51469b1e3c712da5\tpackages/plugin-sdk/package.json",
  "src-tauri/src/extensions/broker/git_read.rs": "100644 blob 82b96cc041a3562105f3897d520c2aaa944d28a4\tsrc-tauri/src/extensions/broker/git_read.rs",
  "src-tauri/src/extensions/broker/harness_selection/host_context.rs": "100644 blob 46662ee5b25d482b768f9055f409585a856ca3be\tsrc-tauri/src/extensions/broker/harness_selection/host_context.rs",
  "src-tauri/src/extensions/broker/harness_selection/host_context/live_target.rs": "100644 blob bb9906a4ac81d2c2ec62af187169aa1841753fb4\tsrc-tauri/src/extensions/broker/harness_selection/host_context/live_target.rs",
  "src-tauri/src/extensions/broker/windows_companion_identity.rs": "100644 blob 45a959b6b651326197b141fde0048d184128d30e\tsrc-tauri/src/extensions/broker/windows_companion_identity.rs",
  "src-tauri/src/git/runner.rs": "100644 blob 8423eef277bda01c438bd78575bc57d248a7e90b\tsrc-tauri/src/git/runner.rs",
  "src-tauri/src/lib.rs": "100644 blob 9beab58309e7ff7adac4e3f007a050d60390dbf9\tsrc-tauri/src/lib.rs",
  "src/features/extensions/ExtensionsSection.tsx": "100644 blob 6333eaded4ada25de0888aeb6c102ef9d35c1d67\tsrc/features/extensions/ExtensionsSection.tsx",
  "src/features/extensions/LocalCompanionContextPanel.tsx": "100644 blob c747ef2e5000d3c55cea4cc73318974418516477\tsrc/features/extensions/LocalCompanionContextPanel.tsx",
  "src/features/extensions/local-companion-context.md": "100644 blob da693b2367b4845787127aeb4d83be73211cfba3\tsrc/features/extensions/local-companion-context.md",
  "src/lib/i18n/zh-CN.ts": "100644 blob a7e03ae12a11e6c2a2b6534d6164641f42d5b856\tsrc/lib/i18n/zh-CN.ts",
  "src/test/local-companion-context-panel.test.tsx": "100644 blob b1500de97924482b2fbb75540318668e73e11295\tsrc/test/local-companion-context-panel.test.tsx",
  ".github/workflows/e2e-regression.yml": "100644 blob 95f24a7d24232757d6625734a11790f56b1f0834\t.github/workflows/e2e-regression.yml"
};
export const UNCHANGED={
  "src-tauri/Cargo.toml": "7de104ddd7931bacb7498cfa389fe3c99333a016",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/build.rs": "bd3821cd615a7247385e6ccea5f47a5597027915",
  "src-tauri/src/main.rs": "54e92f4d5faf4dd8c2a023f219a95050c026ba1e",
  "src-tauri/src/extensions/broker/linux_companion_identity.rs": "b653f71faa57e5c0479717b09c7a2cd6f2114180",
  "src-tauri/src/extensions/broker/macos_companion_identity.rs": "2cb764c6547bbbb7c848d88541239497bf0fea0f",
  "src-tauri/src/extensions/broker/harness_process": "79b04153f08ce6e7c8d14f65d04a6817d2eb4697",
  "src-tauri/src/extensions/broker/harness_selection/native_fixture.rs": "aab739a9d67e41c7dbeb259ccc410bed11295ed8",
  "src-tauri/src/extensions/broker/harness_selection/external_trust.rs": "3b84b921e6767e1a420ec0d3fb4b0d26cb3fd65b",
  "src-tauri/src/extensions/broker/harness_selection/native_approval": "dd76381b51e3ce09fc3378309765b5fd2c4f14f5",
  "src-tauri/src/extensions/registry.rs": "b42a2fd7861752d31e598865f76b24f0c4a5efd1",
  "src-tauri/src/agent.rs": "2b49cd328042190a843f5c91e3a51eeac11997ba",
  "src-tauri/src/bin": "73696fb013e84803c22347fa54b6da8ed85a89e9",
  "src-tauri/native-companion-fixture": "3fca366f3577d94bde5fc430d78e950640bd0d70",
  "packages/plugin-api": "f29f752f59125b926363b7a56e908e78fc7411dc",
  "packages/plugin-cli": "dd911aba2579a85c223747cc69547b3de017db2d",
  "packages/plugin-sdk/harness-trust.mjs": "d25b76d203cd685f8ef4fc40fc37e545e22f348f",
  "packages/plugin-sdk/harness-reference.py": "2622004b986d89ef2a3e823c4ae6370da9bae030",
  "packages/plugin-sdk/harness-reference.fixture.json": "5d2644099fb3969f8d8933083ae66953fa653e64",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "scripts/plugin-native-companion-fixture-scope.mjs": "fe972636d132843273a599789e6245b08e3c35e7",
  "scripts/plugin-native-companion-sealed.py": "65b14c0df9a10d11a8f1f9fd3dddbdea09522d9d",
  "scripts/e2e-native-companion-fixture-driver.py": "e6d6c5c123002a0d7675c00b6cade2d04b720fb5",
  "scripts/e2e-native-companion-fixture-run-linux.sh": "6b63aff012a29260ecef27bfc6ac86c4e23d289a",
  "src/test/extensions-settings.test.tsx": "199889e6919e49c7bebb1f5819448b84de5f12de"
};
export const SDK_ROSTER=[
  "CLI fails closed on extra files, malformed config, capability escalation, changed byte artifacts and signature mismatch",
  "actual isolated Python reference emits and verifies exact negotiated trace, all unsupported operations remain unavailable",
  "actual local reference artifact bytes, real subprocess transcript and three external signatures through CLI prepare/verify across providers",
  "all three provider names preserve exact version but never imply actual provider support",
  "builder role cannot reuse provider or publisher identity/key, detached provenance never grants authority",
  "currently expired correctly signed dual metadata cannot prepare a release request",
  "mismatched artifact/source/recipe/dual profile or forged expanded claims never retain signature consistency",
  "real Ed25519 third role signed dossier binds dual artifact, exact executable/source/recipe and synthetic proof across provider families",
  "single-link regular inputs only, no symlink/hardlink path substitution"
];
export const SETTINGS_ROSTER={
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
  "local-companion-context-panel.test.tsx": [
    "Preview local companion context asks only native no-input prepare/status/revoke and never offers connection",
    "Preview local companion context clears old prepared status on failed refresh; allows explicit revoke",
    "Preview local companion context does not apply an old in-flight response after the panel unmounts",
    "Preview local companion context mounts only in actual Preview Extensions Settings, not stable",
    "Preview local companion context rejects elevated, extra, missing, noncanonical and stale response claims"
  ]
};
export const NATIVE_ROSTER=[
  "extensions::broker::harness_selection::host_context::live_target::tests::live_target_native_exact_linked_checkout_commit_and_generation_revocation",
  "extensions::broker::harness_selection::host_context::live_target::tests::live_target_native_window_expiry_replay_and_packaged_origin_guards",
  "extensions::broker::harness_selection::host_context::live_target::tests::live_target_nonroot_path_and_same_path_replacement_denied",
  "extensions::broker::harness_selection::host_context::tests::native_host_context_session_requires_exact_selection_and_retirement",
  "extensions::broker::harness_selection::host_context::tests::native_host_context_window_destroyed_stale_and_foreign_generation_denied"
];
const eq=(a,b,code)=>{if(a!==b)throw Error("companion-context-dossier:"+code);};
const sorted=a=>JSON.stringify([...a].sort());
const sha=/^[a-f0-9]{40}$/;
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  eq(sha.test(o.head)&&sha.test(o.tree),true,"source-hash");
  eq(o.head,e.GITHUB_SHA,"source-sha");eq(o.parent,PARENT,"direct-parent");eq(o.parentTree,PARENT_TREE,"parent-tree");eq(o.dirty,"","tracked-clean");
  const paths=[...Object.keys(PINNED_ENTRIES),...GUARDS];
  eq(sorted(o.paths),sorted(paths),"exact-changed-paths");
  for(const [p,v] of Object.entries(PINNED_ENTRIES))eq(o.entries[p],v,"pinned-entry:"+p);
  for(const p of GUARDS)eq(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,true,"guard-mode");
  for(const [p,v] of Object.entries(UNCHANGED))eq(o.unchanged[p],v,"unchanged:"+p);
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,priorRun:52224012846,priorSource:PARENT,priorTree:PARENT_TREE,priorProofReusedAsCurrent:false,changedPaths:paths.sort(),pinnedEntries:PINNED_ENTRIES,
    sdkTests:9,settingsTests:32,nativeHostContextTestsPerPlatform:5,platforms:["linux","windows","macos-intel"],actualNativeModalCases:0,providerExecution:false,providerAccountVerified:false,connectionAuthorized:false,productionAuthority:false,packageBuild:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  // Git-tree entries, not checkout file content: Windows CRLF must not
  // invalidate exact immutable workflow/source hashes or weaken file pins.
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries([...Object.keys(PINNED_ENTRIES),...GUARDS].map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
const lines=s=>s.replaceAll("\r","").split("\n");
export function validateFrontend(sdk,settings){
  const row=lines(sdk);
  eq(sorted(row.filter(l=>l.startsWith("✔ ")).map(l=>l.replace(/^✔ /,"").replace(/ \([0-9.]+ms\)$/,""))),sorted(SDK_ROSTER),"sdk-roster");
  for(const marker of ["ℹ tests 9","ℹ pass 9","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"])eq(row.filter(l=>l===marker).length,1,"sdk-summary:"+marker);
  for(const [k,v] of Object.entries({success:true,numTotalTests:32,numPassedTests:32,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(settings[k],v,"settings-summary:"+k);
  eq(settings.testResults.length,2,"settings-files");
  const seen=[];
  for(const file of settings.testResults){
    const name=file.name.replaceAll("\\","/").split("/").pop();seen.push(name);
    eq(file.status,"passed","settings-file-status");eq(Object.hasOwn(SETTINGS_ROSTER,name),true,"settings-file-name");
    eq(file.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),true,"settings-assertions");
    eq(sorted(file.assertionResults.map(t=>t.fullName)),sorted(SETTINGS_ROSTER[name]),"settings-roster");
  }
  eq(sorted(seen),sorted(Object.keys(SETTINGS_ROSTER)),"settings-exact-files");
  return {sdkTests:9,settingsTests:32,settingsRendererMockIpc:true,actualNativeModalCases:0,providerExecution:false,productionAuthority:false};
}
export function validateNative(platform,raw){
  eq(["linux","windows","macos-intel"].includes(platform),true,"native-platform");
  const row=lines(raw);
  eq(sorted(row.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(NATIVE_ROSTER.map(n=>"test "+n+" ... ok")),"native-roster");
  eq(JSON.stringify(row.filter(l=>/^running \d+ tests?$/.test(l))),JSON.stringify(["running 5 tests"]),"native-start");
  const end=row.filter(l=>l.startsWith("test result: "));
  eq(end.length===1&&/^test result: ok\. 5 passed; 0 failed; 0 ignored; 0 measured; \d+ filtered out; finished in [0-9.]+s$/.test(end[0]),true,"native-summary");
  return {platform,passed:5,names:NATIVE_ROSTER,localHostContextOnly:true,actualNativeModalCases:0,productionAuthority:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
