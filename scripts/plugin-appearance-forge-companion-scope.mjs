// Exact appearance, Forge and companion scope; all earlier SDK/native/component proof remains historical.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
export const PARENT="c9e202a067115615d18899a25636010fb34aeaca";
export const PARENT_TREE="63e89e3fe7b17c5e7b198de9da7692b440b6d746";
export const SOURCE_ONLY_TREE="ed292bddb1b2daf867f74ae8865b6070933231bf";
export const MODE="appearance-forge-companion-frontend";
export const GUARDS=["scripts/plugin-appearance-forge-companion-scope.mjs","scripts/plugin-appearance-forge-companion-scope.test.mjs"];
export const PRIOR_SDK=Object.freeze({runId:52235429961,sourceSha:"9790d842a57269059e96163ad6cd4151ac943046",sourceTree:"2c2d7722661abbdfbb31f5d046970376fd15cdf4",sdkTree:"ce9747f7122aaa2d2c233c5bd60d1a735f114568",cliTree:"dd911aba2579a85c223747cc69547b3de017db2d",resultJob:161533805208,jobId:161532683781,artifactId:18026091534,sha256:"6b9836d6ccfdb18219dd3b8428c763690d263cd9acf648b7f72fc5882ee6d2a7",sdkCliPassed:52,componentPassed:114,syntheticPiDemos:3});
export const PRIOR_NATIVE=Object.freeze({runId:52228887378,sourceSha:"d53e41eec11f5bf8c4e94de082019c875d713cd4",sourceTree:"cfd13e4842c8227976d1a3b320d182de91eb4282",nativeTree:"5bd524d46b242c376a65ea890911bbb48324ae59",resultJob:161516741667,
  lanes:[{platform:"linux",jobId:161512017940,artifactId:18024051242,sha256:"1f6e619d70b52b3aeeea57f50dd8c02d1e50ec2ae05474c09f5fe93203bb27fa",passed:5},{platform:"windows",jobId:161512017873,artifactId:18023916772,sha256:"c12775e487dc55663ed21dc4c1dc4cf6d19184a87f7979d94b656a63695a734c",passed:5},{platform:"macos-intel",jobId:161512017837,artifactId:18024365782,sha256:"9c259063d45e35ce09db566c6e77ecbebe7c1e6be6267c907ca85664edf680fd",passed:5}]});
export const PRIOR_RESEARCH_JIRA=Object.freeze({runId:52237241833,sourceSha:"2449a5082622b74ee2fda46b511cfac732daa0d5",sourceTree:"3a2ff41ad4f5f0f6b65e6ffbdc2efe15b48d0f62",resultJob:161539691193,jobId:161538519558,artifactId:18026427149,sha256:"7ccd3e8206f56ce4884aaa87a3fac6fa7fd8c2d6ed3dcbf55962657ba324b622",researchPassed:16,jiraPassed:15});
export const PRIOR_DESKTOP_MYWORK=Object.freeze({runId:52238803001,sourceSha:PARENT,sourceTree:PARENT_TREE,resultJob:161544428904,jobId:161543452356,artifactId:18027327288,sha256:"4530a52432a3e6492da21bd355d0d3f07b90f3a6d3085e219b11dc61b64af712",desktopLauncherPassed:71,myWorkPassed:46});
export const PINNED_ENTRIES={
  "src/features/extensions/LocalCompanionContextPanel.tsx": "100644 blob cb7e1ca14d4bae95eb74478118c5e56e96cf9172\tsrc/features/extensions/LocalCompanionContextPanel.tsx",
  "src/features/pulls/ReviewFileIcon.tsx": "100644 blob 9ef7802dfe917d87f5aed7f0b76b3899ca6fd6e1\tsrc/features/pulls/ReviewFileIcon.tsx",
  "src/features/settings/AppearanceSection.tsx": "100644 blob b58151e5eae2ad1efa573b674e34aeedb91186b2\tsrc/features/settings/AppearanceSection.tsx",
  "src/features/settings/LanguagePreferenceRow.tsx": "100644 blob a1055d1810a59b51b5c82fee275c0bc31b76867a\tsrc/features/settings/LanguagePreferenceRow.tsx",
  "src/lib/extensions/appearance-icon-resources.ts": "100644 blob 23d48a395b55c812206fd4890755975b1417f33a\tsrc/lib/extensions/appearance-icon-resources.ts",
  "src/lib/extensions/appearance-locale-resources.ts": "100644 blob a52fdc2c6467462f30f53430c018cee915cc1d44\tsrc/lib/extensions/appearance-locale-resources.ts",
  "src/lib/extensions/appearance-resources.md": "100644 blob 5af19f84c04f6b539221cebdda7428513ab5bb5c\tsrc/lib/extensions/appearance-resources.md",
  "src/lib/extensions/appearance-theme-resources.ts": "100644 blob efed35382ae8da97db8cdc1d16256699a55aee1b\tsrc/lib/extensions/appearance-theme-resources.ts",
  "src/lib/extensions/forge-repository-read-adapter.md": "100644 blob 3d6042009ed0e0f276f8cc09a0a01eb60d8b01c2\tsrc/lib/extensions/forge-repository-read-adapter.md",
  "src/lib/extensions/forge-repository-read-adapter.ts": "100644 blob 4750020ca2534b0885522e07c8c405b20186a5e0\tsrc/lib/extensions/forge-repository-read-adapter.ts",
  "src/lib/git/api/issues.ts": "100644 blob a2a231416a1d9d8307ae32c049b5494ad60a1e96\tsrc/lib/git/api/issues.ts",
  "src/lib/git/api/prs.ts": "100644 blob 5c26c30005120b39db08e40e9f1204f1a975a273\tsrc/lib/git/api/prs.ts",
  "src/lib/i18n/locale.ts": "100644 blob 0804802089ddedb5bd86b800196de2d9313d7fdc\tsrc/lib/i18n/locale.ts",
  "src/lib/i18n/runtime.ts": "100644 blob aaa66c0cf30666afc19c899bd009dfd7f209b0f2\tsrc/lib/i18n/runtime.ts",
  "src/lib/theme.ts": "100644 blob 089556bcc3dc5c6b3ec5f06cd4f55dffbeb590f3\tsrc/lib/theme.ts",
  "src/test/appearance-resources.test.tsx": "100644 blob 874eb9bf1040e152230f3c17eb7a54b77e089917\tsrc/test/appearance-resources.test.tsx",
  "src/test/forge-repository-read-adapter.test.tsx": "100644 blob 2144967512cac7e97d6615ed58144e30499ae9a0\tsrc/test/forge-repository-read-adapter.test.tsx",
  "src/test/local-companion-context-wire.test.tsx": "100644 blob 8a9fd9edaf9ce29b56d6ebd9265b1bb6ca5473f0\tsrc/test/local-companion-context-wire.test.tsx",
  ".github/workflows/e2e-regression.yml": "100644 blob 768e8bcf37b4cc211a9195d37e6df013a87adc5e\t.github/workflows/e2e-regression.yml"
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
  "scripts/plugin-desktop-mywork-scope.mjs": "59fb7989dde00e79d6a2c45f23a6a3c29c6389dc",
  "scripts/plugin-desktop-mywork-scope.test.mjs": "4d39505a1d31a4ae1134b7880e523146e90b325e",
  "scripts/plugin-native-companion-fixture-scope.mjs": "fe972636d132843273a599789e6245b08e3c35e7",
  "scripts/settings-heal.test.mjs": "6d9619388d93e4ac778ae72a3d5280ed343bd396",
  "scripts/check-dead-surface.mjs": "7e159650981731a14255828a8cfcf471a148c70a",
  "src/features/actions": "f44f0d337bb43c1a8f38ccbe3f4527ad68962d1a",
  "src/features/code-todos": "071798765a7f3960c01e2e5cb317ccb444bdcb15",
  "src/features/research": "ea2b84059e6d94a46974a3b3f2d7ac2daf5a47e2",
  "src/features/mywork": "7ac3b2c11bd2ea57236436bbd13ca3b14145ddb6",
  "src/lib/jira": "139a59777f0ee1318edf5f1d7a5995101cd06267",
  "src/lib/extensions/research-adapter.ts": "70c993adc975db222e067aeda2fc61668a60c076",
  "src/lib/extensions/jira-read-adapter.ts": "c658bee447b06fccde09c739544de714cc90361c",
  "src/lib/extensions/desktop-launcher-adapter.ts": "b339a0f125a20180a639c6b5372c1fee713407ac",
  "src/lib/extensions/mywork-read-adapter.ts": "55234109f887d0f3644b0b17ca731716e04f0426",
  "src/test/local-companion-context-panel.test.tsx": "b1500de97924482b2fbb75540318668e73e11295"
};
export const COMPONENT_ROSTER={
  "app-language.test.tsx": [
    "interface language changes the mounted UI and lang only once the store commits",
    "interface language does not change the UI when the settings write fails",
    "interface language limits automatic Chinese to Simplified Chinese system locales",
    "interface language responds to shared-origin window changes without reloading"
  ],
  "appearance-resources.test.tsx": [
    "consumes the fixed catalog in real Appearance Settings and commits remembered light/dark/system themes without new store keys",
    "keeps fallback themes safe and actual file icons bundled with neutral folder expansion in both schemes",
    "uses the real interface language chooser with unchanged UI preference and literal fallback"
  ],
  "appearance-zoom.test.tsx": [
    "Settings → Appearance interface zoom blocks Reset at 100% and its click calls nothing",
    "Settings → Appearance interface zoom blocks Reset on a display capped at 100% once both levels are there",
    "Settings → Appearance interface zoom blocks zoom in at the display's maximum with its own reason",
    "Settings → Appearance interface zoom blocks zoom in at the hard maximum",
    "Settings → Appearance interface zoom blocks zoom out at the minimum",
    "Settings → Appearance interface zoom drives the controller with the settings source",
    "Settings → Appearance interface zoom drops unbound chords: { 'app-zoom-in': null, …(1) }",
    "Settings → Appearance interface zoom drops unbound chords: { 'app-zoom-in': null, …(2) }",
    "Settings → Appearance interface zoom drops unbound chords: { 'app-zoom-out': null }",
    "Settings → Appearance interface zoom drops unbound chords: { 'app-zoom-reset': null }",
    "Settings → Appearance interface zoom follows a rebind",
    "Settings → Appearance interface zoom hints the default chords, one Kbd per whole chord",
    "Settings → Appearance interface zoom keeps Reset live for a clamped saved level, as Ctrl+0 does",
    "Settings → Appearance interface zoom names the stepper group by its label and reads the level politely",
    "Settings → Appearance interface zoom tabs through theme, interface language and zoom controls at { level: 0.8, max: 2 }",
    "Settings → Appearance interface zoom tabs through theme, interface language and zoom controls at { level: 1, max: 1 }",
    "Settings → Appearance interface zoom tabs through theme, interface language and zoom controls at { level: 1.25, max: 2 }"
  ],
  "attachment-issue-view.test.tsx": [
    "RemoteIssueView comment attachments keeps text, chips and session on a stale-session refusal, toasting Rust's sentence",
    "RemoteIssueView comment attachments restores the text and chips on a rejected post",
    "RemoteIssueView comment attachments sends refs in first-occurrence order and lands a partial outcome on the issue it posted to",
    "RemoteIssueView comment attachments sends the riding comment's refs and still closes after a partial outcome",
    "RemoteIssueView edit attachments ends issue 7's edit images on a switch and never shows them on issue 8 (AC18)",
    "RemoteIssueView edit attachments re-reads the issue after a rejected edit (AC20)",
    "RemoteIssueView edit attachments sends the edit's refs as the sixth argument and closes a clean save (AC12)",
    "RemoteIssueView edit attachments shows a running save's draft when Edit reopens on the same issue, Save held with its reason",
    "RemoteIssueView edit follows the issue follows the title but keeps a description typed before the re-read answers (AC8)",
    "RemoteIssueView edit follows the issue holds a fresh form's Save through the re-read after the older save lands, then follows what the forge stored (AC7)",
    "RemoteIssueView edit follows the issue holds a fresh form's Save while another write cancels the re-read after the older save lands (AC3)",
    "RemoteIssueView edit follows the issue keeps a save that may have landed in the view and a fresh Edit, following a re-read that says it did not (AC15)",
    "RemoteIssueView edit follows the issue keeps the sent values when the re-read says a save that may have landed did (AC15)",
    "RemoteIssueView edit follows the issue returns a fresh form's untouched title to the issue's own when the older save fails, held until the re-read answers (AC7)",
    "RemoteIssueView edit follows the issue seeds Edit with the saved values on return and follows the re-read (AC8)",
    "RemoteIssueView edit follows the issue seeds the pre-save description after a save carrying an image, then follows the stored one (AC8)",
    "a just-posted row offers no Quote reply withholds Quote on the row carrying a post token, keeps it on a hosted row",
    "a stage in flight holds the post of its draft frees Comment when the stage is refused",
    "a stage in flight holds the post of its draft holds Comment with its reason, posts nothing, and frees it once the stage lands"
  ],
  "attachment-pr-view.test.tsx": [
    "RemotePrView LGTM comment shortcut appends to an existing draft without posting it",
    "RemotePrView LGTM comment shortcut posts a plain comment when empty, without submitting an approval",
    "RemotePrView MR-wide search keeps minimized terms across Review sections and clears them when accepting a new head",
    "RemotePrView MR-wide search starts with page search and switches scope without losing the query",
    "RemotePrView edit attachments brings back no extracted chip removed before a partial save",
    "RemotePrView edit attachments holds Generate only while a save carrying images is pending (AC30)",
    "RemotePrView edit attachments keeps a save that failed while closed whole on the reopen, and Save again sends its images but not the base it applied",
    "RemotePrView edit attachments keeps ref lines the text itself ended with through a partial save",
    "RemotePrView edit attachments keeps the base pick and issue chips with a running save's draft on a reopen",
    "RemotePrView edit attachments keeps the chip edits made while a partial save ran, and sends them next",
    "RemotePrView edit attachments lets a generation's write retire the partial-save line",
    "RemotePrView edit attachments opens the edit dialog's picker from the palette over a composer focused last (AC27)",
    "RemotePrView edit attachments re-seeds a partial save's read-back as text beside the issue chips (AC14)",
    "RemotePrView edit attachments sends a base a partial save applied only after a new pick (AC21)",
    "RemotePrView edit attachments sends a typed reference the save turned into a chip once on the retry",
    "RemotePrView edit attachments sends no base after an Err that says the other changes were saved (AC21)",
    "RemotePrView edit attachments starts a generation from the chord unless a save carrying images is pending (AC30)",
    "RemotePrView edit follows the pull request brings back no Jira chip for a reference deleted before the link lands, and Save leaves it out",
    "RemotePrView edit follows the pull request brings back no issue chip for a reference deleted before the forge status lands, and Save leaves it out",
    "RemotePrView edit follows the pull request does not reset chips when a re-read carries the same refs",
    "RemotePrView edit follows the pull request follows the Jira cluster while untouched, never after a removal",
    "RemotePrView edit follows the pull request follows the base into a picker moved and moved back to its seed",
    "RemotePrView edit follows the pull request follows the base into an untouched picker, and Save sends no base",
    "RemotePrView edit follows the pull request holds a fresh form's Save through the host's re-read after a save that left the screen",
    "RemotePrView edit follows the pull request holds a fresh form's Save while another write cancels the host's re-read (AC3)",
    "RemotePrView edit follows the pull request keeps both reference lines when the issue cluster turns off after the description was typed (AC1b)",
    "RemotePrView edit follows the pull request keeps the Jira line when the link goes away after the description was typed (AC1c)",
    "RemotePrView edit follows the pull request keeps the chip row and the sent description through its own save and an ordinary failure",
    "RemotePrView edit follows the pull request keeps the chips and description through the cluster turning off and on again (AC1e4, AC2b)",
    "RemotePrView edit follows the pull request keeps the extracted chip through a follow on an untouched cluster",
    "RemotePrView edit follows the pull request leaves a moved picker alone, and Save sends the pick",
    "RemotePrView edit follows the pull request leaves the Jira block with a description typed before the link lands, and Save sends it once",
    "RemotePrView edit follows the pull request leaves the issue block with a description typed before the forge status lands, and Save sends it once",
    "RemotePrView edit follows the pull request lets untouched chips follow the stored block while the cluster is off (AC1e3)",
    "RemotePrView edit follows the pull request marks the Jira cluster touched from a generation while it is on (F6)",
    "RemotePrView edit follows the pull request neither adds nor marks chips from a generation while the cluster is off (AC1f)",
    "RemotePrView edit follows the pull request never resets a cluster an AI draft added a chip to",
    "RemotePrView edit follows the pull request never resets a cluster whose extracted chip was removed",
    "RemotePrView edit follows the pull request never resets a cluster whose keyword was toggled",
    "RemotePrView edit follows the pull request never resets a cluster with a picked chip",
    "RemotePrView edit follows the pull request never writes back a removed chip's line over an untouched description when the cluster turns off (AC1e)",
    "RemotePrView edit follows the pull request opens a block naming one issue under both keywords as one Closes chip, and Save keeps the close",
    "RemotePrView edit follows the pull request resets untouched chips to the re-read refs, and Save ends with them",
    "RemotePrView edit follows the pull request sends the stored body when only the title changed before the cluster turned off (AC1e2)",
    "RemotePrView edit follows the pull request shows no chip an earlier session picked when the cluster turns on after a reopen (AC2a)",
    "RemotePrView edit follows the pull request takes no chip and no touched mark from a chunk that lands after the cluster turned off mid-generation (F3)",
    "RemotePrView edit follows the pull request takes the Jira block up into chips when the link lands after Edit opened, and Save keeps the line",
    "RemotePrView edit follows the pull request takes the issue block up into chips when the forge status lands after Edit opened, and Save keeps the line",
    "RemotePrView edit follows the pull request writes each reference once when failed-image lines follow the re-seeded block and the cluster turns on (F1b)",
    "RemotePrView edit follows the pull request writes no reference removed from the chips after a partial save re-seeded the block and the cluster turned on (F1a, AC2c)",
    "RemotePrView edit follows the pull request writes only the chips left when a chip was removed before the cluster turned off (AC1d)",
    "RemotePrView header disclosure copies the full MR URL without opening the browser",
    "RemotePrView header disclosure distinguishes my review from unmet approval requirements in MR Detail",
    "RemotePrView header disclosure does not label a partial file list as the total number of changes",
    "RemotePrView header disclosure hides the clean banner and still warns when the next check finds conflicts",
    "RemotePrView header disclosure keeps metadata visible and updates it when a different MR loads",
    "RemotePrView header disclosure keeps one compact navigation and moves request actions to Conversation",
    "RemotePrView header disclosure keeps standalone section controls in the top row during loading",
    "RemotePrView header disclosure keeps the compact title controls in place while the MR is loading",
    "RemotePrView header disclosure keeps the reopen action in the Conversation action strip of a closed MR",
    "RemotePrView header disclosure keeps the same right chat dock and Conversation viewport across section and metadata changes",
    "RemotePrView header disclosure keeps the same stack expanded but starts another stack collapsed",
    "RemotePrView header disclosure opens a clicked stack member in another MR tab and reuses that tab",
    "RemotePrView header disclosure opens checks from the standalone pipeline status row",
    "RemotePrView header disclosure opens the explicit MR Link toolbar button in the browser",
    "RemotePrView header disclosure places draft, close and merge controls in the Conversation action strip",
    "RemotePrView header disclosure puts the merge blocker ahead of the metadata even when CI passed",
    "RemotePrView names the forge's item in its Edit copy (AC4) names the merge request in the warning when an image didn't upload and nothing was read back",
    "RemotePrView names the forge's item in its Edit copy (AC4) on bitbucket",
    "RemotePrView names the forge's item in its Edit copy (AC4) on github",
    "RemotePrView names the forge's item in its Edit copy (AC4) on gitlab",
    "a stage in flight holds every post of the pull request draft frees Comment and the riding Close when the stage is refused",
    "a stage in flight holds every post of the pull request draft holds Comment and the riding Close, and the keyboard submit notes why",
    "a stage in flight holds every post of the pull request draft holds Request changes over an empty draft until the stage settles",
    "a stage in flight holds every post of the pull request draft with no stage in flight, the riding Close is not held and opens its confirmation",
    "keeps the Review tab and draft through new source head (Fit file height: false)",
    "keeps the Review tab and draft through new source head (Fit file height: true)",
    "keeps the Review tab and draft through same-head retarget (Fit file height: false)",
    "keeps the Review tab and draft through same-head retarget (Fit file height: true)",
    "keeps the Review tab and draft through same-head updated base (Fit file height: false)",
    "keeps the Review tab and draft through same-head updated base (Fit file height: true)",
    "linked-issue hint says the create wording when the caller names no save (the create dialogs)",
    "linked-issue hint says the save wording on the Jira field when asked for save",
    "opens a link clicked in an actual MR description in its own Review tab",
    "opens the MR Close confirmation in a bounded static centered dialog"
  ],
  "forge-repository-read-adapter.test.tsx": [
    "keeps every auxiliary read on its exact legacy native command without an alternate provider or write",
    "keeps issue lens/prefetch data exact, typed server refusal and unsupported provider without fallback write",
    "retains exact provider-neutral PR page horizon, filter, checkout identity and Bitbucket SHA-keyed CI",
    "shares prefetch/detail keys and never uses cross-lens placeholder or a moving GitLab patch for accepted revision"
  ],
  "gitlab-file-icons.test.tsx": [
    "GitLab file icons maps ./package-lock.json to nodejs with a bundled image",
    "GitLab file icons maps ./package.json to nodejs with a bundled image",
    "GitLab file icons maps .env.example to tune with a bundled image",
    "GitLab file icons maps .gitlab-ci.yml to gitlab with a bundled image",
    "GitLab file icons maps Cargo.toml to settings with a bundled image",
    "GitLab file icons maps Dockerfile to file with a bundled image",
    "GitLab file icons maps LICENSE to certificate with a bundled image",
    "GitLab file icons maps README.md to markdown with a bundled image",
    "GitLab file icons maps app.sln.dotsettings.user to settings with a bundled image",
    "GitLab file icons maps constructor to file with a bundled image",
    "GitLab file icons maps data.unknown to file with a bundled image",
    "GitLab file icons maps dockerfile to docker with a bundled image",
    "GitLab file icons maps logo.svg to image with a bundled image",
    "GitLab file icons maps readme.md to readme with a bundled image",
    "GitLab file icons maps src/Editor.jsx to react with a bundled image",
    "GitLab file icons maps src/Editor.test.tsx to test-jsx with a bundled image",
    "GitLab file icons maps src/Editor.tsx to react with a bundled image",
    "GitLab file icons maps src/config.d.ts to typescript-def with a bundled image",
    "GitLab file icons maps src/feature.component.ts to angular-component with a bundled image",
    "GitLab file icons maps src/index.JS to javascript with a bundled image",
    "GitLab file icons maps src/index.spec.ts to test-ts with a bundled image",
    "GitLab file icons maps src/index.ts to typescript with a bundled image",
    "GitLab file icons maps src/my/file.test.constructor to file with a bundled image",
    "GitLab file icons maps tsconfig.json to json with a bundled image",
    "GitLab file icons maps x.__proto__ to file with a bundled image",
    "GitLab file icons switches the neutral folder outline when expanded"
  ],
  "local-companion-context-panel.test.tsx": [
    "Preview local companion context asks only native no-input prepare/status/revoke and never offers connection",
    "Preview local companion context clears old prepared status on failed refresh; allows explicit revoke",
    "Preview local companion context does not apply an old in-flight response after the panel unmounts",
    "Preview local companion context mounts only in actual Preview Extensions Settings, not stable",
    "Preview local companion context rejects elevated, extra, missing, noncanonical and stale response claims"
  ],
  "local-companion-context-wire.test.tsx": [
    "uses actual Core invoke with only the three literal no-input routes in preview Extensions Settings"
  ],
  "pr-list-state-tabs.test.tsx": [
    "PR list state tabs compacts New on a narrow header, keeping its accessible name",
    "PR list state tabs moves the visible selection check when the full-width filter is changed",
    "PR list state tabs names the tab's label in the empty copy, never the wire value",
    "PR list state tabs puts controls first in the full-width repository list",
    "PR list state tabs renders Open | Merged | Closed in a named group, Open pressed",
    "PR list state tabs sends the wire value on click and moves aria-pressed with the tab",
    "PullRequestsPanel (real panel) files local rows per tab and sends unmerged for Closed",
    "PullRequestsPanel (real panel) keeps both disclosures when a local pull request is on another status tab",
    "PullRequestsPanel (real panel) keeps the sole provider list open despite a saved fold, with New Local still available",
    "PullRequestsPanel (real panel) says merge requests for a repo saved as GitLab while the probe is pending",
    "PullRequestsPanel (real panel) shows target branch and My Works status semantics in Repo Detail",
    "issue list state tabs (no stateOptions) keeps the Open | Closed pair in an Issue state group",
    "issue list state tabs (no stateOptions) renders New unchanged, with no compact markup",
    "issue list state tabs (no stateOptions) switches to Closed and says so in the empty copy"
  ],
  "repo-lens-state.test.tsx": [
    "useLensState answers on a new observer over stale cached reads, before they settle",
    "useLensState has not answered while a lens input has nothing cached"
  ],
  "theme-preferences.test.ts": [
    "GitEverything themes changes only the chosen family and does not overwrite either on Follow system",
    "GitEverything themes does not propagate a tinted theme into repository rails or toolbars",
    "GitEverything themes follows the OS using each remembered palette on startup and on changes",
    "GitEverything themes keeps every white-workspace surface neutral except the navigation tint",
    "GitEverything themes keeps explicit themes pinned and heals an invalid cached family",
    "GitEverything themes lists ten light, ten independent white workspace and ten dark presets",
    "GitEverything themes preserves legacy Slate and removes custom tokens when returning to a built-in",
    "GitEverything themes restores a new white workspace and dark pair after restarting",
    "GitEverything themes shares Classic White surfaces and changes only first-group accent tokens",
    "GitEverything themes shares neutral dark workspace surfaces and retains every accent identity"
  ]
};
export const SCHEMA_ROSTER=[
  "MCP servers heal per field and junk passes through",
  "a named white workspace preset persists as its own light theme",
  "a seed equals the re-read of its committed object",
  "absent fields read as their defaults",
  "agent default healing does not mutate saved or fallback settings",
  "agent default healing preserves custom models and every supported effort",
  "agent defaults heal per harness and discard unknown harnesses",
  "agent defaults reject malformed maps and normalize malformed rows",
  "agent run defaults stay absent until configured",
  "an off-list AI provider re-pairs provider and model",
  "each heal branch check fails against heal.ts with that branch broken",
  "heal.ts names ./api and @/lib/theme only through import type declarations",
  "legacy notifications heal onto the channel shape",
  "new-shape notifications heal per channel and per axis",
  "off-list enums heal to their defaults, an off-list agent to absent",
  "saved custom queues preserve Team and discard malformed or duplicate queues",
  "securityReviewAi stays absent when absent and merges when present",
  "seed-equals-re-read fails against a heal without the undefined strip",
  "team labels default empty and heal saved label lists without duplicates",
  "the heal is idempotent",
  "theme memories heal by family and migrate an old explicit choice",
  "watched merge request healing preserves saved values without truncating",
  "watched merge requests default empty and trim and deduplicate saved links"
];
const eq=(a,b,code)=>{if(a!==b)throw Error("appearance-forge-companion-scope:"+code);};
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
    priorNativeEvidenceSourceSubset:PRIOR_NATIVE,priorSdkCliEvidenceSourceSubset:PRIOR_SDK,priorResearchJiraEvidence:PRIOR_RESEARCH_JIRA,priorDesktopMyWorkEvidence:PRIOR_DESKTOP_MYWORK,priorProofReusedAsCurrent:false,freshNativeTests:0,nativeBuilds:0,freshSdkCliTests:0,
    componentTests:190,componentSuiteCount:12,settingsSchemaTests:23,ipcStaticRegistered:738,ipcStaticInvoked:738,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,nativeLauncherExecution:false,productionAuthority:false,packageBuild:false};
}
export function readScope(e=process.env,cwd=process.cwd()){
  const g=(...args)=>execFileSync("git",args,{cwd,encoding:"utf8"}).trim();
  const paths=execFileSync("git",["diff","--no-renames","--name-only","-z",PARENT,"HEAD"],{cwd,encoding:"utf8"}).split("\0").filter(Boolean);
  g("diff","--check",PARENT,"HEAD");
  return validateScope({head:g("rev-parse","HEAD"),tree:g("rev-parse","HEAD^{tree}"),parent:g("show","-s","--format=%P","HEAD"),parentTree:g("rev-parse",PARENT+"^{tree}"),dirty:g("status","--porcelain","--untracked-files=no"),paths,entries:Object.fromEntries([...Object.keys(PINNED_ENTRIES),...GUARDS].map(p=>[p,g("ls-tree","HEAD","--",p)])),unchanged:Object.fromEntries(Object.keys(UNCHANGED).map(p=>[p,g("rev-parse","HEAD:"+p)]))},e);
}
export function validateFrontend(component,schemaLog,deadSurfaceLog){
  const rows=schemaLog.replaceAll("\r","").split("\n");
  eq(sorted(rows.filter(l=>l.startsWith("✔ ")).map(l=>l.replace(/^✔ /,"").replace(/ \([0-9.]+ms\)$/,""))),sorted(SCHEMA_ROSTER),"schema-roster");
  for(const marker of ["ℹ tests 23","ℹ pass 23","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"])eq(rows.filter(l=>l===marker).length,1,"schema-summary:"+marker);
  eq(deadSurfaceLog.replaceAll("\r","").trim(),"738 command(s) registered in src-tauri/src/lib.rs\n738 command(s) invoked from src/\nIPC surface is in sync — no drift.","exact-ipc-static-equality");
  for(const [k,v]of Object.entries({success:true,numTotalTests:190,numPassedTests:190,numFailedTests:0,numPendingTests:0,numTodoTests:0}))eq(component[k],v,"component-summary:"+k);
  eq(component.testResults.length,12,"component-files");const seen=[];
  for(const file of component.testResults){
    const name=file.name.replaceAll("\\","/").split("/").pop();seen.push(name);
    eq(file.status,"passed","component-file-status");eq(Object.hasOwn(COMPONENT_ROSTER,name),true,"component-file-name");
    eq(file.assertionResults.every(t=>t.status==="passed"&&t.failureMessages.length===0),true,"component-assertions");
    eq(sorted(file.assertionResults.map(t=>t.fullName)),sorted(COMPONENT_ROSTER[name]),"component-roster");
  }
  eq(sorted(seen),sorted(Object.keys(COMPONENT_ROSTER)),"component-exact-files");
  return {componentTests:190,componentSuites:12,appearanceTests:60,forgeTests:124,companionLiteralTests:6,settingsSchemaTests:23,ipcStaticRegistered:738,ipcStaticInvoked:738,componentSyntheticTransport:true,freshSdkCliTests:0,freshNativeTests:0,actualBrowserE2E:0,actualNativeModalCases:0,providerExecution:false,nativeLauncherExecution:false,productionAuthority:false};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(JSON.stringify(readScope(),null,2));
