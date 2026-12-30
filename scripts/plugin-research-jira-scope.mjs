// Exact Research/Jira source scope; historical SDK and native proofs remain historical.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
export const PARENT="9790d842a57269059e96163ad6cd4151ac943046";
export const PARENT_TREE="2c2d7722661abbdfbb31f5d046970376fd15cdf4";
export const SOURCE_ONLY_TREE="ec9911f7174b11ad556004c67338c6ef34f89e89";
export const MODE="research-jira-frontend";
export const GUARDS=["scripts/plugin-research-jira-scope.mjs","scripts/plugin-research-jira-scope.test.mjs"];
export const PRIOR_SDK=Object.freeze({runId:52235429961,sourceSha:PARENT,sourceTree:PARENT_TREE,sdkTree:"ce9747f7122aaa2d2c233c5bd60d1a735f114568",cliTree:"dd911aba2579a85c223747cc69547b3de017db2d",resultJob:161533805208,jobId:161532683781,artifactId:18026091534,sha256:"6b9836d6ccfdb18219dd3b8428c763690d263cd9acf648b7f72fc5882ee6d2a7",sdkCliPassed:52,componentPassed:114,syntheticPiDemos:3});
export const PRIOR_NATIVE=Object.freeze({runId:52228887378,sourceSha:"d53e41eec11f5bf8c4e94de082019c875d713cd4",sourceTree:"cfd13e4842c8227976d1a3b320d182de91eb4282",nativeTree:"5bd524d46b242c376a65ea890911bbb48324ae59",resultJob:161516741667,
  lanes:[{platform:"linux",jobId:161512017940,artifactId:18024051242,sha256:"1f6e619d70b52b3aeeea57f50dd8c02d1e50ec2ae05474c09f5fe93203bb27fa",passed:5},{platform:"windows",jobId:161512017873,artifactId:18023916772,sha256:"c12775e487dc55663ed21dc4c1dc4cf6d19184a87f7979d94b656a63695a734c",passed:5},{platform:"macos-intel",jobId:161512017837,artifactId:18024365782,sha256:"9c259063d45e35ce09db566c6e77ecbebe7c1e6be6267c907ca85664edf680fd",passed:5}]});
export const PINNED_ENTRIES={
  "src/features/research/store.ts": "100644 blob 54de9b630ebcbb6195d58a6f49b085bf01b304e4\tsrc/features/research/store.ts",
  "src/lib/extensions/jira-read-adapter.md": "100644 blob 9312a0f08cdaf8dd6bcef871a3fc983bc26c360a\tsrc/lib/extensions/jira-read-adapter.md",
  "src/lib/extensions/jira-read-adapter.ts": "100644 blob c658bee447b06fccde09c739544de714cc90361c\tsrc/lib/extensions/jira-read-adapter.ts",
  "src/lib/extensions/research-adapter.md": "100644 blob 0838fdb3d790ad3a9b1c38a3a5cab0ef8e2f4c77\tsrc/lib/extensions/research-adapter.md",
  "src/lib/extensions/research-adapter.ts": "100644 blob 70c993adc975db222e067aeda2fc61668a60c076\tsrc/lib/extensions/research-adapter.ts",
  "src/lib/jira/project-catalog.ts": "100644 blob cf2730a23e79455df5c17ea55d73f266033ca6fa\tsrc/lib/jira/project-catalog.ts",
  "src/lib/jira/queries.ts": "100644 blob 1b015f7c82584d8a02455b1baf057744d471febb\tsrc/lib/jira/queries.ts",
  "src/test/jira-read-adapter.test.tsx": "100644 blob b41bc2283440549eb1197284325ac9137e2532b4\tsrc/test/jira-read-adapter.test.tsx",
  "src/test/research-adapter.test.tsx": "100644 blob 07c7ba11cb2f241eb0e28887d61d9f5df23bd07e\tsrc/test/research-adapter.test.tsx",
  ".github/workflows/e2e-regression.yml": "100644 blob 06dc2c397f59d37552515b7559f3b26fe7c5e90e\t.github/workflows/e2e-regression.yml"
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
  "scripts/plugin-next-surface-scope.test.mjs": "fc0839f15e594cceed6dfc72c3c88ef83c0128f4",
  "scripts/plugin-native-companion-fixture-scope.mjs": "fe972636d132843273a599789e6245b08e3c35e7",
  "src/features/actions": "f44f0d337bb43c1a8f38ccbe3f4527ad68962d1a",
  "src/features/code-todos": "071798765a7f3960c01e2e5cb317ccb444bdcb15",
  "src/lib/extensions/ci-provider-adapter.ts": "a89aa4f3864df62b29960507b7576f2c2a1f5202",
  "src/lib/extensions/code-todos-adapter.ts": "5aaf28d50d9439416c6cea509c6cb2723c2078ee",
  "src/test/ci-provider-adapter.test.tsx": "9cae20e51170f4414699d374b5e232320bc7e928",
  "src/test/code-todos-adapter.test.tsx": "39d63d45feda512c6334855ce14d0ac1cc168d89",
  "src/test/jira-connections.test.tsx": "970e814f5c86b33d81c3a68bb30ae26b88d79e6f",
  "src/test/read-only-composer-defaults.test.tsx": "3f7e8808bd8c4efa2e9e9a13ef5fbf5e83285972"
};
export const COMPONENT_ROSTER={
  "jira-connections.test.tsx": [
    "closes the parent preview when the account changes on the same site",
    "does not retarget an old project to a new default or revive a disabled binding",
    "drops cached Jira detail and rejects a late list after disconnect",
    "keeps an ambiguous key plain without a matching default and refreshes at six hours",
    "keeps the exact HTTPS context path and rejects unsafe credential destinations",
    "navigates to the parent inside the preview and returns (parent failure: false)",
    "navigates to the parent inside the preview and returns (parent failure: true)",
    "never shows account A's cached or late Jira issue or parent after replacing A with denied B",
    "opens a project beyond the first page from Review without a repo link without rewriting explicit links or code",
    "preserves plaintext URLs, bracket links and code in title or commit text",
    "retains an expired catalog when refresh fails and never reuses it for another account",
    "validates a PAT without persisting it in the Jira connection catalog"
  ],
  "jira-read-adapter.test.tsx": [
    "rejects late old-account data, preserves typed errors, and sends no credential or write IPC",
    "routes the real Jira queue and shared detail query through fixed reads with exact cache keys and untouched field DTOs",
    "uses actual Review hover and parent UI with exact native project catalog and lazy issue reads"
  ],
  "read-only-composer-defaults.test.tsx": [
    "plan composer harness defaults derives updated settings while the model and effort remain untouched",
    "plan composer harness defaults does not carry model or effort overrides across a settings-driven default harness change",
    "plan composer harness defaults keeps explicit blank model and effort overrides when settings change",
    "plan composer harness defaults retains explicit model and effort choices when the same harness settings change",
    "plan composer harness defaults uses the configured harness model and thinking effort for a new conversation",
    "plan composer harness defaults uses the selected harness defaults without carrying the prior harness overrides",
    "research composer harness defaults derives updated settings while the model and effort remain untouched",
    "research composer harness defaults does not carry model or effort overrides across a settings-driven default harness change",
    "research composer harness defaults keeps explicit blank model and effort overrides when settings change",
    "research composer harness defaults retains explicit model and effort choices when the same harness settings change",
    "research composer harness defaults uses the configured harness model and thinking effort for a new conversation",
    "research composer harness defaults uses the selected harness defaults without carrying the prior harness overrides"
  ],
  "research-adapter.test.tsx": [
    "host Research contribution Claude-only plan distill forks the selected conversation without changing transcript or report",
    "host Research contribution actual Stop uses the exact session cancel key; Restart uses a fresh identity and error does not offer Save",
    "host Research contribution actual composer launches read-only streaming, retains exact session follow-up, and saves only on explicit action",
    "host Research contribution has immutable fixed provider identity, preserves fallback instructions, and denies arbitrary execution options"
  ]
};
const eq=(a,b,code)=>{if(a!==b)throw Error("research-jira-scope:"+code);};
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
    priorNativeEvidenceSourceSubset:PRIOR_NATIVE,priorSdkCliEvidenceSourceSubset:PRIOR_SDK,priorProofReusedAsCurrent:false,freshNativeTests:0,nativeBuilds:0,freshSdkCliTests:0,
    componentTests:31,componentSuiteCount:4,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,productionAuthority:false,packageBuild:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries([...Object.keys(PINNED_ENTRIES),...GUARDS].map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateFrontend(component){
  for(const [k,v]of Object.entries({success:true,numTotalTests:31,numPassedTests:31,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(component[k],v,"component-summary:"+k);
  eq(component.testResults.length,4,"component-files");const seen=[];
  for(const file of component.testResults){
    const name=file.name.replaceAll("\\","/").split("/").pop();seen.push(name);
    eq(file.status,"passed","component-file-status");eq(Object.hasOwn(COMPONENT_ROSTER,name),true,"component-file-name");
    eq(file.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),true,"component-assertions");
    eq(sorted(file.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[name]),"component-roster");
  }
  eq(sorted(seen),sorted(Object.keys(COMPONENT_ROSTER)),"component-exact-files");
  return {componentTests:31,componentSuites:4,researchTests:16,jiraTests:15,componentSyntheticTransport:true,freshSdkCliTests:0,freshNativeTests:0,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,productionAuthority:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
