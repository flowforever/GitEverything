// Exact My Work static dashboard mixed scope; fresh native and SDK/CLI tests, historical proof separate.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
export const PARENT="13bedd07b5dfa2904723c43c7471a360d889797e";
export const PARENT_TREE="24bb55baa463a866eca68f39ace03a26344b1458";
export const SOURCE_ONLY_TREE="db35eeecd14c66c0eb83272e6b8566156207dd64";
export const MODE="mywork-dashboard-mixed";
export const GUARDS=["scripts/plugin-mywork-dashboard-scope.mjs","scripts/plugin-mywork-dashboard-scope.test.mjs"];
export const PRIOR_SDK=Object.freeze({runId:52235429961,sourceSha:"9790d842a57269059e96163ad6cd4151ac943046",sourceTree:"2c2d7722661abbdfbb31f5d046970376fd15cdf4",sdkTree:"ce9747f7122aaa2d2c233c5bd60d1a735f114568",cliTree:"dd911aba2579a85c223747cc69547b3de017db2d",resultJob:161533805208,jobId:161532683781,artifactId:18026091534,sha256:"6b9836d6ccfdb18219dd3b8428c763690d263cd9acf648b7f72fc5882ee6d2a7",sdkCliPassed:52,componentPassed:114,syntheticPiDemos:3});
export const PRIOR_NATIVE=Object.freeze({runId:52228887378,sourceSha:"d53e41eec11f5bf8c4e94de082019c875d713cd4",sourceTree:"cfd13e4842c8227976d1a3b320d182de91eb4282",nativeTree:"5bd524d46b242c376a65ea890911bbb48324ae59",resultJob:161516741667,
  lanes:[{platform:"linux",jobId:161512017940,artifactId:18024051242,sha256:"1f6e619d70b52b3aeeea57f50dd8c02d1e50ec2ae05474c09f5fe93203bb27fa",passed:5},{platform:"windows",jobId:161512017873,artifactId:18023916772,sha256:"c12775e487dc55663ed21dc4c1dc4cf6d19184a87f7979d94b656a63695a734c",passed:5},{platform:"macos-intel",jobId:161512017837,artifactId:18024365782,sha256:"9c259063d45e35ce09db566c6e77ecbebe7c1e6be6267c907ca85664edf680fd",passed:5}]});
export const PRIOR_RESEARCH_JIRA=Object.freeze({runId:52237241833,sourceSha:"2449a5082622b74ee2fda46b511cfac732daa0d5",sourceTree:"3a2ff41ad4f5f0f6b65e6ffbdc2efe15b48d0f62",resultJob:161539691193,jobId:161538519558,artifactId:18026427149,sha256:"7ccd3e8206f56ce4884aaa87a3fac6fa7fd8c2d6ed3dcbf55962657ba324b622",researchPassed:16,jiraPassed:15});
export const PRIOR_DESKTOP_MYWORK=Object.freeze({runId:52238803001,sourceSha:"c9e202a067115615d18899a25636010fb34aeaca",sourceTree:"63e89e3fe7b17c5e7b198de9da7692b440b6d746",resultJob:161544428904,jobId:161543452356,artifactId:18027327288,sha256:"4530a52432a3e6492da21bd355d0d3f07b90f3a6d3085e219b11dc61b64af712",desktopLauncherPassed:71,myWorkPassed:46});
export const PRIOR_APPEARANCE_FORGE_COMPANION=Object.freeze({runId:52241043806,sourceSha:"58f17d486c6ca9441be8c997943b96cdc544fcb2",sourceTree:"d3a76f7d0df1afec77f91838f2e0e71183cbbe4a",jobId:161550549128,resultJob:161552010774,artifactId:18028257554,sha256:"cdd93401032e6dea035cb1df7ed372c71d119f0e21826b207f0e847501ebe5b7",componentPassed:190,settingsSchemaPassed:23,ipcStaticRegistered:738,ipcStaticInvoked:738});
export const PRIOR_LIFECYCLE=Object.freeze({runId:52243238833,sourceSha:"6b3821e27607325e3355232bc2471ddfca842dc5",sourceTree:"b12f432de8edcbdea2304c2a457226dfcbdc2079",nativeTree:"3071df20f4ee6f6db1d81e9c9e54dbba81816852",resultJob:161564438828,frontend:{jobId:161557535537,artifactId:18029525595,sha256:"e20295e6dc2d4d15be7a2765eb57b71587f730fc9cd2884cad6449821794fd27",passed:40},lanes:[{platform:"linux",jobId:161557535668,artifactId:18030070230,sha256:"b228fc8a8a94a7dfc673cf4d79dc3fa2bd9ee4594f958c74e1e5566d9e8a9c2b",passed:32},{platform:"windows",jobId:161557535723,artifactId:18027749286,sha256:"7e4ea5991c0a37bc43dfa8a715bdc28b173cb869a229873352ba42413b919733",passed:30},{platform:"macos-intel",jobId:161557535721,artifactId:18028989260,sha256:"7575fbe7971f06376d62d851174232a5abcd32edc9c4500becb513fa9b275701",passed:32}]});
export const PRIOR_PROVENANCE=Object.freeze({runId:52247450814,sourceSha:"4f62efa0680a4eb49358ad4f828b8e5516d3272a",sourceTree:"4713a8d50b4dfc68fa5e9f5b2962d0c2c62451d1",resultJob:161572096816,jobId:161570888500,artifactId:18029209516,sha256:"a24340aadb94bba5e63a46c5a4bedd226945a8cf14424d621b3883de1c0ac543",componentPassed:52});
export const PRIOR_PALETTE=Object.freeze({runId:52251014801,sourceSha:PARENT,sourceTree:PARENT_TREE,resultJob:161583251774,jobId:161582222392,artifactId:18031352633,sha256:"616cd115b775ab65945c74608f76380fa076434b131dfa8acb4e751f594e7884",componentPassed:67,hotkeyPassed:6});
export const PINNED_ENTRIES={
  "examples/plugins/README.md": "100644 blob 09b01a1057701bbbe25e239c08a58eb6c8b86e31\texamples/plugins/README.md",
  "examples/plugins/mywork-dashboard/README.md": "100644 blob 46e52aa760e94b51ffdf8621e82c28c4d315d662\texamples/plugins/mywork-dashboard/README.md",
  "examples/plugins/mywork-dashboard/manifest.json": "100644 blob e47e660439cfaa1b811addfaebc7dccd5ee40607\texamples/plugins/mywork-dashboard/manifest.json",
  "packages/plugin-api/README.md": "100644 blob 15b6c6bc24001eb1b2ffcaaa53ffebe1bd8474bb\tpackages/plugin-api/README.md",
  "packages/plugin-api/index.d.mts": "100644 blob 9887249cdffc113b19d98746e4cb4503dc62572e\tpackages/plugin-api/index.d.mts",
  "packages/plugin-api/manifest.schema.json": "100644 blob 1b1f86c66c55aac4e213c6561e4e911559e36c59\tpackages/plugin-api/manifest.schema.json",
  "packages/plugin-cli/README.md": "100644 blob 41a92e6da9a6d6f769632f2fd44c62cee6f30466\tpackages/plugin-cli/README.md",
  "packages/plugin-cli/cli.mjs": "100755 blob e073bc9b2fdf5968772f9cf0d2ec286c36c969b3\tpackages/plugin-cli/cli.mjs",
  "packages/plugin-cli/cli.test.mjs": "100644 blob fa4f0c17fe43ad75195db737922b2048c966725a\tpackages/plugin-cli/cli.test.mjs",
  "packages/plugin-cli/templates.mjs": "100644 blob 20e752dac8b86d5fa934c589fbfa0a4dc905a3bc\tpackages/plugin-cli/templates.mjs",
  "src-tauri/src/extensions/manifest.rs": "100644 blob b1110e9d68897d2d26d223653f8e018ffb84fccd\tsrc-tauri/src/extensions/manifest.rs",
  "src-tauri/src/extensions/registry.rs": "100644 blob a347d08d9fe6665957f7ce0a01ebe71c238555c8\tsrc-tauri/src/extensions/registry.rs",
  "src/features/extensions/ExtensionDashboardPanel.tsx": "100644 blob 766ce4ac465f39b8488baa5b47d922b119d526bf\tsrc/features/extensions/ExtensionDashboardPanel.tsx",
  "src/features/extensions/ExtensionsSection.tsx": "100644 blob 93bffd81e183d6cf150417f5b38c0ca446ad6094\tsrc/features/extensions/ExtensionsSection.tsx",
  "src/features/extensions/api.ts": "100644 blob d89999ad37ec4be78699614332be1a1463fb5c2d\tsrc/features/extensions/api.ts",
  "src/features/extensions/registry.ts": "100644 blob a0f83e59ca83ba579351cfe2c3123a03a74fce42\tsrc/features/extensions/registry.ts",
  "src/features/mywork/MyWorkScreen.tsx": "100644 blob eaf156a8f42f0afecb4f241b39a4e79893f05269\tsrc/features/mywork/MyWorkScreen.tsx",
  "src/lib/i18n/zh-CN.ts": "100644 blob b17372b936710dcd78e8d8854b03dab80b11b337\tsrc/lib/i18n/zh-CN.ts",
  "src/test/extension-contribution-host.test.tsx": "100644 blob 85eb954932c7c3db0e3cc699e1de9e71ab8588c4\tsrc/test/extension-contribution-host.test.tsx",
  "src/test/extensions-settings.test.tsx": "100644 blob 4fe5c0666d935e5c5ac0da7a7df6ec2a8dbe15e1\tsrc/test/extensions-settings.test.tsx",
  "src/test/mywork-github-pagination.test.tsx": "100644 blob 0649dcd8a4b9f1d7647e6ff2ad4e57cc77abf9a1\tsrc/test/mywork-github-pagination.test.tsx",
  "src/test/myworks-home.test.tsx": "100644 blob bedbeca6c8154bd8f653501e3b5d7d406ffc1a49\tsrc/test/myworks-home.test.tsx",
  ".github/workflows/e2e-regression.yml": "100644 blob 5debf61c876cca29b0972c63109a395e742a1de0\t.github/workflows/e2e-regression.yml"
};
export const UNCHANGED={
  "src-tauri/Cargo.toml": "7de104ddd7931bacb7498cfa389fe3c99333a016",
  "src-tauri/Cargo.lock": "430fdd83159ea46a392586d8dc3e7900ea2e3b9e",
  "src-tauri/build.rs": "bd3821cd615a7247385e6ccea5f47a5597027915",
  "src-tauri/src/lib.rs": "9beab58309e7ff7adac4e3f007a050d60390dbf9",
  "src-tauri/src/extensions/broker": "ae51c4ab8643033aaf71a2006798b612000c6e6f",
  "src-tauri/src/extensions/acquisition": "b9f042e15fa4e81c8f6b516f50f9f7cc014b073e",
  "src-tauri/src/extensions/mod.rs": "e143156a6ac143019248e3c7a632b90054fd1e09",
  "src-tauri/src/extensions/package.rs": "ee15e3c31e762541f03f6d7df0f34a02369923c6",
  "src-tauri/src/extensions/source_ipc.rs": "e0b6a73d65a8603bd71b6071da9444cd3a9b764f",
  "src-tauri/src/agent.rs": "2b49cd328042190a843f5c91e3a51eeac11997ba",
  "packages/plugin-api/index.mjs": "87fda3789a21d0f6f8b7f398c6eab0adfee345aa",
  "packages/plugin-sdk": "ce9747f7122aaa2d2c233c5bd60d1a735f114568",
  "pnpm-lock.yaml": "e1cc6d5edaa8edf4213e0ef74902661a6edfd0a7",
  "package.json": "d33fbcaa2fde1ab51fd11a389be8bced564c9bf2",
  "browser-extension": "f8d330cc0e6d5b1915e01ad573487cd28a7e826e",
  "plugin-host": "386705869b77915fc1f83554c2b70c4b3bee9d6c",
  "scripts/plugin-declarative-lifecycle-scope.mjs": "ae597ae9a213982460881fc0cc94bcb640f943d8",
  "scripts/plugin-declarative-provenance-scope.mjs": "55ef67cf86a31944ce69dcbdef8a5668648a58db",
  "scripts/plugin-dashboard-palette-scope.mjs": "21e3fda3f45d51e540f793c0330d7886983b5b45",
  "scripts/plugin-dashboard-palette-scope.test.mjs": "6a79536b2ae51bdb1b3077aea1c1475cab7f8056",
  "scripts/check-dead-surface.mjs": "7e159650981731a14255828a8cfcf471a148c70a",
  "src/features/extensions/dashboard-palette.ts": "abb283e39010b9955b3124a4c4ef707db5fc05c7",
  "src/features/repository/RepositoryView.tsx": "c2446d0fde0a7222bdf0c5d043ddb1d1a2746f99",
  "src/features/shortcuts/CommandPalette.tsx": "2b4225d79a010326f982bf36e91a0c37f344888e"
};
export const NATIVE_SOURCE_TREE="d923de6758b62b067f523bb5fc73f38f10c472d0";
export const API_SOURCE_TREE="4479a6b08e344d9aa2b606048df1d7bcf61a399c";
export const CLI_SOURCE_TREE="822109fe9f41d3335f9cf0bb6343766c6ed3f7dc";
export const COMPONENT_ROSTER={
  "extension-contribution-host.test.tsx": [
    "declarative extension host distinguishes local and remote snapshots with identical package bytes by immutable source identity",
    "declarative extension host does not retain a selected repository dashboard across a same-package origin replacement",
    "declarative extension host invalidates the host registry on a Core change event and removes contributions",
    "declarative extension host loads an editable profile without running, then revalidates exact digest before an explicit user run",
    "declarative extension host mounts an enabled remote contribution only with matching immutable source lock and no permissions",
    "declarative extension host mounts only enabled valid declarative zero-permission contributions, keyed by immutable identity",
    "declarative extension host partitions exact My Work and repository slots and never mounts the other slot even with mixed host input",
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
    "Extensions Settings native transport contract previews the exact My Work dashboard slot distinctly from the repository slot without installing or granting",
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
    "GitLab work home seeds an MR clone and uses GitLab authentication before continuing to detail",
    "declarative My Work static dashboard host does not mount repo-only, ungranted, disabled, or inactive contributions in My Work",
    "declarative My Work static dashboard host hides static content during native verification, removes it on revocation and requires a new explicit open",
    "declarative My Work static dashboard host opens a static guide alongside unchanged work queues and filters (vertical=false)",
    "declarative My Work static dashboard host opens a static guide alongside unchanged work queues and filters (vertical=true)"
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
  ]
};
export const SDK_ROSTER=[
  "all committed declarative example directories pass the actual CLI",
  "template init creates only an inert manifest and refuses overwrite",
  "no unimplemented commands pretend to install, run, sign or publish",
  "root symlink and nested symlink, JS entries, executable files, malformed UTF8 refused",
  "manifest text is bounded, strict JSON duplicate (including escaped keys), no invalid Unicode",
  "strict publisher identity, stable versions, Unicode byte lengths, no controls",
  "compatible exact, caret incl zero-major and bounded pair; no wildcard or prerelease manifest",
  "recognized requested permissions are metadata only and block preview enabling",
  "runtime and executable/DOM action injection rejected, never execute prompt",
  "documentation files inert and no live status claim in dashboard",
  "versioned inert Harness descriptor validates through actual CLI without enable eligibility",
  "My Work dashboard template and exact contribution slot stay inert",
  "actual Python and JS SDK independent encoders agree byte-for-byte on the exact shared transcript",
  "reverse JS-generated exact transcript accepted by actual Python decoder; foreign, stale, malformed, duplicate, truncated, bool, extra rejected",
  "complete capability roster, closed unsupported declarations and no implicit capabilities",
  "exact identity and handshake, each foreign session field, run and transport denied",
  "event output copies and exact payloads; malformed, oversized, stale or unsupported events consume no sequence",
  "request/draft identity, cancellation acknowledgment remains working until exact terminal event",
  "all terminal outcomes distinct, revocation is disconnected not completed/cancelled",
  "immutable offline exact comparison, no review capability, no mutable branch or extra context",
  "actual local reference artifact bytes, real subprocess transcript and three external signatures through CLI prepare/verify across providers",
  "CLI fails closed on extra files, malformed config, capability escalation, changed byte artifacts and signature mismatch",
  "single-link regular inputs only, no symlink/hardlink path substitution",
  "currently expired correctly signed dual metadata cannot prepare a release request",
  "actual isolated Python reference emits and verifies exact negotiated trace, all unsupported operations remain unavailable",
  "all three provider names preserve exact version but never imply actual provider support",
  "real Ed25519 third role signed dossier binds dual artifact, exact executable/source/recipe and synthetic proof across provider families",
  "mismatched artifact/source/recipe/dual profile or forged expanded claims never retain signature consistency",
  "builder role cannot reuse provider or publisher identity/key, detached provenance never grants authority",
  "independent 18 signed provider/package pairs bind exact inert package and remain authority-free",
  "all 60 independently valid Ed25519 signatures over forbidden body policy deny",
  "separate signer roles, byte pins, signatures and epochs are not interchangeable",
  "descriptor byte or docs changes and foreign provider/context cannot retain binding",
  "detached artifacts never enter a package whose digest is being signed",
  "provider profile can prepare a narrower descriptor without authorizing the old package binding",
  "actual fixed subprocess negotiates exact synthetic session, stream, queue-clear, abort, recheck and terminal",
  "actual fixed subprocess reports completed versus provider-shaped failed without cancellation or fake usage",
  "actual fixed subprocess denies foreign session, queued prompt, retry, late events, wrong abort and foreign queued work",
  "version and source pinned exactly; synthetic capability subset copied; all other contexts denied",
  "prompt response and low-level agent_end are nonterminal; abort acknowledgment plus settled still require same idle session",
  "foreign/stale response, busy or queued session, duplicate start and unverified events permanently disconnect",
  "LF decoder handles byte fragments, CRLF and Unicode separators; duplicate/oversize/truncation/invalid UTF8 denied",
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
];
export const NATIVE_COMMON_ROSTER=[
  "extensions::acquisition::tests::actual_host_preview_cancel_clear_and_late_result_are_isolated",
  "extensions::acquisition::tests::actual_host_preview_token_binds_exact_source_window_action_and_single_use",
  "extensions::acquisition::tests::archives_fail_closed_on_traversal_executable_special_duplicate_tamper_and_trailing",
  "extensions::acquisition::tests::github_bad_tree_blob_and_unapproved_network_fail_before_install",
  "extensions::acquisition::tests::github_exact_tree_blob_framing_and_source_lock_consent",
  "extensions::acquisition::tests::github_harness_descriptor_crlf_bytes_are_not_lf_approval",
  "extensions::acquisition::tests::github_harness_descriptor_exact_source_token_and_install",
  "extensions::acquisition::tests::github_release_asset_exact_id_archive_integrity_and_lock",
  "extensions::acquisition::tests::npm_harness_descriptor_exact_preview_consent_and_separate_install",
  "extensions::acquisition::tests::npm_pinned_tarball_sri_identity_and_no_lifecycle_execution",
  "extensions::acquisition::tests::remote_declarative_lifecycle_requires_exact_source_lock_not_local_or_other_origin",
  "extensions::acquisition::tests::sources_reject_untrusted_hosts_ambiguous_refs_and_unsafe_names",
  "extensions::manifest::tests::manifest_v1_support_and_bounds",
  "extensions::manifest::tests::mywork_static_dashboard_location_is_exact_and_inert",
  "extensions::manifest::tests::versioned_harness_descriptor_is_inert_and_strict",
  "extensions::registry::tests::corrupt_harness_descriptor_registry_does_not_poison_legacy_operations_or_grant_new_install",
  "extensions::registry::tests::cross_namespace_collision_after_older_v1_write_is_reported_and_only_exact_descriptor_removed",
  "extensions::registry::tests::curated_harness_state_is_host_owned_and_never_enabled_by_declarative_registry",
  "extensions::registry::tests::declarative_lifecycle_requires_explicit_nullable_source_lock_and_complete_identity",
  "extensions::registry::tests::declarative_lifecycle_stale_identity_cannot_mutate_replacement_in_other_store",
  "extensions::registry::tests::dev_directory_snapshot_enable_revoke_uninstall",
  "extensions::registry::tests::harness_descriptor_install_is_separate_downgrade_safe_and_exact_uninstall",
  "extensions::registry::tests::harness_descriptor_locked_observation_both_epochs_revoke_on_v1_and_v2_mutation",
  "extensions::registry::tests::harness_descriptor_locked_observation_is_exact_inert_and_v1_profile_cannot_authorize",
  "extensions::registry::tests::harness_descriptor_locked_observation_rejects_busy_both_locks_collision_and_corruption",
  "extensions::registry::tests::harness_descriptor_locked_query_denies_identity_capability_profile_and_dev_mismatch",
  "extensions::registry::tests::harness_descriptor_projection_excludes_only_profile_reference_and_is_acyclic",
  "extensions::registry::tests::mywork_static_dashboard_installs_disabled_and_revokes_exact_snapshot",
  "extensions::registry::tests::passive_epoch_busy_linked_missing_and_new_explicit_admission",
  "extensions::registry::tests::passive_epoch_observation_and_mutation_serialize_with_real_store_lock",
  "extensions::registry::tests::passive_epoch_preinvalidate_persist_failure_and_write_failure_are_closed",
  "extensions::registry::tests::passive_epoch_preserves_no_sidecar_registry_schema_and_rotates_noop_unrelated",
  "extensions::registry::tests::permissions_and_untrusted_files_fail_closed",
  "extensions::registry::tests::worker_readiness_tracks_exact_registry_lifecycle_and_never_activates"
];
export const NATIVE_UNIX_ROSTER=[
  "extensions::registry::tests::denied_symlink_hardlink_exec_and_changed_digest",
  "extensions::registry::tests::passive_epoch_unlocks_transaction_even_with_inherited_open_description"
];
const eq=(a,b,code)=>{if(a!==b)throw Error("mywork-dashboard-scope:"+code);};
const sorted=a=>JSON.stringify([...a].sort());
const sha=/^[a-f0-9]{40}$/;

export function nativeRoster(platform){
  eq(["linux","windows","macos-intel"].includes(platform),true,"native-platform");
  return [...NATIVE_COMMON_ROSTER,...(platform==="windows"?[]:NATIVE_UNIX_ROSTER)].sort();
}
export function validateScope(o,e){
  for(const [k,v] of Object.entries({GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline"}))eq(e[k],v,k);
  eq(sha.test(o.head)&&sha.test(o.tree),true,"source-hash");eq(o.head,e.GITHUB_SHA,"source-sha");eq(o.parent,PARENT,"direct-parent");eq(o.parentTree,PARENT_TREE,"parent-tree");eq(o.dirty,"","tracked-clean");
  const paths=[...Object.keys(PINNED_ENTRIES),...GUARDS];eq(sorted(o.paths),sorted(paths),"exact-changed-paths");
  for(const [p,v] of Object.entries(PINNED_ENTRIES))eq(o.entries[p],v,"pinned-entry:"+p);
  for(const p of GUARDS)eq(/^100644 blob [a-f0-9]{40}$/.test(o.entries[p]?.split("\t")[0]??"")&&o.entries[p].split("\t")[1]===p,true,"guard-mode");
  for(const [p,v] of Object.entries(UNCHANGED))eq(o.unchanged[p],v,"unchanged:"+p);
  eq(o.nativeTree,NATIVE_SOURCE_TREE,"exact-new-native-tree");
  eq(o.apiTree,API_SOURCE_TREE,"exact-new-api-tree");
  eq(o.cliTree,CLI_SOURCE_TREE,"exact-new-cli-tree");
  eq(o.unchanged["packages/plugin-sdk"],PRIOR_SDK.sdkTree,"exact-prior-sdk-tree");
  return {scope:MODE,sourceSha:o.head,sourceTree:o.tree,base:PARENT,baseTree:PARENT_TREE,sourceOnlyTree:SOURCE_ONLY_TREE,changedPaths:paths.sort(),pinnedEntries:PINNED_ENTRIES,nativeTree:NATIVE_SOURCE_TREE,apiTree:API_SOURCE_TREE,cliTree:CLI_SOURCE_TREE,nativeSourceBytesUnchangedFromPrior:false,sdkImplementationBytesUnchangedFromPrior:true,apiCliSourceBytesUnchangedFromPrior:false,
    priorHostContextEvidence:PRIOR_NATIVE,priorLifecycleEvidence:PRIOR_LIFECYCLE,priorSdkCliEvidence:PRIOR_SDK,priorResearchJiraEvidence:PRIOR_RESEARCH_JIRA,priorDesktopMyWorkEvidence:PRIOR_DESKTOP_MYWORK,priorAppearanceForgeCompanionEvidence:PRIOR_APPEARANCE_FORGE_COMPANION,priorContributionProvenanceEvidence:PRIOR_PROVENANCE,priorDashboardPaletteEvidence:PRIOR_PALETTE,priorProofReusedAsCurrent:false,
    expectedFreshNativeTests:{linux:36,windows:34,"macos-intel":36},expectedNativeLibtestBuilds:3,expectedFreshSdkCliTests:53,olderSameProfilePreviewDowngradeSupported:false,stableSharedProfileDowngradeRequired:true,componentTests:112,componentSuiteCount:9,ipcStaticRegistered:738,ipcStaticInvoked:738,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,nativeLauncherExecution:false,productionAuthority:false,packageBuild:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),nativeTree:g("rev-parse","HEAD:src-tauri"),apiTree:g("rev-parse","HEAD:packages/plugin-api"),cliTree:g("rev-parse","HEAD:packages/plugin-cli"),paths,entries:Object.fromEntries([...Object.keys(PINNED_ENTRIES),...GUARDS].map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateFrontend(component,deadSurfaceLog,sdkLog){
  const rows=sdkLog.replaceAll("\r","").split("\n");
  eq(sorted(rows.filter(l=>l.startsWith("✔ ")).map(l=>l.replace(/^✔ /,"").replace(/ \([0-9.]+ms\)$/,""))),sorted(SDK_ROSTER),"sdk-roster");
  for(const marker of ["ℹ tests 53","ℹ pass 53","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"])eq(rows.filter(l=>l===marker).length,1,"sdk-summary:"+marker);
  eq(deadSurfaceLog.replaceAll("\r","").trim(),"738 command(s) registered in src-tauri/src/lib.rs\n738 command(s) invoked from src/\nIPC surface is in sync — no drift.","exact-ipc-static-equality");
  for(const [k,v]of Object.entries({success:true,numTotalTests:112,numPassedTests:112,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(component[k],v,"component-summary:"+k);
  eq(component.testResults.length,9,"component-files");const seen=[];
  for(const file of component.testResults){
    const name=file.name.replaceAll("\\","/").split("/").pop();seen.push(name);
    eq(file.status,"passed","component-file-status");eq(Object.hasOwn(COMPONENT_ROSTER,name),true,"component-file-name");
    eq(file.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),true,"component-assertions");
    eq(sorted(file.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[name]),"component-roster");
  }
  eq(sorted(seen),sorted(Object.keys(COMPONENT_ROSTER)),"component-exact-files");
  return {componentTests:112,componentSuites:9,sdkCliTests:53,repositoryGlobalSearchTests:15,exactLifecycleTests:3,settingsTests:28,contributionHostTests:16,myWorkTests:50,ipcStaticRegistered:738,ipcStaticInvoked:738,componentSyntheticTransport:true,freshSdkCliTests:53,freshNativeTests:0,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,nativeLauncherExecution:false,productionAuthority:false};
}
export function validateNative(platform,raw){
  const roster=nativeRoster(platform),count=roster.length,row=raw.replaceAll("\r","").split("\n");
  eq(sorted(row.filter(l=>/^test .* \.\.\. (ok|FAILED|ignored)(?: .*)?$/.test(l))),sorted(roster.map(n=>"test "+n+" ... ok")),"native-roster");
  eq(JSON.stringify(row.filter(l=>/^running \d+ tests?$/.test(l))),JSON.stringify(["running "+count+" tests"]),"native-start");
  const end=row.filter(l=>l.startsWith("test result: "));
  eq(end.length===1&&new RegExp("^test result: ok\\. "+count+" passed; 0 failed; 0 ignored; 0 measured; \\d+ filtered out; finished in [0-9.]+s$").test(end[0]),true,"native-summary");
  return {platform,passed:count,names:roster,exactManifestRegistryAcquisition:true,syntheticSourceTransport:true,actualNativeModalCases:0,providerExecution:false,productionAuthority:false,packageBuild:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
