import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { AgentFileEvent } from "@/features/agent-progress/activity";
import { migrateLegacyTheme } from "@/lib/extensions/appearance-theme-resources";
import type {
  CommitSummary,
  FileEntry,
  ForgeImplemented,
  ForgeStatus,
  PrInfo,
} from "@/lib/git/types";
import type { UserWorktree } from "@/lib/git/worktree";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import type { RepoTab } from "@/lib/stores/ui";
import { THEME_ORDER } from "@/lib/theme";
import { installTransport } from "@/lib/transport";

export const params = new URLSearchParams(location.search);
const loadingDemo = params.has("loading");
const mutationDemo = params.has("git-mutation");
const historyScroll = params.has("history-scroll");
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
export const repo = "/synthetic/orbit-ui/.worktrees/nav";
export const secondRepo = "/synthetic/orbit-other/.worktrees/nav";
export const railNavigation = params.has("rail-navigation");
const mainRepo = "/synthetic/orbit-ui";
export const settings = {
  ...DEFAULT_SETTINGS,
  autoCheckUpdates: false,
  theme:
    THEME_ORDER.find((t) => t === migrateLegacyTheme(params.get("palette"))) ??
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
if (historyScroll) {
  const extra = Array.from({ length: 112 }, (_, i) => ({
    hash: (i + 1000).toString(16).padStart(40, "0"),
    subject: `Fixture commit ${i + 9}`,
    author: "Fixture Author",
    authorEmail: "",
    date: new Date(now - (i + 9) * 3600000).toISOString(),
    tags: [],
    isMerge: false,
    parents: i === 111 ? [] : [(i + 1001).toString(16).padStart(40, "0")],
  }));
  commits[commits.length - 1].parents = [extra[0].hash];
  commits.push(...extra);
}
const tagRows = commits.map((commit, i) => ({
  name: "v1.8." + (8 - i),
  target: commit.hash,
  subject: commit.subject,
  date: commit.date,
  annotated: false,
}));
const trees: UserWorktree[] = [
  [repo, "feat/nav", false],
  ["/synthetic/orbit-ui/.worktrees/search", "feat/search", false],
  ["/synthetic/orbit-ui/.worktrees/markdown", "feat/markdown", false],
  [mainRepo, "master", true],
].map(([path, branch, isMain], i) => ({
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
  labels:
    i === 0 && (params.has("list-parity") || params.has("visual-matrix"))
      ? [
          "navigation",
          "review-workflow",
          "source-mapping",
          "frontend-infrastructure",
          "workspace-index",
          "release-candidate",
          "typescript",
          "integration-tests",
          "developer-experience",
          "documentation",
        ].map((name) => ({ name }))
      : [],
  createdAt: new Date(now - 3600000).toISOString(),
  updatedAt: new Date(now - (i + 1) * 60000).toISOString(),
  headSha: hashes[i],
}));
export const demoPaths = [
  "src/navigation/resolve.ts",
  "src/navigation/source-map.ts",
] as const;
const files = [
  { path: demoPaths[0], added: 4, deleted: 2, isBinary: false },
  { path: demoPaths[1], added: 4, deleted: 2, isBinary: false },
];
const historyFiles = Array.from({ length: 240 }, (_, i) => ({
  path: `src/fixture-${String(i + 1).padStart(3, "0")}.ts`,
  added: 180,
  deleted: 180,
  isBinary: false,
}));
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
  entries:
    (mutationDemo || params.has("docs")) && initialTab === "changes"
      ? entries
      : [],
};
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
let events: AgentFileEvent[] = mutationDemo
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
function sourceLines(file: string) {
  const sourceMap = file === demoPaths[1];
  const name = sourceMap ? "mapPackageSource" : "resolvePackage";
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
  if (historyScroll && file.startsWith("src/fixture-")) {
    const n = 180;
    return {
      filePath: file,
      text:
        [
          `diff --git a/${file} b/${file}`,
          `--- a/${file}`,
          `+++ b/${file}`,
          `@@ -1,${n} +1,${n} @@`,
          ...Array.from(
            { length: n },
            (_, i) => `-const before${i + 1} = ${i + 1};`,
          ),
          ...Array.from(
            { length: n },
            (_, i) => `+const after${i + 1} = ${i + 1};`,
          ),
        ].join("\n") + "\n",
      isBinary: false,
      isTruncated: false,
    };
  }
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
      path?: string;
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
    };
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
      case "validate_repo":
        if (!railNavigation || (args.path !== repo && args.path !== secondRepo))
          throw new Error("Unexpected synthetic repository navigation path");
        return {
          root: args.path,
          name: args.path === repo ? "orbit-ui" : "orbit-other",
        } as T;
      case "repo_origin_path":
        if (
          !railNavigation ||
          (args.repoPath !== repo && args.repoPath !== secondRepo)
        )
          throw new Error("Unexpected synthetic origin path");
        return {
          host: "git.example.test",
          authority: "git.example.test",
          path: args.repoPath === repo ? "demo/orbit-ui" : "demo/orbit-other",
          provider: "gitlab",
        } as T;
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
        return tagRows as T;
      case "git_worktree_list_user":
        return trees as T;
      case "git_status":
        return structuredClone(status) as T;
      case "read_repo_branch_rules":
        if (!mutationDemo)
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
      case "git_log":
        return commits as T;
      case "git_working_line_stats":
        return (
          mutationDemo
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
      case "git_commit_file_diff":
        return fileDiff(args.filePath ?? demoPaths[0]) as T;
      case "git_file_base64": {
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
        const commit =
          commits.find(({ hash }) => hash === args.hash) ?? commits[0];
        return {
          ...commit,
          body: historyScroll
            ? Array.from(
                { length: 70 },
                (_, i) => `Message line ${i + 1}`,
              ).join("\n")
            : "Resolve source entries directly when generated output is absent.",
          committerDate: commit.date,
        } as T;
      }
      case "git_commit_parents":
        return (
          commits.find(({ hash }) => hash === args.hash)?.parents ?? []
        ).map((hash) => ({
          hash,
          subject: commits.find((c) => c.hash === hash)?.subject ?? "",
        })) as T;
      case "git_commit_files":
        return (
          historyScroll
            ? args.hash === hashes[0]
              ? historyFiles
              : historyFiles.slice(0, 100)
            : files
        ) as T;
      case "git_commit_on_remote":
        return false as T;
      case "read_repo_ai_ignore":
      case "git_filter_ai_ignored":
      case "git_ai_ignore_verdicts":
      case "git_list_untracked":
        return [] as T;
      case "git_list_tracked":
        return [
          ...demoPaths,
          ...(params.has("rail-resize")
            ? Array.from(
                { length: 60 },
                (_, i) => `src/fixture-${String(i + 1).padStart(3, "0")}.ts`,
              )
            : []),
        ].map((path) => ({ path, undecodable: false })) as T;
      case "read_repo_syntax":
        return null as T;
      case "git_unpushed_count":
        return {
          count: 0,
          basis: "remotes",
          defaultBranch: "master",
          headOid: hashes[0],
        } as T;
      case "git_repo_identity":
        return mainRepo as T;
      case "git_branches":
      case "git_remote_branches":
      case "git_remotes":
        return [] as T;
      case "agent_progress_settings":
        return { scopeRoots: [repo], providers: [] } as T;
      case "agent_progress_active":
        return events as T;
      case "agent_progress_read":
        return { scopeEnabled: true, events } as T;
      case "record_diagnostic_event":
      case "record_diagnostic":
        return undefined as T;
      default:
        throw new Error("Unsupported synthetic repository command: " + command);
    }
  },
});
