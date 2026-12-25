import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type {
  CommitSummary,
  ForgeImplemented,
  ForgeStatus,
  PrInfo,
} from "@/lib/git/types";
import type { UserWorktree } from "@/lib/git/worktree";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import type { RepoTab } from "@/lib/stores/ui";
import { installTransport } from "@/lib/transport";

export const params = new URLSearchParams(location.search);
export const initialTab: RepoTab =
  params.get("mode") === "pulls"
    ? "pulls"
    : params.get("mode") === "worktrees"
      ? "worktrees"
      : params.get("mode") === "history"
        ? "history"
        : "tags";
export const repo = "/synthetic/orbit-ui/.worktrees/nav";
const mainRepo = "/synthetic/orbit-ui";
export const settings = { ...DEFAULT_SETTINGS, autoCheckUpdates: false };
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
}));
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
  entries: [],
};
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
  async invoke<T>(command: string): Promise<T> {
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
        return tagRows as T;
      case "git_worktree_list_user":
        return trees as T;
      case "git_status":
        return status as T;
      case "git_log":
        return commits as T;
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
      case "agent_progress_read":
        return {
          scopeEnabled: true,
          events: [
            {
              provider: "codex",
              sessionId: "synthetic-session",
              toolUseId: "synthetic-tool",
              worktreePath: repo,
              paths: ["src/navigation/resolve.ts"],
              status: "pending",
              timestamp: now,
            },
          ],
        } as T;
      case "record_diagnostic_event":
      case "record_diagnostic":
        return undefined as T;
      default:
        throw new Error("Unsupported synthetic repository command: " + command);
    }
  },
});
