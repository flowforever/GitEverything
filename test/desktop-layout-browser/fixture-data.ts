// Install the synthetic transport before production feature modules are evaluated.
import type { MyWorkItem } from "@/lib/git/types";
import { installTransport } from "@/lib/transport";

export const repos = ["orbit-ui", "api-gateway", "design-system"].map(
  (name) => ({
    name,
    repoName: name,
    path: `/Projects/${name}`,
    owner: "demo",
    host: "git.example.test",
    provider: "gitlab",
    visibility: "private",
    isFork: false,
    lastOpenedAt: new Date().toISOString(),
  }),
);
export const rows: MyWorkItem[] = [
  ["orbit-ui", 142, "Improve navigation for workspace packages", "alex.lee"],
  ["orbit-ui", 138, "Update document preview layouts", "maya.chen"],
  [
    "api-gateway",
    96,
    "Add retry strategy for transient failures",
    "sam.miller",
  ],
  ["api-gateway", 104, "Improve request tracing", "eli.park"],
  ["design-system", 31, "Refine focus states for icon controls", "nora.kim"],
  ["design-system", 35, "Support compact table density", "sam.miller"],
].map(([name, n, title, author], index) => ({
  provider: "gitlab",
  host: "git.example.test",
  repoFullName: `demo/${name}`,
  repoOwner: "demo",
  repoName: String(name),
  number: Number(n),
  title: String(title),
  isPullRequest: true,
  isDraft: index === 4,
  updatedAt: new Date(Date.now() - (index + 1) * 120000).toISOString(),
  authorLogin: String(author),
  targetBranch: "master",
  url: `https://git.example.test/demo/${name}/-/merge_requests/${n}`,
}));
const sampleWorktrees = [
  {
    path: "/Projects/orbit-ui",
    branch: "master",
    head: "a".repeat(40),
    isMain: true,
    isDetached: false,
    isLocked: false,
    lockReason: "",
    lastActivityMs: Date.now(),
    headCommitMs: Date.now(),
  },
  {
    path: "/Projects/orbit-ui/.worktrees/nav",
    branch: "feat/nav",
    head: "b".repeat(40),
    isMain: false,
    isDetached: false,
    isLocked: false,
    lockReason: "",
    lastActivityMs: Date.now() - 30000,
    headCommitMs: Date.now() - 30000,
  },
];
// All data here are local synthetic fixtures; no forge, repository or credential access.
installTransport({
  async invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
    const checkout = repos.find(
      (repo) => repo.path === args?.repoPath || repo.path === args?.path,
    );
    if (cmd === "repo_origin_path")
      return {
        path: `demo/${checkout?.name ?? "orbit-ui"}`,
        host: "git.example.test",
        authority: "git.example.test",
        provider: "gitlab",
      } as T;
    if (cmd === "gitlab_work_hosts") return ["git.example.test"] as T;
    if (cmd === "gitlab_work_accounts")
      return [{ host: "git.example.test", login: "alex.lee" }] as T;
    if (cmd === "gitlab_work_items")
      return { items: rows, truncated: false } as T;
    if (cmd === "gitlab_work_todos")
      return { items: [], truncated: false } as T;
    if (cmd === "gitlab_work_mr_statuses")
      return rows.map((item, index) => ({
        url: item.url,
        pipelineStatus: index === 2 ? "running" : "success",
        approved: index === 1,
        myReview: index === 1 ? "approved" : null,
      })) as T;
    if (cmd === "git_worktree_list_user")
      return (checkout?.name === "orbit-ui" ? sampleWorktrees : []) as T;
    if (cmd === "agent_progress_settings")
      return { scopeRoots: [], autoTrackRegistered: false } as T;
    if (cmd === "validate_repo")
      return {
        root: checkout?.path ?? "/Projects/orbit-ui",
        name: checkout?.name ?? "orbit-ui",
      } as T;
    if (cmd === "path_is_dir") return true as T;
    if (cmd.includes("secret")) return null as T;
    if (cmd.includes("counts")) return {} as T;
    return [] as T;
  },
});
