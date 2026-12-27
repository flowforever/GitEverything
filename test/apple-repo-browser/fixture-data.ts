import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { AgentFileEvent } from "@/features/agent-progress/activity";
import type {
  Branch,
  CommitSummary,
  FileEntry,
  ForgeImplemented,
  ForgeStatus,
  PrInfo,
  StashEntry,
} from "@/lib/git/types";
import type { UserWorktree } from "@/lib/git/worktree";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import type { RepoTab } from "@/lib/stores/ui";
import { THEME_ORDER } from "@/lib/theme";
import { installTransport } from "@/lib/transport";

export const params = new URLSearchParams(location.search);
const loadingDemo = params.has("loading");
const mutationDemo = params.has("git-mutation");
const followDemo = params.has("follow-e2e");
const worktreeCreateDemo = params.has("worktree-create-e2e");
const branchStashDemo = params.has("branch-stash-e2e");
const syncDemo = params.has("sync-e2e");
const syncPhase = params.get("sync-e2e");
const historyDemo = params.has("history-e2e");
const compareDemo = params.has("compare-e2e");
const exactDiffDemo = params.has("diff-exact-e2e");
const loadingGate = loadingDemo
  ? new Promise<void>((resolve) =>
      window.addEventListener("fixture-release-loading", () => resolve(), {
        once: true,
      }),
    )
  : Promise.resolve();
export const initialTab: RepoTab =
  params.get("mode") === "changes"
    ? "changes"
    : params.get("mode") === "pulls"
      ? "pulls"
      : params.get("mode") === "worktrees"
        ? "worktrees"
        : params.get("mode") === "history"
          ? "history"
          : "tags";
const mainRepo = "/synthetic/orbit-ui";
export const repo =
  branchStashDemo || worktreeCreateDemo
    ? mainRepo
    : "/synthetic/orbit-ui/.worktrees/nav";
export const settings = {
  ...DEFAULT_SETTINGS,
  autoCheckUpdates: false,
  ...(exactDiffDemo
    ? {
        diffViewMode: "split" as const,
        autoFetch: false,
        diffFileListCollapsed: false,
      }
    : {}),
  ...(syncDemo ? { autoFetch: false, autoStashOnPull: false } : {}),
  ...(branchStashDemo ? { autoFetch: false, reapplyStashOnSwitch: false } : {}),
  theme:
    THEME_ORDER.find((t) => t === params.get("palette")) ??
    DEFAULT_SETTINGS.theme,
};
const now = Date.now();
const names = ["Maya", "Sam", "Nora", "Alex"];
const hashes = [
  "a13b92e",
  "6d1ea77",
  "43c42b9",
  "b18f39d",
  "a96e77c",
  "53d8b0e",
  "2d9c81e",
  "e6a20c3",
].map((prefix) => prefix.padEnd(40, "1"));
const subjects = [
  "Resolve workspace entry against source mapping",
  "Add regression for unbuilt packages",
  "Merge feature/file-tree into master",
  "Preserve search state across tabs",
  "Fix highlighting in unchanged files",
  "Improve package definition navigation",
  "Refine Markdown preview toolbar",
  "Simplify local workspace index",
];
const commits: CommitSummary[] = hashes.map((hash, i) => ({
  hash,
  subject: subjects[i],
  author: names[i % names.length],
  authorEmail: "",
  date: new Date(now - (i + 1) * 3600000).toISOString(),
  tags: i === 2 ? ["v1.8.2"] : [],
  isMerge: i === 2,
  parents:
    i === 2
      ? [hashes[3], hashes[4]]
      : i === 3
        ? [hashes[5]]
        : i + 1 < hashes.length
          ? [hashes[i + 1]]
          : [],
}));
// Separate history-only fixture: 205 records force the actual second page.
const deepHistoryHash = "deadbeef".padEnd(40, "4");
const deepHistorySubject = "E2E deep unique commit";
const extraHistory = Array.from({ length: 197 }, (_, index) => ({
  ...commits[0],
  hash:
    index === 195
      ? deepHistoryHash
      : `700000${index.toString(16).padStart(4, "0")}`.padEnd(40, "5"),
  subject:
    index === 195 ? deepHistorySubject : `E2E historical change ${index}`,
  date: new Date(now - (index + 9) * 3600000).toISOString(),
  tags: [],
  isMerge: false,
  parents: [] as string[],
}));
const historyRecords = historyDemo
  ? [...commits, ...extraHistory].map((commit, index, records) => ({
      ...commit,
      parents: records[index + 1] ? [records[index + 1].hash] : [],
    }))
  : commits;
// Strict synthetic snapshot rows for all four change kinds. Deliberately
// different working/index and older commit/parent bytes prevent a cached
// working-tree answer from satisfying the Commit Detail test by accident.
const exactCommit = hashes[1];
const exactDiffRows = [
  {
    path: "diff-added.txt",
    oldPath: null,
    kind: "added" as const,
    staged: true,
    added: 2,
    deleted: 0,
  },
  {
    path: "diff-deleted.txt",
    oldPath: "diff-deleted.txt",
    kind: "deleted" as const,
    staged: true,
    added: 0,
    deleted: 1,
  },
  {
    path: "diff-modified.txt",
    oldPath: "diff-modified.txt",
    kind: "modified" as const,
    staged: false,
    added: 2,
    deleted: 2,
  },
  {
    path: "diff-renamed.txt",
    oldPath: "diff-before.txt",
    kind: "renamed" as const,
    staged: true,
    added: 2,
    deleted: 2,
  },
];
const exactDiffStats = exactDiffRows.map(({ path, added, deleted }) => ({
  path,
  added,
  deleted,
  isBinary: false,
  binaryKind: null,
}));
type ExactDiffRow = (typeof exactDiffRows)[number];
const exactReadLog: Array<{ command: string; payload: unknown }> = [];
const exactDiffViolation = (message: string): never => {
  document.documentElement.dataset.fixtureExactDiffViolation = [
    document.documentElement.dataset.fixtureExactDiffViolation,
    message,
  ]
    .filter(Boolean)
    .join("; ");
  throw new Error(message);
};
function exactRead(command: string, payload: unknown) {
  if ((payload as { repoPath?: string })?.repoPath !== repo)
    return exactDiffViolation("wrong exact repo " + command);
  exactReadLog.push({ command, payload });
  document.documentElement.dataset.fixtureExactDiffReads =
    JSON.stringify(exactReadLog);
}
function exactText(
  row: ExactDiffRow,
  side: "old" | "new",
  scope: "working" | "commit",
) {
  if (row.kind === "added")
    return side === "old"
      ? null
      : `${scope} created one\n${scope} created two\n`;
  if (row.kind === "deleted")
    return side === "new" ? null : `${scope} removed one\n`;
  return (
    Array.from({ length: 12 }, (_, i) =>
      i === 1 || i === 10
        ? `${scope} ${side} ${row.kind} line-${i + 1}`
        : `${scope} shared ${row.kind} line-${i + 1}`,
    ).join("\n") + "\n"
  );
}
function exactFileDiff(row: ExactDiffRow, scope: "working" | "commit") {
  const before = exactText(row, "old", scope),
    after = exactText(row, "new", scope);
  const oldPath = row.oldPath ?? row.path;
  const rename =
    row.kind === "renamed"
      ? `similarity index 61%\nrename from ${oldPath}\nrename to ${row.path}\n`
      : "";
  const mode =
    row.kind === "added"
      ? "new file mode 100644\n"
      : row.kind === "deleted"
        ? "deleted file mode 100644\n"
        : "";
  const hunk =
    row.kind === "added"
      ? `@@ -0,0 +1,2 @@\n+${scope} created one\n+${scope} created two\n`
      : row.kind === "deleted"
        ? `@@ -1 +0,0 @@\n-${scope} removed one\n`
        : `@@ -1,3 +1,3 @@\n ${scope} shared ${row.kind} line-1\n-${scope} old ${row.kind} line-2\n+${scope} new ${row.kind} line-2\n ${scope} shared ${row.kind} line-3\n@@ -10,3 +10,3 @@\n ${scope} shared ${row.kind} line-10\n-${scope} old ${row.kind} line-11\n+${scope} new ${row.kind} line-11\n ${scope} shared ${row.kind} line-12\n`;
  return {
    filePath: row.path,
    ...(row.kind === "renamed" ? { oldPath } : {}),
    isBinary: false,
    isTruncated: false,
    undecodable: false,
    text: `diff --git a/${oldPath} b/${row.path}\n${mode}${rename}--- ${before === null ? "/dev/null" : "a/" + oldPath}\n+++ ${after === null ? "/dev/null" : "b/" + row.path}\n${hunk}`,
  };
}
const historyReads: Array<{ command: string; payload: unknown }> = [];
function recordHistoryRead(command: string, payload: unknown) {
  if (!historyDemo) return;
  const { repoPath } = payload as { repoPath?: string };
  if (repoPath !== repo) throw new Error("Unexpected history checkout");
  historyReads.push({ command, payload });
  document.documentElement.dataset.fixtureHistoryReads =
    JSON.stringify(historyReads);
}
function exactHistoryCommit(hash?: string) {
  const commit = historyRecords.find((candidate) => candidate.hash === hash);
  if (historyDemo && !commit)
    throw new Error("Unexpected exact history hash: " + hash);
  return commit ?? commits[0];
}
const compareBranches: Branch[] = [
  "feat/nav",
  "master",
  "release/next",
  "release/next-hotfix",
  "archived/hidden",
  "gd/session/hidden",
].map((name, index) => ({
  name,
  isCurrent: index === 0,
  archived: name === "archived/hidden",
  lastCommitDate: new Date(now - index * 60000).toISOString(),
  upstream: null,
  upstreamAhead: 0,
  upstreamBehind: 0,
  upstreamGone: false,
  upstreamRemote: null,
  upstreamRemoteRef: null,
  keepLocal: false,
  upstreamIsRemoteDefault: false,
}));
const compareReads: Array<{ command: string; payload: unknown }> = [];
const compareWriteAttempts: string[] = [];
function recordCompareRead(command: string, payload: unknown) {
  if (!compareDemo) return;
  const { repoPath } = payload as { repoPath?: string };
  if (repoPath !== repo) throw new Error("Unexpected compare repository");
  compareReads.push({ command, payload });
  document.documentElement.dataset.fixtureCompareReads =
    JSON.stringify(compareReads);
}
function compareFixtureTarget(args: { base?: string; compare?: string }) {
  if (
    !compareDemo ||
    !["master", "release/next"].includes(args.base ?? "") ||
    args.compare !== "feat/nav"
  )
    throw new Error("Unexpected exact compare refs");
  return args.base === "master"
    ? {
        path: demoPaths[1],
        content: "masterCompareOnly",
        ahead: { ...commits[0], subject: "E2E master compare ahead" },
        behind: { ...commits[1], subject: "E2E master compare behind" },
        mergeBase: hashes[3],
      }
    : {
        path: demoPaths[0],
        content: "releaseNextCompareOnly",
        ahead: { ...commits[2], subject: "E2E release compare ahead" },
        behind: { ...commits[4], subject: "E2E release compare behind" },
        mergeBase: hashes[5],
      };
}
const tagRows = commits.map((commit, i) => ({
  name: "v1.8." + (8 - i),
  target: commit.hash,
  subject: commit.subject,
  date: commit.date,
  annotated: false,
}));
const trees: UserWorktree[] = (
  branchStashDemo || worktreeCreateDemo
    ? [
        [repo, "feat/nav", true],
        ["/synthetic/orbit-ui/.worktrees/search", "feat/search", false],
      ]
    : [
        [repo, "feat/nav", false],
        ["/synthetic/orbit-ui/.worktrees/search", "feat/search", false],
        ["/synthetic/orbit-ui/.worktrees/markdown", "feat/markdown", false],
        [mainRepo, "master", true],
      ]
).map(([path, branch, isMain], i) => ({
  path: String(path),
  branch: String(branch),
  isMain: Boolean(isMain),
  head: hashes[i],
  isDetached: false,
  isLocked: false,
  lockReason: "",
  lastActivityMs: now - (i + 1) * 60000,
  headCommitMs: now - (i + 1) * 3600000,
}));
if (params.has("paging")) {
  trees.push(
    ...Array.from({ length: 17 }, (_, index) => ({
      ...trees[1],
      path: `/synthetic/orbit-ui/.worktrees/sample-${index + 1}`,
      branch: `feat/sample-${index + 1}`,
      headCommitMs: now - (index + 6) * 3600000,
    })),
  );
}
const createdBranch = "feat/e2e-new";
const createdPath = "/synthetic/isolated/linked-e2e";
const createdHead = hashes[2];
const worktreeCreateCalls: Array<{
  command: string;
  payload: unknown;
  outcome: string;
}> = [];
function recordWorktreeCreate(
  command: string,
  payload: unknown,
  outcome: string,
) {
  worktreeCreateCalls.push({ command, payload, outcome });
  document.documentElement.dataset.fixtureWorktreeCreateCalls =
    JSON.stringify(worktreeCreateCalls);
}
function worktreeAt(path?: string) {
  const tree = trees.find((w) => w.path === path);
  if (!tree) throw new Error("Unknown synthetic checkout " + path);
  return tree;
}
const forge: ForgeStatus = {
  provider: "gitlab",
  host: "git.example.test",
  login: "maya",
  repo: "team/orbit-ui",
  installed: true,
  authenticated: true,
  capabilities: {
    pullRequests: true,
    draftPrs: true,
    issues: true,
    labels: true,
    milestones: true,
    reactions: true,
    discussions: true,
    stars: true,
    ci: true,
    webhooks: true,
    approvals: true,
    securityFindings: true,
  },
  implemented: { pullRequests: true } as ForgeImplemented,
};
const prs: PrInfo[] = subjects.map((title, i) => ({
  number: 142 - i,
  url: "https://git.example.test/team/orbit-ui/-/merge_requests/" + (142 - i),
  title,
  baseRefName: i === 2 ? "release/next" : "master",
  headRefName: "feat/" + (i + 1),
  isDraft: false,
  state: "OPEN",
  author: { login: names[i % names.length] },
  labels: [],
  createdAt: new Date(now - 3600000).toISOString(),
  updatedAt: new Date(now - (i + 1) * 60000).toISOString(),
  headSha: hashes[i],
}));
export const demoPaths = exactDiffDemo
  ? (["diff-added.txt", "diff-modified.txt"] as const)
  : (["src/navigation/resolve.ts", "src/navigation/source-map.ts"] as const);
const followExtraPath = "src/navigation/follow-extra.ts";
const files = [
  { path: demoPaths[0], added: 4, deleted: 2, isBinary: false },
  { path: demoPaths[1], added: 4, deleted: 2, isBinary: false },
  ...(followDemo
    ? [{ path: followExtraPath, added: 4, deleted: 2, isBinary: false }]
    : []),
];
const entries: FileEntry[] = files.map(({ path }) => ({
  path,
  staged: null,
  unstaged: "modified",
}));
const status = {
  branch: {
    name: "feat/nav",
    oid: hashes[0],
    detached: false,
    upstream: "origin/feat/nav",
    ahead: 0,
    behind: 0,
    upstreamGone: false,
    upstreamRemote: "origin",
    upstreamBranch: "feat/nav",
    pushNameMismatch: false,
    upstreamIsRemoteDefault: false,
    pushRemote: "origin",
    pushBranch: "feat/nav",
  },
  entries: followDemo
    ? entries.filter((entry) => entry.path === demoPaths[1])
    : (mutationDemo || params.has("docs")) && initialTab === "changes"
      ? entries
      : [],
};
if (exactDiffDemo)
  status.entries = exactDiffRows.map((r) => ({
    path: r.path,
    ...(r.kind === "renamed" ? { origPath: r.oldPath! } : {}),
    staged: r.staged ? r.kind : null,
    unstaged: r.staged ? null : r.kind,
  }));
// Independent main-workspace fixture, not the production Git state. A dirty
// checkout first refuses carry-over, then only the exact explicit compound
// switch can land. Stash records retain their commit identity and file data.
const branchNextTip = "feed1234".padEnd(40, "7");
const fixtureStashSha = "5a5a55aa".padEnd(40, "8");
const branchStashCalls: Array<{
  command: string;
  payload: unknown;
  outcome: string;
  state: unknown;
}> = [];
const branchStashReads: Array<{ command: string; payload: unknown }> = [];
let fixtureStashes: StashEntry[] = [];
let fixtureStashedEntries: FileEntry[] = [];
if (branchStashDemo) {
  status.branch = {
    ...status.branch,
    upstream: "",
    upstreamRemote: "",
    upstreamBranch: "",
    pushRemote: "",
    pushBranch: "",
  };
}
function branchStashSnapshot() {
  return {
    head: status.branch,
    entries: status.entries,
    stashes: fixtureStashes,
    worktrees: trees,
  };
}
function requireBranchStashRepo(args: { repoPath?: string }) {
  if (!branchStashDemo || args?.repoPath !== repo)
    throw new Error("Unexpected main checkout for branch/stash");
}
function noteBranchStashRead(command: string, payload: unknown) {
  requireBranchStashRepo(payload as { repoPath?: string });
  branchStashReads.push({ command, payload });
  document.documentElement.dataset.fixtureBranchStashReads =
    JSON.stringify(branchStashReads);
}
function noteBranchStash(command: string, payload: unknown, outcome: string) {
  branchStashCalls.push({
    command,
    payload,
    outcome,
    state: structuredClone(branchStashSnapshot()),
  });
  document.documentElement.dataset.fixtureBranchStashCalls =
    JSON.stringify(branchStashCalls);
}
function branchStashBranches(): Branch[] {
  return ["feat/nav", "feat/next", "master", "feat/search"].map((name) => ({
    name,
    isCurrent: name === status.branch.name,
    upstream: null,
    lastCommitDate: new Date(now).toISOString(),
    archived: false,
    upstreamAhead: 0,
    upstreamBehind: 0,
    upstreamGone: false,
    upstreamRemote: null,
    upstreamRemoteRef: null,
    keepLocal: false,
    upstreamIsRemoteDefault: false,
  }));
}
// Strict synthetic sync boundary. Returned status (not a UI store override)
// represents HEAD, the local tracking ref, and a remote ref. Local modifications
// stay intact; success and refusal paths change only the specified refs.
const syncRemoteTip = "f00dbabe".padEnd(40, "2");
const syncLocalTip = "cafe9876".padEnd(40, "3");
let syncTrackingTip = hashes[0];
let syncActualRemoteTip = syncRemoteTip;
let fetchAttempts = 0;
let pushAttempts = 0;
let syncStashRuns = 0;
const syncCalls: unknown[] = [];
if (syncDemo && syncPhase !== "pull") {
  status.branch = {
    ...status.branch,
    oid: syncLocalTip,
    ahead: 1,
    behind: syncPhase === "diverged" ? 1 : 0,
    ...(syncPhase === "push"
      ? {
          upstream: "origin/review-nav",
          upstreamRemote: "origin",
          upstreamBranch: "review-nav",
          pushNameMismatch: true,
          pushRemote: "origin",
          pushBranch: "review-nav",
        }
      : {}),
  };
  syncActualRemoteTip = syncPhase === "diverged" ? syncRemoteTip : hashes[0];
  syncTrackingTip = syncActualRemoteTip;
}
function syncSnapshot() {
  return {
    head: status.branch,
    trackingTip: syncTrackingTip,
    remoteTip: syncActualRemoteTip,
    entries: status.entries,
    stashRuns: syncStashRuns,
  };
}
function recordSync(command: string, payload: unknown, outcome: string) {
  syncCalls.push({
    command,
    payload,
    outcome,
    state: structuredClone(syncSnapshot()),
  });
  document.documentElement.dataset.fixtureSyncCalls = JSON.stringify(syncCalls);
}
function requireSyncRepo(payload: { repoPath?: string }) {
  if (!syncDemo || payload?.repoPath !== repo)
    throw new Error("Unexpected sync checkout");
}
function syncBranchRows(): Branch[] {
  return [
    {
      name: status.branch.name,
      isCurrent: true,
      upstream: status.branch.upstream,
      lastCommitDate: new Date(now).toISOString(),
      archived: false,
      upstreamAhead: status.branch.ahead,
      upstreamBehind: status.branch.behind,
      upstreamGone: false,
      upstreamRemote: status.branch.upstreamRemote,
      upstreamRemoteRef: "refs/heads/" + status.branch.upstreamBranch,
      keepLocal: false,
      upstreamIsRemoteDefault: false,
    },
  ];
}
// A separate, explicitly opted-in synthetic backend for mutation journeys.
// It accepts only the exact fixture checkout and one exact path, and models
// only the wire boundary; native E2E independently proves real Git behavior.
const mutationTrace: Array<{ command: string; payload: unknown }> = [];
const fixtureCommitHash = "bead123".padEnd(40, "1");
function observeMutation(command: string, payload: unknown) {
  mutationTrace.push({ command, payload });
  document.documentElement.dataset.fixtureGitMutations =
    JSON.stringify(mutationTrace);
}
if (mutationDemo) document.documentElement.dataset.fixtureGitMutations = "[]";
// These records simulate backend observations, not the frontend's follow
// behavior. The real useFollowLatest hook must select and highlight each file.
const codex = {
  provider: "codex" as const,
  sessionId: "11111111-2222-4333-8444-555555555555",
  toolUseId: "synthetic-tool",
  worktreePath: repo,
  paths: [],
  status: "pending" as const,
  timestamp: now,
};
let events: AgentFileEvent[] =
  mutationDemo || syncDemo || branchStashDemo
    ? []
    : params.has("docs") && initialTab === "changes"
      ? [codex]
      : [
          { ...codex, paths: [demoPaths[0]] },
          ...(params.has("docs") && initialTab === "worktrees"
            ? [
                {
                  ...codex,
                  provider: "claude" as const,
                  sessionId: "synthetic-claude",
                  worktreePath: trees[1].path,
                  paths: ["src/search/index.ts"],
                },
              ]
            : []),
        ];
export function confirmDemoEdit(path: string) {
  if (!params.has("docs") || !demoPaths.some((candidate) => candidate === path))
    throw new Error("Unknown documentation edit");
  events = [
    ...events.filter(
      (event) => event.paths[0] !== path && event.paths.length > 0,
    ),
    {
      ...codex,
      paths: [path],
      toolUseId: path,
      status: "observed",
      timestamp: Date.now(),
    },
  ];
}
// Independent Follow Latest journey. Events and Git state change separately;
// only the real app's IPC polling/refetch can observe them. No fixture writes
// to React/query state, no forced selection, and no artificial hold interval.
let followObservation = "initial";
let followGitState = "initial";
if (followDemo) {
  window.addEventListener("e2e-follow-backend", (incoming) => {
    const action = (incoming as CustomEvent<string>).detail;
    const batch = [demoPaths[0], followExtraPath];
    if (action === "pending" && followObservation === "initial") {
      events = [
        {
          ...codex,
          paths: batch,
          toolUseId: "follow-two-file-batch",
          status: "pending",
          timestamp: Date.now(),
        },
      ];
      followObservation = action;
    } else if (action === "reported" && followObservation === "pending") {
      events = [
        {
          ...codex,
          paths: batch,
          toolUseId: "follow-two-file-batch",
          status: "reported",
          timestamp: Date.now(),
        },
      ];
      followObservation = action;
    } else if (
      action === "git-changed" &&
      followObservation === "reported" &&
      followGitState === "initial"
    ) {
      status.entries = [...entries];
      followGitState = action;
    } else if (
      action === "disabled-event" &&
      followGitState === "git-changed"
    ) {
      events = [
        {
          ...codex,
          paths: [followExtraPath],
          toolUseId: "disabled-tool",
          status: "observed",
          timestamp: Date.now(),
        },
      ];
      followObservation = action;
    } else if (
      action === "new-event" &&
      followObservation === "disabled-event"
    ) {
      events = [
        {
          ...codex,
          paths: [demoPaths[0]],
          toolUseId: "new-tool",
          status: "observed",
          timestamp: Date.now(),
        },
      ];
      followObservation = action;
    } else {
      throw new Error(
        "Unexpected Follow Latest synthetic backend sequence: " + action,
      );
    }
  });
}

function sourceLines(file: string) {
  const sourceMap = file === demoPaths[1];
  const name = sourceMap
    ? "mapPackageSource"
    : file === followExtraPath
      ? "followExtraPackage"
      : "resolvePackage";
  return [
    'import { join } from "./path";',
    "",
    "export interface PackageEntry {",
    "  name: string;",
    "  root: string;",
    "  source?: string;",
    "}",
    "",
    "export function " + name + "(entry: PackageEntry) {",
    "  const base = entry.root;",
    '  const output = join(base, "es/index.js");',
    "  return output;",
    "}",
    "",
    "export function isWorkspace(entry: PackageEntry) {",
    "  return entry.root.length > 0;",
    "}",
    "",
    "export function normalizeName(name: string) {",
    "  return name.trim().toLowerCase();",
    "}",
  ];
}
function updatedSource(file: string) {
  const lines = sourceLines(file);
  lines.splice(
    10,
    2,
    '  const source = entry.source ?? "src/index.ts";',
    "  const candidate = join(base, source);",
    "  if (isWorkspace(entry)) return candidate;",
    '  return join(base, "es/index.js");',
  );
  return lines;
}
function fileDiff(file: string) {
  const before = sourceLines(file),
    after = updatedSource(file);
  const lines = [
    "diff --git a/" + file + " b/" + file,
    "--- a/" + file,
    "+++ b/" + file,
    "@@ -1," + before.length + " +1," + after.length + " @@",
    ...before.slice(0, 10).map((line) => " " + line),
    ...before.slice(10, 12).map((line) => "-" + line),
    ...after.slice(10, 14).map((line) => "+" + line),
    ...before.slice(12).map((line) => " " + line),
  ];
  return {
    filePath: file,
    text: lines.join("\n") + "\n",
    isBinary: false,
    isTruncated: false,
  };
}

// All backend reads stay within this synthetic fixture. Writes and unknown
// production commands fail closed; the desktop app's Tauri plugin stores never
// reach the host machine.
mockWindows("main");
mockIPC(
  (command, args) => {
    if (command === "plugin:store|load") return 1;
    if (command === "plugin:store|get")
      return (args as { key?: string })?.key === "settings"
        ? [settings, true]
        : [null, false];
    if (command === "plugin:store|reload") return undefined;
    throw new Error("Unsupported synthetic plugin command: " + command);
  },
  { shouldMockEvents: true },
);
installTransport({
  async invoke<T>(command: string, payload?: unknown): Promise<T> {
    const args = payload as {
      filePath?: string;
      hash?: string;
      rev?: string | null;
      repoPath?: string;
      paths?: string[];
      title?: string;
      body?: string | null;
      amend?: boolean;
      expectedHead?: string | null;
      expectedBranch?: string | null;
      limit?: number;
      skip?: number;
      search?: string | null;
      prefix?: string;
      path?: string;
      base?: string;
      compare?: string;
      mode?: string;
      branch?: string | null;
      setUpstream?: boolean;
      force?: boolean;
      remote?: string | null;
      remoteBranch?: string | null;
      name?: string;
      reapply?: boolean;
      index?: number;
      pop?: boolean;
      sha?: string;
    };
    if (
      exactDiffDemo &&
      /^(?:forge_(?:pr_(?:comment|approve|unapprove|merge|close)|commit_comment)|git_(?:checkout|switch|reset|restore|stage|unstage|apply|commit$|commit_amend|fetch|pull|push|create|delete|worktree_(?:add|remove|move)|merge(?!_base)|rebase|cherry_pick|revert|discard|stash_(?:all|paths|pop|apply|drop)))/.test(
        command,
      )
    )
      return exactDiffViolation("unexpected Git/Forge write " + command);
    // Local comparison is read-only. Fail closed on any attempted Git write;
    // retain the trace even if its rejected promise is handled by the UI.
    if (
      compareDemo &&
      /^(git_(checkout|switch|reset|restore|stage|unstage|commit$|commit_amend|fetch|pull|push|create|delete|worktree_(add|remove|move)|merge(?!_base)|rebase|cherry_pick|revert|stash_(all|paths|pop|apply|drop)|discard))/.test(
        command,
      )
    ) {
      compareWriteAttempts.push(command);
      document.documentElement.dataset.fixtureCompareWrites =
        JSON.stringify(compareWriteAttempts);
      throw new Error("Compare fixture refused Git write: " + command);
    }
    if (
      loadingDemo &&
      ((initialTab === "changes" && command === "git_status") ||
        (initialTab === "pulls" && command === "forge_pr_list_page") ||
        (initialTab === "worktrees" && command === "git_worktree_list_user") ||
        (initialTab === "tags" && command === "git_list_tags") ||
        (initialTab === "history" && command === "git_log"))
    )
      await loadingGate;
    switch (command) {
      case "forge_status":
        return forge as T;
      case "forge_pr_list_page":
        return { rows: prs, capped: false } as T;
      case "gitlab_work_mr_statuses":
        return prs.map((pr, i) => ({
          url: pr.url,
          pipelineStatus: i === 2 ? "running" : "success",
          approved: false,
          myReview: i === 1 ? "lgtm" : null,
        })) as T;
      case "git_list_tags":
        recordHistoryRead(command, payload);
        return tagRows as T;
      case "git_worktree_add_user": {
        if (
          !worktreeCreateDemo ||
          args.repoPath !== repo ||
          args.path !== createdPath ||
          args.branch !== createdBranch ||
          (payload as { newBranch?: boolean }).newBranch !== true ||
          (payload as { baseRef?: string }).baseRef !== "release/next" ||
          trees.some((w) => w.path === createdPath)
        )
          throw new Error("Unexpected exact worktree create request");
        if (
          worktreeCreateCalls.filter((c) => c.command === command).length === 0
        ) {
          recordWorktreeCreate(command, payload, "refused");
          throw {
            kind: "git",
            message: "E2E creation refused: folder already exists",
            stderr: "E2E creation refused: folder already exists",
          };
        }
        trees.push({
          ...trees[1],
          path: createdPath,
          branch: createdBranch,
          head: createdHead,
          lastActivityMs: now,
          headCommitMs: now,
        });
        recordWorktreeCreate(command, payload, "created");
        return undefined as T;
      }
      case "validate_repo":
        if (!worktreeCreateDemo || args.path !== createdPath)
          throw new Error("Unexpected fixture validation");
        worktreeAt(args.path);
        recordWorktreeCreate(command, payload, "validated");
        return { root: args.path, name: "linked-e2e" } as T;
      case "git_worktree_list_user":
        if (worktreeCreateDemo) {
          worktreeAt(args.repoPath);
          document.documentElement.dataset.fixtureWorktreeList =
            JSON.stringify(trees);
        }
        if (branchStashDemo) noteBranchStashRead(command, payload);
        return structuredClone(trees) as T;
      case "git_status":
        if (exactDiffDemo) exactRead(command, payload);
        if (worktreeCreateDemo) {
          const tree = worktreeAt(args.repoPath);
          return {
            ...status,
            branch: { ...status.branch, name: tree.branch, oid: tree.head },
            entries: [],
          } as T;
        }

        if (branchStashDemo) {
          requireBranchStashRepo(args);
          document.documentElement.dataset.fixtureBranchStashRead =
            JSON.stringify(branchStashSnapshot());
        }
        if (compareDemo) {
          recordCompareRead(command, payload);
          document.documentElement.dataset.fixtureCompareHead = JSON.stringify(
            status.branch,
          );
        }
        if (syncDemo) {
          requireSyncRepo(args);
          document.documentElement.dataset.fixtureSyncRead = JSON.stringify(
            syncSnapshot(),
          );
        }
        if (followDemo) {
          if (args.repoPath !== repo)
            throw new Error("Unexpected Follow Latest repository");
          document.documentElement.dataset.followGitRead = JSON.stringify({
            observation: followObservation,
            state: followGitState,
            paths: status.entries.map((entry) => entry.path),
          });
        }
        return structuredClone(status) as T;
      case "read_repo_branch_rules":
        if (!mutationDemo && !branchStashDemo)
          throw new Error(
            "Unsupported synthetic repository command: " + command,
          );
        return null as T;
      case "git_stage":
      case "git_unstage": {
        if (
          !mutationDemo ||
          args.repoPath !== repo ||
          args.paths?.length !== 1 ||
          args.paths[0] !== ":(literal)" + demoPaths[0]
        )
          throw new Error("Unexpected fixture mutation path");
        const target = status.entries.find((e) => e.path === demoPaths[0]);
        if (
          !target ||
          (command === "git_stage"
            ? target.staged !== null
            : target.staged !== "modified")
        )
          throw new Error("Unexpected fixture index state");
        status.entries = status.entries.map((e) =>
          e.path !== demoPaths[0]
            ? e
            : {
                ...e,
                staged: command === "git_stage" ? "modified" : null,
                unstaged: command === "git_stage" ? null : "modified",
              },
        );
        observeMutation(command, payload);
        return undefined as T;
      }
      case "git_commit": {
        if (
          !mutationDemo ||
          args.repoPath !== repo ||
          args.title !== "E2E fixture commit" ||
          args.body !== null ||
          args.amend !== false ||
          args.expectedHead !== null ||
          args.expectedBranch !== null ||
          status.branch.oid !== hashes[0] ||
          status.entries
            .filter((e) => e.staged !== null)
            .map((e) => e.path)
            .join(",") !== demoPaths[0]
        )
          throw new Error("Unexpected fixture Commit arguments/index");
        status.entries = status.entries.filter((e) => e.staged === null);
        status.branch = { ...status.branch, oid: fixtureCommitHash };
        observeMutation(command, payload);
        return { hash: fixtureCommitHash, raced: null } as T;
      }
      case "git_log": {
        if (!historyDemo) return commits as T;
        recordHistoryRead(command, payload);
        if (
          args.limit !== 200 ||
          !Number.isInteger(args.skip) ||
          args.skip! < 0
        )
          throw new Error("Unexpected history paging");
        const matching = args.search
          ? historyRecords.filter((commit) =>
              commit.subject.toLowerCase().includes(args.search!.toLowerCase()),
            )
          : historyRecords;
        return matching.slice(args.skip, args.skip! + args.limit) as T;
      }
      case "git_find_commits_by_prefix":
        if (
          !historyDemo ||
          !args.prefix ||
          !/^[0-9a-f]{4,64}$/.test(args.prefix)
        )
          throw new Error("Unsupported synthetic prefix lookup");
        recordHistoryRead(command, payload);
        return historyRecords
          .filter((commit) => commit.hash.startsWith(args.prefix!))
          .map((commit) => ({ commit, onBranch: true })) as T;
      case "git_working_line_stats":
        if (exactDiffDemo) {
          exactRead(command, payload);
          return {
            staged: exactDiffStats.filter((_, i) => exactDiffRows[i].staged),
            unstaged: exactDiffStats.filter((_, i) => !exactDiffRows[i].staged),
          } as T;
        }
        return (
          mutationDemo || followDemo || branchStashDemo
            ? {
                staged: files.filter((f) =>
                  status.entries.some((e) => e.path === f.path && e.staged),
                ),
                unstaged: files.filter((f) =>
                  status.entries.some((e) => e.path === f.path && e.unstaged),
                ),
              }
            : { staged: [], unstaged: files }
        ) as T;
      case "git_diff_file":
        if (exactDiffDemo) {
          exactRead(command, payload);
          const r = exactDiffRows.find((r) => r.path === args.filePath);
          const p = payload as {
            staged: boolean;
            untracked: boolean;
            ignoreWhitespace: boolean;
          };
          if (
            !r ||
            p.staged !== r.staged ||
            p.untracked !== false ||
            p.ignoreWhitespace !== false
          )
            return exactDiffViolation(
              "wrong working diff " + JSON.stringify(payload),
            );
          return exactFileDiff(r, "working") as T;
        }
        return fileDiff(args.filePath ?? demoPaths[0]) as T;
      case "git_blame":
        if (
          !historyDemo ||
          args.rev !== deepHistoryHash ||
          args.path !== demoPaths[0]
        )
          throw new Error("Unexpected historical Blame revision/path");
        recordHistoryRead(command, payload);
        return [
          {
            lineNo: 1,
            hash: deepHistoryHash,
            author: "E2E Historical Author",
            time: Math.floor(now / 1000 - 3600),
            summary: deepHistorySubject,
            content: "const e2ePinnedHistoricalLine = true;",
          },
          {
            lineNo: 2,
            hash: historyRecords[204].hash,
            author: "E2E Prior Author",
            time: Math.floor(now / 1000 - 7200),
            summary: historyRecords[204].subject,
            content: "const e2eOlderLine = true;",
          },
        ] as T;
      case "git_commit_file_diff": {
        if (exactDiffDemo) {
          exactRead(command, payload);
          const r = exactDiffRows.find((r) => r.path === args.filePath);
          if (
            !r ||
            args.hash !== exactCommit ||
            (payload as { ignoreWhitespace: boolean }).ignoreWhitespace !==
              false
          )
            return exactDiffViolation(
              "wrong pinned commit diff " + JSON.stringify(payload),
            );
          return exactFileDiff(r, "commit") as T;
        }
        recordHistoryRead(command, payload);
        if (historyDemo) exactHistoryCommit(args.hash);
        const diff = fileDiff(args.filePath ?? demoPaths[0]);
        return (
          historyDemo &&
          args.hash === deepHistoryHash &&
          args.filePath === demoPaths[0]
            ? {
                ...diff,
                text: diff.text.replaceAll(
                  "resolvePackage",
                  "deepRevisionOnly",
                ),
              }
            : diff
        ) as T;
      }
      case "git_file_base64": {
        if (exactDiffDemo) {
          exactRead(command, payload);
          const scope =
            args.rev === exactCommit || args.rev === exactCommit + "~1"
              ? "commit"
              : "working";
          const r = exactDiffRows.find((r) =>
            [r.path, r.oldPath].includes(args.filePath ?? ""),
          );
          if (!r) return exactDiffViolation("unknown exact source path");
          const oldRev =
            scope === "commit" ? exactCommit + "~1" : r.staged ? "HEAD" : ":0";
          const newRev =
            scope === "commit" ? exactCommit : r.staged ? ":0" : null;
          const side =
            args.rev === oldRev ? "old" : args.rev === newRev ? "new" : null;
          if (
            !side ||
            args.filePath !== (side === "old" ? (r.oldPath ?? r.path) : r.path)
          )
            return exactDiffViolation(
              "wrong exact source revision/path " + JSON.stringify(payload),
            );
          const text = exactText(r, side, scope);
          return (
            text === null
              ? null
              : {
                  base64: btoa(text),
                  mime: null,
                  size: text.length,
                  tooLarge: false,
                }
          ) as T;
        }
        const file = args.filePath ?? demoPaths[0];
        const content =
          (args.rev === null ? updatedSource(file) : sourceLines(file)).join(
            "\n",
          ) + "\n";
        return {
          base64: btoa(content),
          mime: null,
          size: content.length,
          tooLarge: false,
        } as T;
      }
      case "git_commit_details": {
        if (exactDiffDemo) exactRead(command, payload);
        recordHistoryRead(command, payload);
        const commit = exactHistoryCommit(args.hash);
        return {
          ...commit,
          body:
            historyDemo && args.hash === deepHistoryHash
              ? "E2E exact historical revision body."
              : "Resolve source entries directly when generated output is absent.",
          committerDate: commit.date,
        } as T;
      }
      case "git_commit_parents":
        recordHistoryRead(command, payload);
        return (
          historyRecords.find(({ hash }) => hash === args.hash)?.parents ?? []
        ).map((hash) => ({
          hash,
          subject: historyRecords.find((c) => c.hash === hash)?.subject ?? "",
        })) as T;
      case "git_commit_files":
        if (exactDiffDemo) {
          exactRead(command, payload);
          if (args.hash !== exactCommit)
            return exactDiffViolation("wrong pinned commit inventory");
          return exactDiffStats as T;
        }
        recordHistoryRead(command, payload);
        if (historyDemo) exactHistoryCommit(args.hash);
        return files as T;
      case "git_commit_on_remote":
        return false as T;
      case "read_repo_ai_ignore":
      case "git_filter_ai_ignored":
      case "git_ai_ignore_verdicts":
      case "git_list_untracked":
        return [] as T;
      case "git_list_tracked":
        return demoPaths.map((path) => ({ path, undecodable: false })) as T;
      case "read_repo_syntax":
        return null as T;
      case "git_unpushed_count":
        return {
          count: 0,
          basis: "remotes",
          defaultBranch: "master",
          headOid: hashes[0],
        } as T;
      case "git_checkout_branch":
        requireBranchStashRepo(args);
        if (
          args.name !== "feat/next" ||
          status.branch.name !== "feat/nav" ||
          status.entries.length !== 2
        )
          throw new Error("Unexpected dirty checkout target");
        noteBranchStash(command, payload, "dirty-refused");
        throw {
          kind: "git",
          message: "git checkout refused",
          stderr:
            "error: Your local changes to the following files would be overwritten by checkout:\n src/navigation/resolve.ts\nPlease commit your changes or stash them before you switch branches.\nAborting",
        };
      case "git_switch_autostash":
        requireBranchStashRepo(args);
        if (
          args.name !== "feat/next" ||
          args.remote !== null ||
          args.reapply !== true ||
          status.branch.name !== "feat/nav" ||
          status.entries.length !== 2
        )
          throw new Error(
            "Unexpected stash-and-switch target/reapply decision",
          );
        status.branch = {
          ...status.branch,
          name: "feat/next",
          oid: branchNextTip,
        };
        trees[0] = { ...trees[0], branch: "feat/next", head: branchNextTip };
        noteBranchStash(command, payload, "reapplied");
        return { kind: "reapplied" } as T;
      case "git_stash_all":
        requireBranchStashRepo(args);
        if (
          status.branch.name !== "feat/next" ||
          status.entries.length !== 2 ||
          fixtureStashes.length !== 0
        )
          throw new Error("Unexpected stash state");
        fixtureStashedEntries = structuredClone(status.entries);
        fixtureStashes = [
          {
            index: 0,
            sha: fixtureStashSha,
            message: "WIP on feat/next: E2E exact stash",
            date: new Date(now).toISOString(),
          },
        ];
        status.entries = [];
        noteBranchStash(command, payload, "stashed");
        return undefined as T;
      case "git_stash_list":
        noteBranchStashRead(command, payload);
        return structuredClone(fixtureStashes) as T;
      case "git_orphaned_stash_files":
        noteBranchStashRead(command, payload);
        if (args.sha !== fixtureStashSha || fixtureStashes.length !== 1)
          throw new Error("Unexpected stash file identity");
        return files
          .filter((file) =>
            fixtureStashedEntries.some((entry) => entry.path === file.path),
          )
          .map((file) => ({
            ...file,
            binaryKind: null,
            untracked: false,
          })) as T;
      case "git_orphaned_stash_file_diff":
        noteBranchStashRead(command, payload);
        if (
          args.sha !== fixtureStashSha ||
          !fixtureStashedEntries.some(
            (entry) => entry.path === args.filePath,
          ) ||
          !args.filePath
        )
          throw new Error("Unexpected exact stash diff identity");
        return fileDiff(args.filePath) as T;
      case "git_stash_apply":
        requireBranchStashRepo(args);
        if (
          args.index !== 0 ||
          typeof args.pop !== "boolean" ||
          fixtureStashes[0]?.sha !== fixtureStashSha ||
          status.entries.length !== 0
        )
          throw new Error("Unexpected stash apply/pop request or dirty tree");
        status.entries = structuredClone(fixtureStashedEntries);
        if (args.pop) fixtureStashes = [];
        noteBranchStash(command, payload, args.pop ? "popped" : "applied");
        return undefined as T;
      case "git_discard_all":
        requireBranchStashRepo(args);
        if (
          status.branch.name !== "feat/next" ||
          fixtureStashes.length !== 1 ||
          status.entries.length !== 2
        )
          throw new Error("Unexpected discard all state");
        status.entries = [];
        noteBranchStash(command, payload, "discarded");
        return undefined as T;
      case "git_discard_paths": {
        requireBranchStashRepo(args);
        const discard = (
          payload as { paths: { path: string; untracked: boolean }[] }
        ).paths;
        if (
          status.branch.name !== "feat/next" ||
          fixtureStashes.length !== 0 ||
          status.entries.length !== 2 ||
          discard?.length !== 1 ||
          discard[0].path !== demoPaths[0] ||
          discard[0].untracked !== false
        )
          throw new Error("Unexpected discard selected file path");
        status.entries = status.entries.filter(
          (entry) => entry.path !== demoPaths[0],
        );
        noteBranchStash(command, payload, "discarded-one");
        return undefined as T;
      }
      case "git_fetch":
        requireSyncRepo(args);
        if (syncPhase !== "pull")
          throw new Error("Unexpected sync fetch phase");
        fetchAttempts += 1;
        if (fetchAttempts === 1) {
          recordSync(command, payload, "network-refused");
          throw {
            kind: "git",
            message: "Fetch failed: could not resolve host git.example.test",
            stderr: "fatal: Could not resolve host: git.example.test",
          };
        }
        if (fetchAttempts !== 2) throw new Error("Unexpected sync fetch retry");
        syncTrackingTip = syncActualRemoteTip;
        status.branch = { ...status.branch, behind: 1 };
        recordSync(command, payload, "fetched");
        return undefined as T;
      case "git_pull":
        requireSyncRepo(args);
        if (
          syncPhase !== "pull" ||
          args.mode !== "ffOnly" ||
          status.branch.behind !== 1
        )
          throw new Error("Unexpected fast-forward pull request");
        recordSync(command, payload, "dirty-refused");
        throw {
          kind: "git",
          message: "git pull refused",
          stderr:
            "error: Your local changes to the following files would be overwritten by merge:\n  src/navigation/resolve.ts\nPlease commit your changes or stash them before you merge.\nAborting",
        };
      case "git_pull_autostash":
        requireSyncRepo(args);
        if (
          syncPhase !== "pull" ||
          args.mode !== "ffOnly" ||
          status.branch.behind !== 1 ||
          syncStashRuns !== 0
        )
          throw new Error("Unexpected compound pull");
        syncStashRuns += 1;
        status.branch = { ...status.branch, oid: syncTrackingTip, behind: 0 };
        recordSync(command, payload, "reapplied");
        return { kind: "reapplied" } as T;
      case "git_push":
        requireSyncRepo(args);
        if (
          syncPhase !== "push" ||
          args.branch !== "feat/nav" ||
          args.remote !== "origin" ||
          args.remoteBranch !== "review-nav" ||
          args.setUpstream !== false ||
          args.force !== false
        ) {
          recordSync(command, payload, "unexpected-refused");
          throw new Error("Unexpected exact named push destination");
        }
        pushAttempts += 1;
        if (pushAttempts === 1) {
          recordSync(command, payload, "remote-refused");
          throw {
            kind: "git",
            message: "Push refused: remote branch advanced",
            stderr: "! [rejected] feat/nav -> review-nav (fetch first)",
          };
        }
        if (pushAttempts !== 2) throw new Error("Unexpected push retry");
        syncActualRemoteTip = syncTrackingTip = status.branch.oid;
        status.branch = { ...status.branch, ahead: 0 };
        recordSync(command, payload, "pushed");
        return "leaseAndIncludes" as T;
      case "git_op_state":
        if (!syncDemo && !branchStashDemo)
          throw new Error("Unsupported fixture op-state");
        if (branchStashDemo) requireBranchStashRepo(args);
        else requireSyncRepo(args);
        return {
          merging: false,
          rebasing: false,
          cherryPicking: false,
          reverting: false,
          editPaused: false,
          rebaseStop: null,
        } as T;
      case "git_branch_rewrite_status":
        requireSyncRepo(args);
        if (syncPhase !== "diverged" || args.branch !== "feat/nav")
          throw new Error("Unexpected branch rewrite probe");
        return {
          remoteRewritten: false,
          localOnly: 1,
          remoteOnly: 1,
          patchEqual: 0,
          upstream: status.branch.upstream,
          upstreamTip: syncTrackingTip,
          localTip: status.branch.oid,
        } as T;
      case "git_remote_url":
      case "git_remote_push_url":
        requireSyncRepo(args);
        if (!["origin", "upstream"].includes(args.name ?? ""))
          throw new Error("Unexpected sync remote");
        return `https://git.example.test/${args.name}/orbit-ui.git` as T;
      case "git_repo_identity":
        if (worktreeCreateDemo) worktreeAt(args.repoPath);
        return mainRepo as T;
      case "git_branches":
        if (worktreeCreateDemo) {
          const tree = worktreeAt(args.repoPath);
          return [
            ...compareBranches,
            ...trees
              .filter((w) => !compareBranches.some((b) => b.name === w.branch))
              .map((w) => ({ ...compareBranches[0], name: w.branch })),
          ].map((b) => ({ ...b, isCurrent: b.name === tree.branch })) as T;
        }
        recordCompareRead(command, payload);
        return (
          compareDemo
            ? compareBranches
            : syncDemo
              ? syncBranchRows()
              : branchStashDemo
                ? branchStashBranches()
                : []
        ) as T;
      case "git_remote_branches":
        return (
          syncDemo
            ? [
                {
                  name: status.branch.upstreamBranch,
                  remote: "origin",
                  lastCommitDate: new Date(now).toISOString(),
                },
                {
                  name: "feat/nav",
                  remote: "upstream",
                  lastCommitDate: new Date(now).toISOString(),
                },
              ]
            : []
        ) as T;
      case "git_remotes":
        recordCompareRead(command, payload);
        return (syncDemo ? ["origin", "upstream"] : []) as T;
      case "git_stash_count":
        if (branchStashDemo) {
          noteBranchStashRead(command, payload);
          return fixtureStashes.length as T;
        }
        if (!compareDemo)
          throw new Error("Unsupported fixture stash count query");
        recordCompareRead(command, payload);
        return 0 as T;
      case "git_default_branch":
        if (!compareDemo && !branchStashDemo)
          throw new Error("Unsupported fixture default branch query");
        recordCompareRead(command, payload);
        return "master" as T;
      case "git_branch_divergence":
        if (branchStashDemo) return [] as T;
        if (!compareDemo || args.base !== "feat/nav")
          throw new Error("Unexpected compare divergence base");
        recordCompareRead(command, payload);
        return [] as T;
      case "git_compare_branches": {
        const target = compareFixtureTarget(args);
        recordCompareRead(command, payload);
        return { ahead: [target.ahead], behind: [target.behind] } as T;
      }
      case "git_branch_diff_files": {
        const target = compareFixtureTarget(args);
        recordCompareRead(command, payload);
        return files.filter((file) => file.path === target.path) as T;
      }
      case "git_merge_base": {
        const target = compareFixtureTarget(args);
        recordCompareRead(command, payload);
        return {
          mergeBase: target.mergeBase,
          compareRev: "refs/heads/feat/nav",
        } as T;
      }
      case "git_branch_file_diff": {
        const target = compareFixtureTarget(args);
        if (args.filePath !== target.path)
          throw new Error("Unexpected compare file");
        recordCompareRead(command, payload);
        const diff = fileDiff(args.filePath);
        return {
          ...diff,
          text: diff.text
            .replaceAll("resolvePackage", target.content)
            .replaceAll("mapPackageSource", target.content),
        } as T;
      }
      case "agent_progress_settings":
        return { scopeRoots: [repo], providers: [] } as T;
      case "agent_progress_active":
        return events as T;
      case "agent_progress_read":
        if (followDemo) {
          if (args.repoPath !== repo)
            throw new Error("Unexpected Follow Latest activity repository");
          document.documentElement.dataset.followAgentRead = followObservation;
        }
        return { scopeEnabled: true, events } as T;
      case "record_diagnostic_event":
      case "record_diagnostic":
        return undefined as T;
      default:
        throw new Error("Unsupported synthetic repository command: " + command);
    }
  },
});
