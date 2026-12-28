// Exact SDK/component scope; native source equality is NOT fresh native execution.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
export const PARENT="d53e41eec11f5bf8c4e94de082019c875d713cd4";
export const PARENT_TREE="cfd13e4842c8227976d1a3b320d182de91eb4282";
export const SOURCE_ONLY_TREE="320bc22423a1f7fff6a756a5b625ce1a7d780032";
export const MODE="next-surface-frontend-sdk";
export const GUARDS=["scripts/plugin-next-surface-scope.mjs","scripts/plugin-next-surface-scope.test.mjs"];
export const PRIOR_NATIVE=Object.freeze({runId:52228887378,sourceSha:PARENT,sourceTree:PARENT_TREE,nativeTree:"5bd524d46b242c376a65ea890911bbb48324ae59",resultJob:161516741667,
  lanes:[{platform:"linux",jobId:161512017940,artifactId:18024051242,sha256:"1f6e619d70b52b3aeeea57f50dd8c02d1e50ec2ae05474c09f5fe93203bb27fa",passed:5},{platform:"windows",jobId:161512017873,artifactId:18023916772,sha256:"c12775e487dc55663ed21dc4c1dc4cf6d19184a87f7979d94b656a63695a734c",passed:5},{platform:"macos-intel",jobId:161512017837,artifactId:18024365782,sha256:"9c259063d45e35ce09db566c6e77ecbebe7c1e6be6267c907ca85664edf680fd",passed:5}]});
export const PINNED_ENTRIES={
  "packages/plugin-sdk/PI-RPC-REFERENCE.md": "100644 blob 40b6f67bff2cc06886e94295d00be84e1c184e59\tpackages/plugin-sdk/PI-RPC-REFERENCE.md",
  "packages/plugin-sdk/package.json": "100644 blob d49736583240a1be53d7c6a9c3422411c5cc5c45\tpackages/plugin-sdk/package.json",
  "packages/plugin-sdk/pi-rpc-reference-demo.mjs": "100644 blob a3cb0f895e9809b7e5c1302356d81b388f37c3c0\tpackages/plugin-sdk/pi-rpc-reference-demo.mjs",
  "packages/plugin-sdk/pi-rpc-reference.d.mts": "100644 blob c1c9cc66aa49da63b79f38de436d73f04afd0f50\tpackages/plugin-sdk/pi-rpc-reference.d.mts",
  "packages/plugin-sdk/pi-rpc-reference.fixture.mjs": "100644 blob 6b0175d2e1c0902effd50b9f3297a453a9982e89\tpackages/plugin-sdk/pi-rpc-reference.fixture.mjs",
  "packages/plugin-sdk/pi-rpc-reference.mjs": "100644 blob f4b07184666d8a0eb41e143a07e8f2d2f8a35d5f\tpackages/plugin-sdk/pi-rpc-reference.mjs",
  "packages/plugin-sdk/pi-rpc-reference.test.mjs": "100644 blob d054122357614fc88bfd2dd72df78bb7437d8f46\tpackages/plugin-sdk/pi-rpc-reference.test.mjs",
  "packages/plugin-sdk/pi-rpc-reference.typecheck.mts": "100644 blob bb77d7b665b0868d0b236313a8b1225741906e6e\tpackages/plugin-sdk/pi-rpc-reference.typecheck.mts",
  "src/features/actions/ActionsPanel.tsx": "100644 blob b4c134adb5946612bc702c204074edfa8e1f42b8\tsrc/features/actions/ActionsPanel.tsx",
  "src/features/actions/BranchCiBadge.tsx": "100644 blob deb186e703857b2986eaa7301a37675dbf4d8c6e\tsrc/features/actions/BranchCiBadge.tsx",
  "src/features/actions/RunDetailView.tsx": "100644 blob 150886713a3f5dcf0868552740e6ec5ae00106e5\tsrc/features/actions/RunDetailView.tsx",
  "src/features/code-todos/CodeTodoDetailView.tsx": "100644 blob 14f43ec7fa488e5eaa0add1889d7e618cd54cadd\tsrc/features/code-todos/CodeTodoDetailView.tsx",
  "src/features/code-todos/CodeTodosPanel.tsx": "100644 blob 4f3cbe6ed2e47b81d9d36d9d2b469ca94f181cad\tsrc/features/code-todos/CodeTodosPanel.tsx",
  "src/lib/extensions/ci-provider-adapter.md": "100644 blob 3c94404917a1a6d258dcddc693cb309ad6766b3a\tsrc/lib/extensions/ci-provider-adapter.md",
  "src/lib/extensions/ci-provider-adapter.ts": "100644 blob a89aa4f3864df62b29960507b7576f2c2a1f5202\tsrc/lib/extensions/ci-provider-adapter.ts",
  "src/lib/extensions/code-todos-adapter.md": "100644 blob 3a0d45c7f3de2dd2ba9ba10d45ebcbd1917a1d1d\tsrc/lib/extensions/code-todos-adapter.md",
  "src/lib/extensions/code-todos-adapter.ts": "100644 blob 5aaf28d50d9439416c6cea509c6cb2723c2078ee\tsrc/lib/extensions/code-todos-adapter.ts",
  "src/test/ci-provider-adapter.test.tsx": "100644 blob 9cae20e51170f4414699d374b5e232320bc7e928\tsrc/test/ci-provider-adapter.test.tsx",
  "src/test/code-todos-adapter.test.tsx": "100644 blob 39d63d45feda512c6334855ce14d0ac1cc168d89\tsrc/test/code-todos-adapter.test.tsx",
  ".github/workflows/e2e-regression.yml": "100644 blob d8dc39f74b33060efba73a7bdb601d48f0eec761\t.github/workflows/e2e-regression.yml"
};
export const UNCHANGED={
  "src-tauri": "5bd524d46b242c376a65ea890911bbb48324ae59",
  "src-tauri/Cargo.toml": "7de104ddd7931bacb7498cfa389fe3c99333a016",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/build.rs": "bd3821cd615a7247385e6ccea5f47a5597027915",
  "src-tauri/src": "858dc8144d39f4e4e29affc159db0469e9963db5",
  "src-tauri/tauri.conf.json": "9b674eb6f396bbba9ad5193ef4ce1b26a79cba15",
  "src-tauri/src/extensions/broker/harness_selection/host_context": "a01325287c1164ceca8ab3f3eda4792621292ea6",
  "packages/plugin-api": "f29f752f59125b926363b7a56e908e78fc7411dc",
  "packages/plugin-cli": "dd911aba2579a85c223747cc69547b3de017db2d",
  "packages/plugin-sdk/harness-trust.mjs": "d25b76d203cd685f8ef4fc40fc37e545e22f348f",
  "packages/plugin-sdk/harness-release.mjs": "b91fafd85b0e84e51ca5ba2a5bf07a03d7d9a358",
  "packages/plugin-sdk/harness-release-cli.mjs": "865b46ababe05ccee002aa09bfb3e6606cc0530c",
  "packages/plugin-sdk/harness-reference.mjs": "516352c3175d6e2c8d5f90e4a310c36a05b053e0",
  "packages/plugin-sdk/harness-reference.py": "2622004b986d89ef2a3e823c4ae6370da9bae030",
  "packages/plugin-sdk/harness-reference.fixture.json": "5d2644099fb3969f8d8933083ae66953fa653e64",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "scripts/plugin-companion-context-dossier-scope.mjs": "d2b8b6ce44e3a85a16d46b26af6132bab4d91712",
  "scripts/plugin-companion-context-dossier-scope.test.mjs": "1edea77bbd0b7358d13bc129467316597471ab4d",
  "scripts/plugin-native-companion-fixture-scope.mjs": "fe972636d132843273a599789e6245b08e3c35e7",
  "scripts/plugin-native-companion-sealed.py": "65b14c0df9a10d11a8f1f9fd3dddbdea09522d9d",
  "src/features/extensions/LocalCompanionContextPanel.tsx": "c747ef2e5000d3c55cea4cc73318974418516477"
};
export const SDK_ROSTER=[
  "CLI fails closed on extra files, malformed config, capability escalation, changed byte artifacts and signature mismatch",
  "GitHub default branch and pinned directory yield identical exact SHA256 package lock",
  "GitHub exact tree modes, path and blobs, no metadata-supplied URI followed",
  "GitHub release immutable asset ID plus SHA256, not unverified tag or guessed signature",
  "LF decoder handles byte fragments, CRLF and Unicode separators; duplicate/oversize/truncation/invalid UTF8 denied",
  "actual Python and JS SDK independent encoders agree byte-for-byte on the exact shared transcript",
  "actual fixed subprocess denies foreign session, queued prompt, retry, late events, wrong abort and foreign queued work",
  "actual fixed subprocess negotiates exact synthetic session, stream, queue-clear, abort, recheck and terminal",
  "actual fixed subprocess reports completed versus provider-shaped failed without cancellation or fake usage",
  "actual isolated Python reference emits and verifies exact negotiated trace, all unsupported operations remain unavailable",
  "actual local reference artifact bytes, real subprocess transcript and three external signatures through CLI prepare/verify across providers",
  "all 60 independently valid Ed25519 signatures over forbidden body policy deny",
  "all terminal outcomes distinct, revocation is disconnected not completed/cancelled",
  "all three provider names preserve exact version but never imply actual provider support",
  "both committed example directories pass the actual CLI",
  "builder role cannot reuse provider or publisher identity/key, detached provenance never grants authority",
  "compatible exact, caret incl zero-major and bounded pair; no wildcard or prerelease manifest",
  "complete capability roster, closed unsupported declarations and no implicit capabilities",
  "credential-free bounded transport rejects redirects except exact allowlisted asset host",
  "currently expired correctly signed dual metadata cannot prepare a release request",
  "descriptor byte or docs changes and foreign provider/context cannot retain binding",
  "detached artifacts never enter a package whose digest is being signed",
  "documentation files inert and no live status claim in dashboard",
  "duplicate metadata keys and arbitrary redirect allowlists fail closed",
  "event output copies and exact payloads; malformed, oversized, stale or unsupported events consume no sequence",
  "exact identity and handshake, each foreign session field, run and transport denied",
  "foreign/stale response, busy or queued session, duplicate start and unverified events permanently disconnect",
  "immutable offline exact comparison, no review capability, no mutable branch or extra context",
  "independent 18 signed provider/package pairs bind exact inert package and remain authority-free",
  "manifest text is bounded, strict JSON duplicate (including escaped keys), no invalid Unicode",
  "mismatched artifact/source/recipe/dual profile or forged expanded claims never retain signature consistency",
  "no unimplemented commands pretend to install, run, sign or publish",
  "npm exact dist-tag pin, SHA512, same Core-compatible digest; scripts remain inert",
  "npm integrity mismatch, registry host confusion and manifest mismatch fail closed",
  "prompt response and low-level agent_end are nonterminal; abort acknowledgment plus settled still require same idle session",
  "provider profile can prepare a narrower descriptor without authorizing the old package binding",
  "real Ed25519 third role signed dossier binds dual artifact, exact executable/source/recipe and synthetic proof across provider families",
  "real source resolver accepts exact inert v2 descriptor across GitHub/npm, never enables it",
  "recognized requested permissions are metadata only and block preview enabling",
  "request/draft identity, cancellation acknowledgment remains working until exact terminal event",
  "reverse JS-generated exact transcript accepted by actual Python decoder; foreign, stale, malformed, duplicate, truncated, bool, extra rejected",
  "root symlink and nested symlink, JS entries, executable files, malformed UTF8 refused",
  "runtime and executable/DOM action injection rejected, never execute prompt",
  "separate signer roles, byte pins, signatures and epochs are not interchangeable",
  "single-link regular inputs only, no symlink/hardlink path substitution",
  "source grammar rejects host, userinfo, traversal, range/slash ambiguity, arbitrary URLs",
  "strict ZIP validates stored and deflate, rejects links, scripts, traversal, duplicate paths and byte tampering",
  "strict publisher identity, stable versions, Unicode byte lengths, no controls",
  "tar rejects links, traversal, duplicate case-folded, exec, invalid checksum and excess data",
  "template init creates only an inert manifest and refuses overwrite",
  "version and source pinned exactly; synthetic capability subset copied; all other contexts denied",
  "versioned inert Harness descriptor validates through actual CLI without enable eligibility"
];
export const COMPONENT_ROSTER={
  "actions-panel-filters.test.tsx": [
    "chips Clear filters in the chips row lands on the funnel",
    "chips an 80-character branch keeps its full value in the remove name",
    "chips names each chip's remove button and groups the row",
    "chips removing the first of three chips lands on the next chip's remove",
    "chips removing the last chip lands on the previous chip's remove",
    "chips removing the only chip lands on the funnel",
    "chips the empty arm's Clear filters lands on the funnel",
    "count line and paging GitLab under a status facet shows no total",
    "count line and paging a GitHub status facet past the window reads 1,000+",
    "count line and paging a placeholder holding no rows shows skeletons under the busy region",
    "count line and paging a workflow-only filter shows the real total",
    "count line and paging holds Load more and marks the list busy while the rows are a placeholder",
    "facets reach the run read Enter on a checked row toggles its facet off, the row keeping the highlight",
    "facets reach the run read This branch on main sends { branch: 'main' } and renders no chip",
    "facets reach the run read a branch picked by name sends it and leaves This branch unpressed",
    "facets reach the run read a detached HEAD under a pressed This branch sends no branch",
    "facets reach the run read picking Status Failed calls the hook with { status: 'failure' }",
    "facets reach the run read pressing a checked Status row clears its facet and keeps the popover open",
    "free entry a branch past 200 bytes is still offered; only the actor is capped",
    "free entry a branch starting with a hyphen is refused, an actor is not",
    "free entry a branch with a space is refused by reason, with no free row",
    "free entry a valid branch is offered as a free row",
    "free entry an actor over 200 bytes is refused as too long",
    "free entry an actor with a space gets the same reason",
    "palette Clear filters is live only while a facet is set",
    "palette Filter runs… opens the popover through the keyboard-activation click",
    "palette another provider's link action is not live",
    "palette registers the filter and link actions palette-only",
    "providers Bitbucket: loaded actors by uuid, no free actor, four fixed events",
    "providers GitHub: all five groups",
    "providers GitLab: no Workflow group, a note naming GitLab, free-entry actors only",
    "providers a search matching no loaded row names the provider's noun",
    "providers an unknown provider holds the funnel with its reason",
    "review fold-in GitLab says pipelines when no pipeline matches",
    "review fold-in This branch on a detached HEAD reads as no filter",
    "review fold-in a read the filters made fail offers Clear filters beside Refresh",
    "review fold-in a second settle to the same text is announced afresh",
    "review fold-in an offline facet change keeps the list notice outside the busy region",
    "review fold-in each repo keeps its own facets across a switch",
    "review fold-in returning to a repo before its branch is read announces nothing",
    "status labels GitHub statuses read through statusLabel, with requested and pending named",
    "status labels the popover's Status rows use those labels",
    "the facet announcement a failed read replaces the last count with the failure",
    "the facet announcement a repo switch with facets set announces nothing and derives empty facets",
    "the facet announcement announces the settled total once, never on a poll",
    "the facet announcement localizes a large total",
    "the facet announcement says 1 pipeline in the singular on GitLab",
    "the facet announcement says 1 run in the singular",
    "the facet announcement says 40+ on GitLab, where no total is reported",
    "the facet announcement says no runs match when the filters leave nothing"
  ],
  "actions-panel-manage.test.tsx": [
    "Manage menu Bitbucket: two rows under Open on Bitbucket",
    "Manage menu GitHub: six provider-named link-outs, Runners marked for admins",
    "Manage menu GitLab: four rows under Open on GitLab",
    "Manage menu a row opens the repo's page on the forge",
    "Manage menu an unknown provider renders no Manage trigger",
    "Manage menu the Run button keeps its name for when its label hides",
    "Manage menu the palette opens a link of the detected provider only"
  ],
  "actions-panel-workflows.test.tsx": [
    "Workflows section 0 workflows: the count is named and only All workflows lists",
    "Workflows section 1 workflow lists after All workflows",
    "Workflows section 100 workflows offer Show all (100)",
    "Workflows section 7 workflows: six by name, disabled last behind Show all (7)",
    "Workflows section GitLab shows no Workflows section",
    "Workflows section a never-loaded facet-free read leaves every row unloaded",
    "Workflows section a pending read names no count",
    "Workflows section arrows move focus only; Enter drills in and stays put; Home/End jump",
    "Workflows section collapses from its header and from the palette, counting while collapsed",
    "Workflows section each row names its latest facet-free run, or that none is loaded",
    "Workflows section fold-in a clipped workflow name gets its full name as a title",
    "Workflows section fold-in a palette collapse over a focused row lands on the header",
    "Workflows section fold-in a workflow drill-in keeps the facet-free read live; no facet leaves it off",
    "Workflows section fold-in in the palette's order (dispatch while open, restore on unmount) a collapse from the focused header keeps the same header and lands on it",
    "Workflows section fold-in in the palette's order (dispatch while open, restore on unmount) a expand from the focused header keeps the same header and lands on it",
    "Workflows section fold-in in the palette's order (dispatch while open, restore on unmount) a palette opened from outside the rows keeps its own restore",
    "Workflows section fold-in in the palette's order (dispatch while open, restore on unmount) a restore landing elsewhere moves on to the header",
    "Workflows section fold-in in the palette's order (dispatch while open, restore on unmount) a restore with nowhere to go lands on the header",
    "Workflows section under a Status facet every row reads the dash"
  ],
  "actions-wire.test.ts": [
    "buildDispatch sends an input named __proto__ as its own key, typed or free",
    "forgeCiRunPage payload sends null filters when none are given",
    "forgeCiRunPage payload sends the normalized facets under their camelCase wire names",
    "isDispatchInputsError matches a gh error carrying the inputs-rejected lead",
    "isDispatchInputsError rejects a gh error with a non-string message",
    "isDispatchInputsError rejects a non-gh kind with the lead",
    "isDispatchInputsError rejects a plain Error",
    "isDispatchInputsError rejects a string",
    "isDispatchInputsError rejects null",
    "isDispatchInputsError rejects the no-trigger gh message",
    "normalizeRunFilters drops blank and non-positive facets and trims the rest",
    "normalizeRunFilters gives deep-equal results in a fixed key order for equal inputs",
    "normalizeRunFilters keeps a positive safe-integer workflow id and the other facets",
    "useWorkflowRunPages a Load more in flight when its facet is left never lands its page on a single-page entry either",
    "useWorkflowRunPages a Load more in flight when its facet is left never lands its page over the trim, and a return refetches page 1",
    "useWorkflowRunPages keys on the normalized facets and sends them as the filters argument",
    "useWorkflowRunPages leaves a departed single-page entry alone",
    "useWorkflowRunPages never cancels a departed first-page read, so another observer's rows land",
    "useWorkflowRunPages poll interval keeps a slow poll under a status facet with no active row",
    "useWorkflowRunPages poll interval keeps the ladder's faster tick under a status facet with active rows",
    "useWorkflowRunPages poll interval stops on an errored read even under a status facet",
    "useWorkflowRunPages poll interval stops with no active row and no status facet",
    "useWorkflowRunPages serves the previous rows across a facet change, never across repos",
    "useWorkflowRunPages trims a departed multi-page entry to page 1 and marks it stale without refetching"
  ],
  "branch-ci-badge.test.tsx": [
    "branch CI status tooltip shows completed with failure (Failed) on pointer hover",
    "branch CI status tooltip shows in_progress with  (In progress) on keyboard focus"
  ],
  "ci-provider-adapter.test.tsx": [
    "host CI read contributions does not read GitHub workflows or facet-free glyphs on bitbucket",
    "host CI read contributions does not read GitHub workflows or facet-free glyphs on gitlab",
    "host CI read contributions gates hidden and unavailable list reads, preserves GitHub facets, base glyphs and exact page cache",
    "host CI read contributions keeps exact selected run/job IDs, expansion-only logs, separate Bitbucket log refs and retained error",
    "host CI read contributions preserves unresolved/off-remote branch badge gating and notifier-vs-latest query identity",
    "host CI read contributions resolves fixed immutable providers and positively ready capability only"
  ],
  "code-todos-adapter.test.tsx": [
    "host Code TODO contribution keeps failed excerpt actions reachable, retries both exact reads, and exposes stale-line rescan only in the owner checkout",
    "host Code TODO contribution keeps the exact marker/checkout/cap cache key and refuses inactive or empty explicit scans",
    "host Code TODO contribution reads exact selected worktree blame, keeps cached attribution on refresh failure, and invalidates only this checkout scan",
    "host Code TODO contribution registers a fixed read-only built-in and canonical supported markers, not a guest provider",
    "host Code TODO contribution renders real rows, retains exact selection, filter and collapse, and retries retained scan failures",
    "host Code TODO contribution renders the tracked excerpt and falls back to exact working file only for unresolved blame, without changing draft actions"
  ]
};
const eq=(a,b,code)=>{if(a!==b)throw Error("next-surface-scope:"+code);};
const sorted=a=>JSON.stringify([...a].sort());
const sha=/^[a-f0-9]{40}$/;
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  eq(sha.test(o.head)&&sha.test(o.tree),true,"source-hash");eq(o.head,e.GITHUB_SHA,"source-sha");eq(o.parent,PARENT,"direct-parent");eq(o.parentTree,PARENT_TREE,"parent-tree");eq(o.dirty,"","tracked-clean");
  const paths=[...Object.keys(PINNED_ENTRIES),...GUARDS];
  eq(sorted(o.paths),sorted(paths),"exact-changed-paths");
  for(const [p,v] of Object.entries(PINNED_ENTRIES))eq(o.entries[p],v,"pinned-entry:"+p);
  for(const p of GUARDS)eq(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,true,"guard-mode");
  for(const [p,v] of Object.entries(UNCHANGED))eq(o.unchanged[p],v,"unchanged:"+p);
  eq(o.unchanged["src-tauri"],PRIOR_NATIVE.nativeTree,"exact-prior-native-tree");
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,base:PARENT,baseTree:PARENT_TREE,sourceOnlyTree:SOURCE_ONLY_TREE,changedPaths:paths.sort(),pinnedEntries:PINNED_ENTRIES,
    nativeSourceBytesUnchangedFromPrior:true,priorNativeEvidenceSourceSubset:PRIOR_NATIVE,priorProofReusedAsCurrent:false,freshNativeTests:0,nativeBuilds:0,
    sdkCliTests:52,componentTests:114,componentSuiteCount:7,syntheticPiReferenceDemos:3,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,productionAuthority:false,packageBuild:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries([...Object.keys(PINNED_ENTRIES),...GUARDS].map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateFrontend(sdk,component){
  const row=sdk.replaceAll("\r","").split("\n");
  eq(sorted(row.filter(l=>l.startsWith("✔ ")).map(l=>l.replace(/^✔ /,"").replace(/ \([0-9.]+ms\)$/,""))),sorted(SDK_ROSTER),"sdk-cli-roster");
  for(const marker of ["ℹ tests 52","ℹ pass 52","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"])eq(row.filter(l=>l===marker).length,1,"sdk-summary:"+marker);
  for(const [k,v] of Object.entries({success:true,numTotalTests:114,numPassedTests:114,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(component[k],v,"component-summary:"+k);
  eq(component.testResults.length,7,"component-files");
  const seen=[];
  for(const file of component.testResults){
    const name=file.name.replaceAll("\\","/").split("/").pop();seen.push(name);
    eq(file.status,"passed","component-file-status");eq(Object.hasOwn(COMPONENT_ROSTER,name),true,"component-file-name");
    eq(file.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),true,"component-assertions");
    eq(sorted(file.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[name]),"component-roster");
  }
  eq(sorted(seen),sorted(Object.keys(COMPONENT_ROSTER)),"component-exact-files");
  return {sdkCliTests:52,componentTests:114,componentSuites:7,componentSyntheticTransport:true,actualBrowserE2E:0,freshNativeTests:0,providerExecution:false,productionAuthority:false};
}
const ref={adapterId:"fixture.pi",connectionId:"synthetic-connection",accountId:"synthetic-account",repoId:"synthetic-repo",worktreeId:"synthetic-worktree",generation:"synthetic-generation",sessionId:"synthetic-pi-session"};
const caps=["subscribeEvents","sendMessage","cancelRun"];
const allCaps=["discoverExternalSessions","startSession","openExistingSession","readExistingSession","reconnectSession","subscribeEvents","editActivity","sendMessage","steerActiveRun","queueFollowUp","cancelRun","review","skills","usage","subAgentUsage"];
const frameKeys=["type",...Object.keys(ref),"runId"];
function exactKeys(o,keys,label){eq(o&&typeof o==="object"&&!Array.isArray(o)&&sorted(Object.keys(o))===sorted(keys),true,label);}
function event(f,seq,kind,payload){exactKeys(f,[...frameKeys,"eventId","seq","observedAt","kind","payload"],"pi-event-keys");eq(f.type,"event","pi-event-type");eq(f.seq,seq,"pi-seq");eq(f.eventId,"reference-"+seq,"pi-event-id");eq(f.observedAt,"2026-01-01T00:00:00.00"+seq+"Z","pi-observed");eq(f.kind,kind,"pi-kind");eq(JSON.stringify(f.payload),JSON.stringify(payload),"pi-payload");}
function receipt(f,id,operation,state){exactKeys(f,[...frameKeys,"requestId","operation","state"],"pi-receipt-keys");eq(f.type,"receipt","pi-receipt-type");eq(f.requestId,id,"pi-request");eq(f.operation,operation,"pi-operation");eq(f.state,state,"pi-receipt-state");}
export function validatePiDemo(rows){
  eq(Array.isArray(rows)&&rows.length===3,true,"pi-demos");
  for(let i=0;i<3;i++){
    const r=rows[i],cancel=i===0,terminal=["cancelled","completed","failed"][i];
    exactKeys(r,["scope","piProtocolVersion","piProtocolCommit","syntheticSubprocess","providerInteropVerified","nativeAuthority","releaseEligible","childExit","commands","frames","terminal","capabilities"],"pi-demo-keys");
    for(const [k,v]of Object.entries({scope:"synthetic-pi-rpc-fixture-v1",piProtocolVersion:"1.12.0",piProtocolCommit:"145f6b3a1f9239e82e587ad60a17290227ae1b55",syntheticSubprocess:true,providerInteropVerified:false,nativeAuthority:false,releaseEligible:false,childExit:0,terminal}))eq(r[k],v,"pi:"+k);
    eq(JSON.stringify(r.commands),JSON.stringify(cancel?["get_state","prompt","clear_queue","abort","get_state"]:["get_state","prompt","get_state"]),"pi-command-roster");
    exactKeys(r.capabilities,allCaps,"pi-cap-roster");for(const c of allCaps)eq(r.capabilities[c],caps.includes(c)?"synthetic-reference-only":"unsupported","pi-cap:"+c);
    eq(r.frames.length,cancel?6:5,"pi-frame-count");
    const h=r.frames[0];exactKeys(h,["type","protocolVersion","transportId","scope","capabilities"],"pi-hello");eq(h.type,"hello","pi-hello-type");eq(h.protocolVersion,1,"pi-core-protocol");eq(h.transportId,"synthetic-transport","pi-transport");eq(JSON.stringify(h.capabilities),JSON.stringify(caps),"pi-hello-cap");const {sessionId,...scope}=ref;eq(JSON.stringify(h.scope),JSON.stringify(scope),"pi-scope");
    for(const f of r.frames.slice(1)){for(const [k,v]of Object.entries(ref))eq(f[k],v,"pi-ref:"+k);eq(f.runId,"synthetic-run","pi-run");}
    event(r.frames[1],1,"run.started",{});receipt(r.frames[2],"pi-fixture-2","sendMessage","started");event(r.frames[3],2,"message.delta",{text:"Synthetic 你好 \u2028second line"});
    if(cancel)receipt(r.frames[4],"cancel-pi-fixture-2","cancelRun","handled");
    event(r.frames.at(-1),3,"run.ended",{state:terminal});
  }
  return {actualSyntheticReferenceProcessDemos:3,realPiRuntime:false,providerExecution:false,nativeAuthority:false,releaseEligible:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
