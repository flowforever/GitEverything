// Exact Desktop Launcher/My Work source scope; historical SDK, native and Research/Jira proofs stay separate.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
export const PARENT="2449a5082622b74ee2fda46b511cfac732daa0d5";
export const PARENT_TREE="3a2ff41ad4f5f0f6b65e6ffbdc2efe15b48d0f62";
export const SOURCE_ONLY_TREE="fb946a35363bda6c97f03572fd694db782fc1887";
export const MODE="desktop-mywork-frontend";
export const GUARDS=["scripts/plugin-desktop-mywork-scope.mjs","scripts/plugin-desktop-mywork-scope.test.mjs"];
export const PRIOR_SDK=Object.freeze({runId:52235429961,sourceSha:"9790d842a57269059e96163ad6cd4151ac943046",sourceTree:"2c2d7722661abbdfbb31f5d046970376fd15cdf4",sdkTree:"ce9747f7122aaa2d2c233c5bd60d1a735f114568",cliTree:"dd911aba2579a85c223747cc69547b3de017db2d",resultJob:161533805208,jobId:161532683781,artifactId:18026091534,sha256:"6b9836d6ccfdb18219dd3b8428c763690d263cd9acf648b7f72fc5882ee6d2a7",sdkCliPassed:52,componentPassed:114,syntheticPiDemos:3});
export const PRIOR_NATIVE=Object.freeze({runId:52228887378,sourceSha:"d53e41eec11f5bf8c4e94de082019c875d713cd4",sourceTree:"cfd13e4842c8227976d1a3b320d182de91eb4282",nativeTree:"5bd524d46b242c376a65ea890911bbb48324ae59",resultJob:161516741667,
  lanes:[{platform:"linux",jobId:161512017940,artifactId:18024051242,sha256:"1f6e619d70b52b3aeeea57f50dd8c02d1e50ec2ae05474c09f5fe93203bb27fa",passed:5},{platform:"windows",jobId:161512017873,artifactId:18023916772,sha256:"c12775e487dc55663ed21dc4c1dc4cf6d19184a87f7979d94b656a63695a734c",passed:5},{platform:"macos-intel",jobId:161512017837,artifactId:18024365782,sha256:"9c259063d45e35ce09db566c6e77ecbebe7c1e6be6267c907ca85664edf680fd",passed:5}]});
export const PRIOR_RESEARCH_JIRA=Object.freeze({runId:52237241833,sourceSha:PARENT,sourceTree:PARENT_TREE,resultJob:161539691193,jobId:161538519558,artifactId:18026427149,sha256:"7ccd3e8206f56ce4884aaa87a3fac6fa7fd8c2d6ed3dcbf55962657ba324b622",researchPassed:16,jiraPassed:15});
export const PINNED_ENTRIES={
  "src/features/mywork/MyWorkScreen.tsx": "100644 blob 4d841d33d7cc0f2e7c26cb84e31be45e350f0893\tsrc/features/mywork/MyWorkScreen.tsx",
  "src/lib/extensions/desktop-launcher-adapter.md": "100644 blob 178a30f5b7b841d92799c864106d6d91ddaa6503\tsrc/lib/extensions/desktop-launcher-adapter.md",
  "src/lib/extensions/desktop-launcher-adapter.ts": "100644 blob b339a0f125a20180a639c6b5372c1fee713407ac\tsrc/lib/extensions/desktop-launcher-adapter.ts",
  "src/lib/extensions/mywork-read-adapter.md": "100644 blob 66f9a2e7b85b22c8994b9829a45647e2504ba3ad\tsrc/lib/extensions/mywork-read-adapter.md",
  "src/lib/extensions/mywork-read-adapter.ts": "100644 blob 55234109f887d0f3644b0b17ca731716e04f0426\tsrc/lib/extensions/mywork-read-adapter.ts",
  "src/lib/git/api/desktop.ts": "100644 blob 05d0f6203f7998a483cbda3b6b184ae9f4a06ede\tsrc/lib/git/api/desktop.ts",
  "src/test/desktop-launcher-adapter.test.tsx": "100644 blob 88e6d70a00fb4992b8275c51db313d25ae01347a\tsrc/test/desktop-launcher-adapter.test.tsx",
  "src/test/mywork-read-adapter.test.tsx": "100644 blob 0751625579fa2052ac6221388cac6afd86c19ed1\tsrc/test/mywork-read-adapter.test.tsx",
  ".github/workflows/e2e-regression.yml": "100644 blob 6eaa2a9e6c79587cbfd77a6e8ea168343ad68d4b\t.github/workflows/e2e-regression.yml"
};
export const UNCHANGED={
  "src-tauri": "5bd524d46b242c376a65ea890911bbb48324ae59",
  "src-tauri/Cargo.toml": "7de104ddd7931bacb7498cfa389fe3c99333a016",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/build.rs": "bd3821cd615a7247385e6ccea5f47a5597027915",
  "src-tauri/src": "858dc8144d39f4e4e29affc159db0469e9963db5",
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
  "scripts/plugin-research-jira-scope.test.mjs": "919c81dd98f7999ac7f09499cbac1c74dbdcf594",
  "scripts/plugin-native-companion-fixture-scope.mjs": "fe972636d132843273a599789e6245b08e3c35e7",
  "src/features/actions": "f44f0d337bb43c1a8f38ccbe3f4527ad68962d1a",
  "src/features/code-todos": "071798765a7f3960c01e2e5cb317ccb444bdcb15",
  "src/features/research": "ea2b84059e6d94a46974a3b3f2d7ac2daf5a47e2",
  "src/lib/jira": "139a59777f0ee1318edf5f1d7a5995101cd06267",
  "src/lib/extensions/research-adapter.ts": "70c993adc975db222e067aeda2fc61668a60c076",
  "src/lib/extensions/jira-read-adapter.ts": "c658bee447b06fccde09c739544de714cc90361c",
  "src/test/research-adapter.test.tsx": "07c7ba11cb2f241eb0e28887d61d9f5df23bd07e",
  "src/test/jira-read-adapter.test.tsx": "b41bc2283440549eb1197284325ac9137e2532b4"
};
export const COMPONENT_ROSTER={
  "desktop-launcher-adapter.test.tsx": [
    "launches the actual repository Tools actions only on click with exact selected checkout and literal host settings",
    "preserves actual session worktree selection, container restrictions and explicit reveal",
    "surfaces the exact native refusal in the original repository menu without launching an alternate action",
    "uses the existing Settings discovery façade and exact default/configured command wire without executing subprocesses"
  ],
  "mywork-background.test.tsx": [
    "My Works queue layouts opens the compact queue menu without leaving Repositories until a queue is chosen",
    "My Works queue layouts opens the compact queue menu without leaving Repositories until a queue is chosen",
    "My Works queue layouts shares the selected queue and filter across horizontal list and vertical picker",
    "My works background lists combines Author and Label with text while retaining grouped navigation",
    "My works background lists does not let a failed background category blank the selected list",
    "My works background lists does not request work pages when no GitLab host is connected",
    "My works background lists groups by repository and host while arrow keys follow the visible options",
    "My works background lists keeps labels named like object properties readable without reported colors",
    "My works background lists keeps text readable on whole-label backgrounds",
    "My works background lists keeps the visible personal rows while an added watch refreshes the list",
    "My works background lists keeps work actions in the filter toolbar and discloses partial results there",
    "My works background lists loads MR, issue and Todo pages while the home panel is hidden",
    "My works background lists only loads team MRs after labels are configured",
    "My works background lists opens a prefetched category immediately and keeps its rows during a refresh",
    "My works background lists refreshes personal lists when a watch is added without changing other category identities",
    "My works background lists shows MR metadata on a prefetched Todo target",
    "My works background lists shows the author and labels on each loaded MR row",
    "My works background lists uses one personal tab and filters each MR category by status before the search box"
  ],
  "mywork-github-pagination.test.tsx": [
    "My Works GitHub aggregation continues short native pages until one click appends 200 rows",
    "My Works GitHub aggregation does not restore a late page if the selection switches away and back",
    "My Works GitHub aggregation keeps the Mentioned Me MR table and pipeline columns when every repository is collapsed",
    "My Works GitHub aggregation separates identical repo paths and opt-out removes GitHub rows and prevents new GitHub requests",
    "My Works GitHub aggregation uses independent cursors and appends 200 + 60 unique rows without consuming another repo"
  ],
  "mywork-read-adapter.test.tsx": [
    "preserves mixed-provider exact account identity with opt-out removing only GitHub cached rows",
    "selects exact custom queue labels/cache plus account-scoped page and leaves Team and watch settings unchanged",
    "switches to exact saved Watched queue, drops late custom page and refuses watched paging or mutation"
  ],
  "mywork-watch-dialog.test.tsx": [
    "Add Watch popup does not persist a prefilled clipboard proposal on Not now",
    "Add Watch popup explicit clipboard Watch requires the same verified account and nonparticipation",
    "Add Watch popup keeps resolver and settings errors inline and retries",
    "Add Watch popup qualifies only exact open/merged verified nonparticipant GitLab identity",
    "Add Watch popup rechecks changed state at confirmation",
    "Add Watch popup refuses duplicate, closed, and failed links without a write",
    "Add Watch popup serializes add/remove and supports unwatch without a remote request",
    "Add Watch popup supports merged MR and actionable 100-watch limit",
    "Add Watch popup uses only the native qualified explicit Paste action",
    "Add Watch popup verifies first, saves only after explicit Watch and persists canonical URL after remount"
  ],
  "myworks-home.test.tsx": [
    "GitLab work home clears fresh home pages when reconnecting without any repository status query",
    "GitLab work home completes one host's Todo without removing another host's identically numbered Todo",
    "GitLab work home creates, edits, and removes a custom queue without changing Team labels",
    "GitLab work home detects a CLI account change independently and clears inactive personal pages",
    "GitLab work home does not reopen a canceled MR when an unmounted clone finishes later",
    "GitLab work home keeps the work category and filter when the Repositories tab is opened",
    "GitLab work home loads connected GitLab queues without showing a connection footer",
    "GitLab work home loads only the selected category and leaves the team query disabled until labels are configured",
    "GitLab work home retains a Todo after completion fails",
    "GitLab work home seeds an MR clone and uses GitLab authentication before continuing to detail"
  ],
  "open-changed-file.test.ts": [
    "L7: an untracked folder (git's trailing-slash path) a b/nested repo/ is a folder on every trigger, revealed at its own path",
    "L7: an untracked folder (git's trailing-slash path) a failed reveal reaches toastError",
    "L7: an untracked folder (git's trailing-slash path) a path without the trailing slash stays a file",
    "L7: an untracked folder (git's trailing-slash path) fileMenuOpens offers no Open item and no hint",
    "L7: an untracked folder (git's trailing-slash path) sub/ is a folder on every trigger, revealed at its own path",
    "L7: an untracked folder (git's trailing-slash path) sub/ is a folder on every trigger, revealed at its own path",
    "L7: an untracked folder (git's trailing-slash path) the executor reveals the folder and launches nothing",
    "fileMenuOpens / hintSlots A7: refuse hides the Open items; each open arm hints its own item",
    "fileMenuOpens / hintSlots hintSlots lights exactly the hinted item",
    "openChangedFileAction A1: a menu item's own program wins; the editor item without an editor opens the default",
    "openChangedFileAction A1: a path with quotes and colons keeps them, with the platform separator",
    "openChangedFileAction A1: an openable entry opens in the editor when one is set, else the default program",
    "openChangedFileAction A2: a worktree deletion refuses on every row, whatever the program",
    "openChangedFileAction A3: a conflict or a staged deletion opens after a probe, for every trigger",
    "openChangedFileAction deletedNothingToOpen names the path",
    "runOpenChangedFile A1: an open arm launches exactly its program, with no probe",
    "runOpenChangedFile A2: a static refusal toasts its reason, probing and launching nothing",
    "runOpenChangedFile A3: a probe that outlives its row acts on the captured path and calls nothing else",
    "runOpenChangedFile A3: a probe-class open launches a file or link, toasts when it is gone, reveals a folder, opens on a failed probe",
    "runOpenChangedFile A3: a repeat while the probe is pending is dropped; one after it settles probes again",
    "runOpenChangedFile A3: a repo switch during the probe opens nothing, in every outcome, on both probe arms",
    "runOpenChangedFile A3: the in-flight drop is per repo and path",
    "runOpenChangedFile A4: a failed launch reaches toastError with the error",
    "submodule rows A. (row 17) opens the submodule, its file fallback never probing",
    "submodule rows D. after git rm (row 8) opens the submodule, its file fallback never probing",
    "submodule rows D. after rm --cached (row 8b) opens the submodule, its file fallback never probing",
    "submodule rows M. (row 12, 7b) opens the submodule, its file fallback never probing",
    "submodule rows MM (row 13) opens the submodule, its file fallback never probing",
    "submodule rows S..U (row 1) opens the submodule, its file fallback never probing",
    "submodule rows S.M. (row 2) opens the submodule, its file fallback never probing",
    "submodule rows SC.. (row 3) opens the submodule, its file fallback never probing",
    "submodule rows SCMU (row 4) opens the submodule, its file fallback never probing",
    "submodule rows T with a file (row 16) opens the submodule, its file fallback never probing",
    "submodule rows T with a repo (row 16b) opens the submodule, its file fallback never probing",
    "submodule rows T. with a file opens the submodule, its file fallback never probing",
    "submodule rows T. with a repo opens the submodule, its file fallback never probing",
    "submodule rows UU (row 14) opens the submodule, its file fallback never probing",
    "submodule rows a click on another row during the probe retires the open",
    "submodule rows a file (or link) that replaced the submodule opens as a file, through its program",
    "submodule rows a file that became a submodule double-clicks into the submodule",
    "submodule rows a folder-gone row (.D, row 9) keeps A's static refuse",
    "submodule rows a later double-click on another submodule row wins while both probes are pending",
    "submodule rows a missing submodule path refuses with the deleted note",
    "submodule rows a newer open claimed during the probe wins: the submodule is not opened",
    "submodule rows a repeat while the submodule probe is pending is dropped",
    "submodule rows a repo switch during the probe opens nothing, saying so for the submodule",
    "submodule rows a second double-click on the same row during the probe opens the submodule once",
    "submodule rows fileMenuOpens hints the submodule item and offers no file opens",
    "submodule rows fileMenuOpens offers a typechange row's file opens, hinting the double-click's program",
    "submodule rows the ? sub/ record of row 8b is not a submodule row",
    "submodule rows the executor opens a folder (or an unprobed path) as the submodule, and nothing else"
  ],
  "open-with-default-guard.test.ts": [
    "openWithDefault's refusal arm answers the refused kind with one notice offering Show in Explorer, and resolves",
    "openWithDefault's refusal arm opens without a notice when the backend accepts the path",
    "openWithDefault's refusal arm rejects any other failure to the caller without a notice"
  ],
  "repository-checkout-tools.test.tsx": [
    "Customize repository tabs keeps Customize in the menu footer when search has no matches",
    "Customize repository tabs reorders and unpins visible views without losing the stored preference",
    "checkout actions in repository Tools keeps checkout actions searchable and opens the History tab",
    "checkout actions in repository Tools keeps the host extension tab absent by default and mounts it only for an enabled registry",
    "checkout actions in repository Tools reveals the current worktree when no editor is configured",
    "checkout actions in repository Tools runs the configured editor and terminal against the active worktree",
    "places one Tools trigger in the host header and searches repository actions alongside views",
    "renders the compact editor button for /Applications/Cursor.app with the appropriate icon",
    "renders the compact editor button for /Applications/Visual Studio Code.app with the appropriate icon",
    "renders the compact editor button for /usr/local/bin/code-insiders with the appropriate icon",
    "renders the compact editor button for C:\\Apps\\VS Code\\Code.exe with the appropriate icon",
    "uses the same checkout tools in the menu and dialog and reuses the worktree actions when pinned",
    "uses the same file-manager fallback when no editor is configured"
  ]
};
const eq=(a,b,code)=>{if(a!==b)throw Error("desktop-mywork-scope:"+code);};
const sorted=a=>JSON.stringify([...a].sort());
const sha=/^[a-f0-9]{40}$/;
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  eq(sha.test(o.head)&&sha.test(o.tree),true,"source-hash");eq(o.head,e.GITHUB_SHA,"source-sha");eq(o.parent,PARENT,"direct-parent");eq(o.parentTree,PARENT_TREE,"parent-tree");eq(o.dirty,"","tracked-clean");
  const paths=[...Object.keys(PINNED_ENTRIES),...GUARDS];eq(sorted(o.paths),sorted(paths),"exact-changed-paths");
  for(const [p,v] of Object.entries(PINNED_ENTRIES))eq(o.entries[p],v,"pinned-entry:"+p);
  for(const p of GUARDS)eq(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,true,"guard-mode");
  for(const [p,v] of Object.entries(UNCHANGED))eq(o.unchanged[p],v,"unchanged:"+p);
  eq(o.unchanged["src-tauri"],PRIOR_NATIVE.nativeTree,"exact-prior-native-tree");
  eq(o.unchanged["packages/plugin-sdk"],PRIOR_SDK.sdkTree,"exact-prior-sdk-tree");
  eq(o.unchanged["packages/plugin-cli"],PRIOR_SDK.cliTree,"exact-prior-cli-tree");
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,base:PARENT,baseTree:PARENT_TREE,sourceOnlyTree:SOURCE_ONLY_TREE,changedPaths:paths.sort(),pinnedEntries:PINNED_ENTRIES,nativeSourceBytesUnchangedFromPrior:true,sdkCliSourceBytesUnchangedFromPrior:true,
    priorNativeEvidenceSourceSubset:PRIOR_NATIVE,priorSdkCliEvidenceSourceSubset:PRIOR_SDK,priorResearchJiraEvidence:PRIOR_RESEARCH_JIRA,priorProofReusedAsCurrent:false,freshNativeTests:0,nativeBuilds:0,freshSdkCliTests:0,
    componentTests:117,componentSuiteCount:9,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,nativeLauncherExecution:false,productionAuthority:false,packageBuild:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries([...Object.keys(PINNED_ENTRIES),...GUARDS].map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateFrontend(component){
  for(const [k,v]of Object.entries({success:true,numTotalTests:117,numPassedTests:117,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(component[k],v,"component-summary:"+k);
  eq(component.testResults.length,9,"component-files");const seen=[];
  for(const file of component.testResults){
    const name=file.name.replaceAll("\\","/").split("/").pop();seen.push(name);
    eq(file.status,"passed","component-file-status");eq(Object.hasOwn(COMPONENT_ROSTER,name),true,"component-file-name");
    eq(file.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),true,"component-assertions");
    eq(sorted(file.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[name]),"component-roster");
  }
  eq(sorted(seen),sorted(Object.keys(COMPONENT_ROSTER)),"component-exact-files");
  return {componentTests:117,componentSuites:9,desktopLauncherTests:71,myWorkTests:46,componentSyntheticTransport:true,freshSdkCliTests:0,freshNativeTests:0,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,nativeLauncherExecution:false,productionAuthority:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
