// Pins the PR views' section-pick wiring (RemotePrView, LocalPrView): every
// USER-driven section change goes through the local `pickSection` helper, which
// calls ui.ts's `noteUserInteraction()` before the local set, so a pending
// continuation guarded on `interactionEpoch` (a markdown `#N` lookup) yields to
// the pick. The two automatic corrections (the pendingPrSection landing and the
// unavailable-section fallback) must stay raw `setSection` calls: a reactive
// correction never strands a continuation. A source scan, since no Vitest
// harness mounts either view; in-memory mutation controls prove it bites.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Repo-root relative, resolved off this file so the cwd never matters.
const read = (file) =>
  readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

const VIEWS = {
  "src/features/pulls/RemotePrView.tsx": {
    // Section buttons, tasks chip, feed commit, chat file links, AI Findings
    // View Review result and four hotkeys.
    userCalls: 9,
    // The activity feed's "View thread" route.
    userProps: 1,
  },
  "src/features/pulls/LocalPrView.tsx": {
    // The section buttons, the pushed-commits row.
    userCalls: 2,
    userProps: 0,
  },
};

const HELPER =
  /const pickSection = \(next: PrSection\) => \{\n\s*useUiStore\.getState\(\)\.noteUserInteraction\(\);\n\s*setSection\(next\);\n\s*\};/;
const PENDING_LANDING = /^\s*setSection\(pendingPrSection\);$/;
const FALLBACK =
  /^\s*if \(!availableSections\.includes\(section\)\) setSection\("conversation"\);$/;
const HELPER_SET = /^\s*setSection\(next\);$/;

/** The pin's verdict over one view's source, as a list of problems. */
function audit(source, expected) {
  const text = source.replace(/\r\n/g, "\n");
  const problems = [];
  if (!HELPER.test(text))
    problems.push("pickSection helper missing or reshaped");
  const lines = text.split("\n");
  let pending = 0;
  let fallback = 0;
  for (const [i, line] of lines.entries()) {
    if (!/\bsetSection\(/.test(line)) continue;
    if (PENDING_LANDING.test(line)) pending += 1;
    else if (FALLBACK.test(line)) fallback += 1;
    else if (!HELPER_SET.test(line))
      problems.push(`raw setSection at line ${i + 1}: ${line.trim()}`);
  }
  if (pending !== 1) problems.push(`pending landing raw sites: ${pending}`);
  if (fallback !== 1) problems.push(`fallback raw sites: ${fallback}`);
  if (/pickSection\(pendingPrSection\)/.test(text))
    problems.push("the pending landing notes interaction");
  if (/setSection=\{setSection\}/.test(text))
    problems.push("a child receives the raw setter");
  const calls = (text.match(/\bpickSection\(/g) ?? []).length;
  if (calls !== expected.userCalls)
    problems.push(
      `pickSection calls: ${calls}, expected ${expected.userCalls}`,
    );
  const props = (text.match(/setSection=\{pickSection\}/g) ?? []).length;
  if (props !== expected.userProps)
    problems.push(
      `pickSection props: ${props}, expected ${expected.userProps}`,
    );
  return problems;
}

for (const [file, expected] of Object.entries(VIEWS)) {
  test(`${file}: user section picks note interaction, corrections stay silent`, () => {
    assert.deepEqual(audit(read(file), expected), []);
  });
}

test("mutation control: a reverted section button fails the pin", () => {
  const file = "src/features/pulls/RemotePrView.tsx";
  const source = read(file);
  const reverted = source.replace(
    "onClick={() => pickSection(s)}",
    "onClick={() => setSection(s)}",
  );
  assert.notEqual(reverted, source, "mutation target not found");
  assert.notDeepEqual(audit(reverted, VIEWS[file]), []);
});

test("mutation control: a chat file link with a silent section landing fails the pin", () => {
  const file = "src/features/pulls/RemotePrView.tsx";
  const source = read(file);
  const silent = source.replace(
    'onNavigate: () => pickSection("files"),',
    'onNavigate: () => setSection("files"),',
  );
  assert.notEqual(silent, source, "mutation target not found");
  assert.notDeepEqual(audit(silent, VIEWS[file]), []);
});

test("mutation control: a noting pending landing fails the pin", () => {
  const file = "src/features/pulls/LocalPrView.tsx";
  const source = read(file);
  const noted = source.replace(
    "setSection(pendingPrSection);",
    "pickSection(pendingPrSection);",
  );
  assert.notEqual(noted, source, "mutation target not found");
  assert.notDeepEqual(audit(noted, VIEWS[file]), []);
});

test("mutation control: a helper that skips the note fails the pin", () => {
  const file = "src/features/pulls/LocalPrView.tsx";
  const source = read(file).replace(/\r\n/g, "\n");
  const silent = source.replace(
    "    useUiStore.getState().noteUserInteraction();\n    setSection(next);",
    "    setSection(next);",
  );
  assert.notEqual(silent, source, "mutation target not found");
  assert.notDeepEqual(audit(silent, VIEWS[file]), []);
});

// File picks follow the same rule: each component's local `pickPath` notes the
// interaction before the set, and its automatic selections (a reset when the PR
// on screen changes, the conflict views' walk and keep-valid effect) stay raw.
// The children handed `pickPath` call it only from a click or a keyboard
// activation, so no automatic call can reach the helper through a prop.
const FILE_PICKS = {
  "src/features/pulls/PrCommitDetail.tsx": {
    // The shared rail and comments funnel user picks through props; the
    // overview's explicit file click forwards through one callback.
    scopedCommit: true,
    userCalls: 1,
    // One prop for the shared file rail, one for the commit comments' path chip.
    userProps: 2,
    automatic: [],
  },
  "src/features/pulls/RemotePrView.tsx": {
    userCalls: 0,
    // The Files section's pane.
    userProps: 1,
    // Explicit reopen is an automatic selection, never a user navigation pick.
    closedRestore: true,
    automatic: [
      /^\s*setSelectedPath\(null\);$/,
      /^\s*setSelectedPath\(saved\);$/,
    ],
  },
  "src/features/pulls/ResolveConflictsView.tsx": {
    userCalls: 2,
    userProps: 0,
    automatic: [
      /^\s*setSelectedPath\(walkActive\);$/,
      /^\s*setSelectedPath\(\(cur\) => \{$/,
    ],
  },
  "src/features/pulls/ResolveRemotePrView.tsx": {
    userCalls: 2,
    userProps: 0,
    automatic: [
      /^\s*setSelectedPath\(walkActive\);$/,
      /^\s*setSelectedPath\(\(cur\) => \{$/,
    ],
  },
};

const PATH_HELPER =
  /const pickPath = \(path: string\) => \{\n\s*useUiStore\.getState\(\)\.noteUserInteraction\(\);\n(?:\s*pickSource\(null\);\n)?\s*setSelectedPath\(path\);\n\s*\};/;
const COMMIT_PATH_HELPER =
  /const pickPath = \(path: string\) => \{\n\s*useUiStore\.getState\(\)\.noteUserInteraction\(\);\n\s*pickSource\(null\);\n\s*setSelectedFile\(\{ scope: sourceScope, path \}\);\n\s*\};/;
// Only RemotePrView owns the detached-close memory: an actual user pick
// must invalidate that exact document's pending restoration, after noting
// interaction and before setting the selected path. Other views keep their
// original stricter helper signatures.
const CLOSED_PATH_HELPER =
  /const pickPath = \(path: string\) => \{\n\s*useUiStore\.getState\(\)\.noteUserInteraction\(\);\n\s*const doc = savedDocument\(\);\n\s*if \(doc\) forgetClosedReviewSelection\(doc\);\n\s*setClosedFileRestore\(null\);\n\s*setSelectedPath\(path\);\n\s*\};/;
// The one additional raw setter is allowed only in this exact active,
// revision-bound, complete comparison observation. Do not treat a user pick
// or a stale/foreign document as automatic, and never override a direct pick.
const CLOSED_RESTORE = `  const [, redrawClosedSelection] = useState(0);
  const closeOwner =
    !detailsStale && details.data?.number === number
      ? repoReviewDocument(
          details.data,
          repoPath,
          useUiStore.getState().repoName ?? repoPath,
        )
      : null;
  const pendingClosedSelection =
    retainedDocument &&
    panelActive &&
    isSelectedPr &&
    selectedPath === null &&
    closeOwner &&
    documentId(closeOwner) === useUiStore.getState().workDocuments.activeId
      ? peekClosedReviewSelection(closeOwner)
      : null;
  // A source-only or local Worktree choice belongs to its own existing pane
  // state, not selectedPath. Only retire the exact pending close receipt.
  const cancelClosedRestoreForNonChangedNavigation = useCallback(() => {
    if (
      pendingClosedSelection &&
      expireClosedReviewSelection(pendingClosedSelection)
    )
      redrawClosedSelection((n) => n + 1);
    setClosedFileRestore(null);
  }, [pendingClosedSelection]);
  // Cached details can paint before the actual fresh CLI read settles. Do
  // not present a misleading default selection while the exact closed file
  // is still awaiting verification; the file rail itself remains interactive.
  const waitingClosedSelection =
    pendingClosedSelection !== null &&
    targetDetails.isFetching &&
    !targetDetails.isError &&
    !targetDetails.isPaused;
  useEffect(() => {
    if (!pendingClosedSelection || !waitingClosedSelection) return;
    // Fail-open to the ordinary file list, never to unverified old selection.
    // Retire only this exact pending object, not a successor close receipt.
    const timer = window.setTimeout(() => {
      if (expireClosedReviewSelection(pendingClosedSelection))
        redrawClosedSelection((n) => n + 1);
    }, 20000);
    return () => window.clearTimeout(timer);
  }, [pendingClosedSelection, waitingClosedSelection]);
  useLayoutEffect(() => {
    if (
      !panelActive ||
      !isSelectedPr ||
      detailsStale ||
      !details.data ||
      details.data.number !== number ||
      (targetDetails.isFetching &&
        !targetDetails.isError &&
        !targetDetails.isPaused)
    )
      return;
    const state = useUiStore.getState();
    const current = repoReviewDocument(
      details.data,
      repoPath,
      state.repoName ?? repoPath,
    );
    if (!current || documentId(current) !== state.workDocuments.activeId)
      return;
    if (
      targetDetails.isError ||
      targetDetails.isPaused ||
      details.data.filesUnknown ||
      details.data.filesTruncated ||
      !selectedRevisionStamp
    ) {
      const pending = peekClosedReviewSelection(current);
      if (pending && expireClosedReviewSelection(pending))
        redrawClosedSelection((n) => n + 1);
      return;
    }
    // A direct current file selection always wins over a remembered close.
    // Consume only after exact identity and the complete comparison settle.
    const saved = takeClosedReviewSelection(
      current,
      selectedRevisionStamp,
      details.data.files.map((file) => file.path),
    );
    if (selectedPath === null && saved !== null) {
      setSelectedPath(saved);
      setClosedFileRestore({
        path: saved,
        revision: selectedRevisionStamp,
        document: documentId(current),
      });
    }
  }, [`;
const PATH_HELPER_SET = /^\s*setSelectedPath\(path\);$/;

/** The file-pick pin's verdict over one component's source. */
function auditPaths(source, expected) {
  const text = source.replace(/\r\n/g, "\n");
  const problems = [];
  const helper = expected.scopedCommit
    ? COMMIT_PATH_HELPER
    : expected.closedRestore
      ? CLOSED_PATH_HELPER
      : PATH_HELPER;
  if (!helper.test(text)) problems.push("pickPath helper missing or reshaped");
  if (expected.closedRestore && text.split(CLOSED_RESTORE).length !== 2)
    problems.push(
      "closed MR restore must stay exact, silent and selection-safe",
    );
  if (expected.scopedCommit) {
    const flat = text.replace(/\s+/g, "");
    if (
      !flat.includes(
        "constsourceScope=JSON.stringify([repoPath,number,lens,commit.oid]);",
      ) ||
      !flat.includes(
        "constselectedPath=selectedFile?.scope===sourceScope?selectedFile.path:null;",
      ) ||
      !flat.includes(
        "consteffectivePath=selectedPath&&files.some((f)=>f.path===selectedPath)?selectedPath:(files[0]?.path??null);",
      )
    )
      problems.push(
        "commit selection must be exact scope with silent derived default",
      );
    if (
      (text.match(/\bsetSelectedFile\(/g) ?? []).length !== 1 ||
      /=\{setSelectedFile\}/.test(text)
    )
      problems.push("raw scoped file setter bypasses user helper");
    if (
      !/<CommitOverview\b[\s\S]*?onOpen=\{\(path\) => \{\s*if \(path\) pickPath\(path\);\s*setChangesScope\(commitScope\);\s*\}\}/.test(
        text,
      )
    )
      problems.push("only an explicit overview file pick may call pickPath");
    if (
      !/<CommitFilesRail\b[\s\S]*?onDiff=\{pickPath\}/.test(text) ||
      !/<CommitComments\b[\s\S]*?onSelectFile=\{pickPath\}/.test(text)
    )
      problems.push("shared rail or comments bypasses user helper");
  }
  const seen = expected.automatic.map(() => 0);
  for (const [i, line] of text.split("\n").entries()) {
    if (!/\bsetSelectedPath\(/.test(line)) continue;
    if (PATH_HELPER_SET.test(line)) continue;
    const at = expected.automatic.findIndex((re) => re.test(line));
    if (at === -1)
      problems.push(`raw setSelectedPath at line ${i + 1}: ${line.trim()}`);
    else seen[at] += 1;
  }
  for (const [i, n] of seen.entries())
    if (n !== 1) problems.push(`automatic site ${i}: ${n} matches`);
  if (/=\{setSelectedPath\}/.test(text))
    problems.push("a child receives the raw setter");
  const calls = (text.match(/\bpickPath\(/g) ?? []).length;
  if (calls !== expected.userCalls)
    problems.push(`pickPath calls: ${calls}, expected ${expected.userCalls}`);
  const props = (text.match(/=\{pickPath\}/g) ?? []).length;
  if (props !== expected.userProps)
    problems.push(`pickPath props: ${props}, expected ${expected.userProps}`);
  return problems;
}

// Every call a child makes through the prop it is handed `pickPath` on.
const PICK_PROP_CHILDREN = {
  "src/features/pulls/PrFilesTree.tsx": {
    prop: "onSelectPath",
    calls: [/^\s*onSelectPath\(row\.item\.path\);$/],
  },
  "src/features/pulls/PrChangedFilesNav.tsx": {
    prop: "onSelectPath",
    calls: [
      /^\s*onSelectPath\(previousPath\);$/,
      /^\s*onSelectPath\(nextPath\);$/,
    ],
  },
  "src/features/pulls/CommitComments.tsx": {
    prop: "onSelectFile",
    calls: [/^\s*onClick=\{\(\) => onSelectFile\(path\)\}$/],
  },
  "src/features/history/CommitFilesRail.tsx": {
    prop: "onDiff",
    calls: [/^\s*onDiff\(path\);$/],
  },
  "src/features/history/HistoryCommitOverview.tsx": {
    prop: "onOpen",
    calls: [
      /^\s*onOpen\(path\);$/,
      /^\s*onClick=\{\(\) => onOpen\(file\.path\)\}$/,
      /^\s*onClick=\{\(\) => onOpen\(\)\}$/,
    ],
  },
};

/** Problems with a child's calls through its pick prop: each must be one of
 *  the listed user routes, each route present exactly once. */
function auditChild(source, { prop, calls }) {
  const text = source.replace(/\r\n/g, "\n");
  const problems = [];
  const seen = calls.map(() => 0);
  for (const [i, line] of text.split("\n").entries()) {
    if (!line.includes(`${prop}(`)) continue;
    const at = calls.findIndex((re) => re.test(line));
    if (at === -1) problems.push(`unlisted ${prop} call at line ${i + 1}`);
    else seen[at] += 1;
  }
  for (const [i, n] of seen.entries())
    if (n !== 1) problems.push(`${prop} route ${i}: ${n} matches`);
  return problems;
}

for (const [file, expected] of Object.entries(FILE_PICKS)) {
  test(`${file}: user file picks note interaction, automatic ones stay silent`, () => {
    assert.deepEqual(auditPaths(read(file), expected), []);
  });
}

for (const [file, spec] of Object.entries(PICK_PROP_CHILDREN)) {
  test(`${file}: ${spec.prop} is called only from user routes`, () => {
    assert.deepEqual(auditChild(read(file), spec), []);
  });
}

test("PrFilesPane routes tree picks through its user selection handler", () => {
  const text = read("src/features/pulls/RemotePrViewParts.tsx");
  assert.match(text, /<PrFilesTree\b[\s\S]*?onSelectPath=\{selectFile\}/);
  assert.deepEqual(
    auditChild(text, {
      prop: "onSelectPath",
      calls: [
        // Tree, toolbar, import and history selections share one user route.
        /^\s*if \(visit\.kind === "change"\) onSelectPath\(visit\.path\);$/,
      ],
    }),
    [],
  );
});

test("accepted source-only and local file choices retire pending close without a changed-path write", () => {
  const text = read("src/features/pulls/RemotePrViewParts.tsx");
  assert.match(
    text,
    /if \(visit\.kind === "change"\) onSelectPath\(visit\.path\);\s*else onNonChangedUserNavigation\?\.\(\);/,
  );
  assert.match(
    text,
    /if \(!localWorktree\.status\.entries\.some\(\(entry\) => entry\.path === path\)\)\s*return;[\s\S]*?noteUserInteraction\(\);\s*onNonChangedUserNavigation\?\.\(\);\s*setLocalSelection\(/,
  );
  assert.equal(
    (text.match(/onNonChangedUserNavigation\?\.\(\);/g) ?? []).length,
    2,
  );
});
test("MR import activation claims the navigation epoch before snapshot reads", () => {
  const text = read("src/features/pulls/usePrImportNavigation.ts");
  assert.match(
    text,
    /noteUserInteraction\(\);\s*const epoch = useUiStore\.getState\(\)\.interactionEpoch;[\s\S]*?await queryClient\.fetchQuery/,
  );
  assert.match(text, /useUiStore\.getState\(\)\.interactionEpoch === epoch/);
});

test("mutation control: a reverted file row click fails the pin", () => {
  const file = "src/features/pulls/PrCommitDetail.tsx";
  const source = read(file);
  const reverted = source.replace(
    "onDiff={pickPath}",
    "onDiff={setSelectedPath}",
  );
  assert.notEqual(reverted, source, "mutation target not found");
  assert.notDeepEqual(auditPaths(reverted, FILE_PICKS[file]), []);
});

test("mutation control: a noting PR-change reset fails the pin", () => {
  const file = "src/features/pulls/RemotePrView.tsx";
  const source = read(file);
  const noted = source.replace("setSelectedPath(null);", "pickPath(null);");
  assert.notEqual(noted, source, "mutation target not found");
  assert.notDeepEqual(auditPaths(noted, FILE_PICKS[file]), []);
});

test("mutation control: closed MR restore remains silent, exact and does not override a user pick", () => {
  const file = "src/features/pulls/RemotePrView.tsx";
  const source = read(file).replace(/\r\n/g, "\n");
  const mutations = [
    [
      "    useUiStore.getState().noteUserInteraction();\n    const doc = savedDocument();",
      "    const doc = savedDocument();",
    ],
    ["    if (doc) forgetClosedReviewSelection(doc);", ""],
    ["    setClosedFileRestore(null);", ""],
    ["    selectedPath === null &&", ""],
    [
      "    documentId(closeOwner) === useUiStore.getState().workDocuments.activeId",
      "    true",
    ],
    ["    !targetDetails.isPaused;", "    true;"],
    ["expireClosedReviewSelection(pendingClosedSelection)", "true"],

    ["revision: selectedRevisionStamp,", "revision: 'foreign',"],
    ["      setSelectedPath(saved);", "      pickPath(saved);"],
    ["if (selectedPath === null && saved !== null) {", "if (saved !== null) {"],
    [
      "if (!current || documentId(current) !== state.workDocuments.activeId)",
      "if (!current)",
    ],
    [
      "      selectedRevisionStamp,\n      details.data.files.map((file) => file.path),",
      "      null,\n      details.data.files.map((file) => file.path),",
    ],
  ];
  for (const [before, after] of mutations) {
    const changed = source.replace(before, after);
    assert.notEqual(changed, source, "mutation target not found");
    assert.notDeepEqual(auditPaths(changed, FILE_PICKS[file]), []);
  }
});

test("mutation control: a noting conflict walk fails the pin", () => {
  const file = "src/features/pulls/ResolveConflictsView.tsx";
  const source = read(file);
  const noted = source.replace(
    "setSelectedPath(walkActive);",
    "pickPath(walkActive);",
  );
  assert.notEqual(noted, source, "mutation target not found");
  assert.notDeepEqual(auditPaths(noted, FILE_PICKS[file]), []);
});

test("mutation control: a file helper that skips the note fails the pin", () => {
  const file = "src/features/pulls/ResolveRemotePrView.tsx";
  const source = read(file).replace(/\r\n/g, "\n");
  const silent = source.replace(
    "    useUiStore.getState().noteUserInteraction();\n    setSelectedPath(path);",
    "    setSelectedPath(path);",
  );
  assert.notEqual(silent, source, "mutation target not found");
  assert.notDeepEqual(auditPaths(silent, FILE_PICKS[file]), []);
});

test("mutation control: an automatic call through a child's pick prop fails the pin", () => {
  const file = "src/features/pulls/PrFilesTree.tsx";
  const source = read(file).replace(/\r\n/g, "\n");
  const auto = source.replace(
    "  const onListKeyDown = listKeyboardNav({",
    "  if (files[0]) onSelectPath(files[0].path);\n  const onListKeyDown = listKeyboardNav({",
  );
  assert.notEqual(auto, source, "mutation target not found");
  assert.notDeepEqual(auditChild(auto, PICK_PROP_CHILDREN[file]), []);
});

test("mutation control: AI Findings View Review result must note interaction", () => {
  const file = "src/features/pulls/RemotePrView.tsx";
  const source = read(file);
  const silent = source.replace(
    'onReview={() => pickSection("review")}',
    'onReview={() => setSection("review")}',
  );
  assert.notEqual(silent, source, "mutation target not found");
  assert.notDeepEqual(audit(silent, VIEWS[file]), []);
});

test("MR scoped commit file selection rejects automatic, foreign and unnoted picks", () => {
  const file = "src/features/pulls/PrCommitDetail.tsx",
    source = read(file),
    expected = FILE_PICKS[file];
  assert.deepEqual(auditPaths(source, expected), []);
  for (const [from, to] of [
    ["if (path) pickPath(path);", 'pickPath(effectivePath ?? "");'],
    [
      "setSelectedFile({ scope: sourceScope, path });",
      'setSelectedFile({ scope: "foreign", path });',
    ],
    [
      "    useUiStore.getState().noteUserInteraction();\n    pickSource(null);",
      "    pickSource(null);",
    ],
    [
      "const sourceScope = JSON.stringify([repoPath, number, lens, commit.oid]);",
      "const sourceScope = JSON.stringify([repoPath, number]);",
    ],
    [
      "setChangesScope(commitScope);",
      'setSelectedFile({ scope: sourceScope, path: files[0]?.path ?? "" });\n            setChangesScope(commitScope);',
    ],
  ]) {
    assert.equal(source.split(from).length, 2, `mutation anchor ${from}`);
    assert.notDeepEqual(
      auditPaths(source.replace(from, to), expected),
      [],
      `mutation escaped ${to}`,
    );
  }
});

test("shared commit rail forwards only the PrFilesTree user's changed-file pick", () => {
  const source = read("src/features/history/CommitFilesRail.tsx");
  const route =
    /onSelectPath=\{\(path\) => \{\s*if \(changed\.has\(path\)\) \{\s*onSource\(null\);\s*onDiff\(path\);\s*\} else if \(showingAll\) onSource\(path\);\s*\}\}/;
  assert.match(source, route);
  const mutant = source.replace("if (changed.has(path)) {", "if (true) {");
  assert.notEqual(mutant, source);
  assert.doesNotMatch(mutant, route);
});
