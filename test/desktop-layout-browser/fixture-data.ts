// Install the synthetic transport before production feature modules are evaluated.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { EMPTY_AUTOMATIONS_V2 } from "@/lib/automations/types";
import type { MyWorkItem } from "@/lib/git/types";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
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
if (new URLSearchParams(location.search).get("page") === "all-worktrees") {
  sampleWorktrees.push(
    ...Array.from({ length: 20 }, (_, index) => ({
      ...sampleWorktrees[1],
      path: `/Projects/orbit-ui/.worktrees/sample-${index + 1}`,
      branch: `feat/sample-${index + 1}`,
      lastActivityMs: Date.now() - (index + 2) * 60000,
      headCommitMs: Date.now() - (index + 2) * 60000,
    })),
  );
}
const docs = new URLSearchParams(location.search).has("docs");
// Documentation fixture only: the actual About and Automations components
// use native-plugin reads, so provide an isolated, synthetic example rather
// than access a real installed app, config file, updater or account.
if (docs) {
  // mockIPC installs the native invoke bridge, but Tauri's isTauri() also
  // checks the runtime marker that is absent from Chromium. About needs the
  // actual stable updater provider to see the synthetic native environment.
  if (new URLSearchParams(location.search).get("panel") === "about") {
    Object.defineProperty(globalThis, "isTauri", {
      value: true,
      configurable: true,
    });
  }
  mockWindows("main");
  mockIPC(
    (command, args) => {
      if (command === "plugin:store|load") return 1;
      if (command === "plugin:store|get") {
        const key = (args as { key?: string })?.key;
        if (key === "settings")
          return [
            {
              ...DEFAULT_SETTINGS,
              recentRepos: repos,
              autoCheckUpdates: false,
            },
            true,
          ];
        if (key === "config") return [EMPTY_AUTOMATIONS_V2, true];
        return [null, false];
      }
      if (command === "plugin:store|reload") return undefined;
      if (command === "plugin:app|identifier")
        return "io.github.flowforever.gitdesktop";
      if (command === "plugin:app|version") return "0.15.100";
      if (command === "plugin:app|tauri_version") return "2.12.4";
      if (command === "plugin:window|outer_position") return { x: 0, y: 0 };
      if (command === "plugin:window|outer_size")
        return { width: innerWidth, height: innerHeight };
      if (command === "plugin:window|current_monitor") return null;
      if (command === "plugin:updater|check") return null;
      if (command === "plugin:dialog|open") return "/Projects";
      throw new Error(
        `Unsupported synthetic documentation plugin command: ${command}`,
      );
    },
    { shouldMockEvents: true },
  );
}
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
    if (cmd === "gitlab_work_items") {
      const scope = args?.section;
      const items =
        scope === "authored"
          ? rows.filter((row) => row.authorLogin === "alex.lee")
          : scope === "reviewing"
            ? rows.slice(1, 4)
            : scope === "assigned"
              ? rows.slice(3, 5)
              : rows;
      return { items, truncated: false } as T;
    }
    if (cmd === "gitlab_work_todos")
      return { items: [], truncated: false } as T;
    if (cmd === "gitlab_work_mr_statuses")
      return rows.map((item, index) => ({
        url: item.url,
        pipelineStatus: index === 2 ? "running" : "success",
        approved: index === 1,
        myReview: index === 1 ? "approved" : null,
      })) as T;
    if (cmd === "git_status")
      return {
        branch: { name: "feat/nav", oid: "a".repeat(40), detached: false },
        entries: [],
      } as T;
    if (cmd === "git_worktree_list_user")
      return (checkout?.name === "orbit-ui" ? sampleWorktrees : []) as T;
    if (cmd === "agent_progress_settings")
      return (
        docs
          ? {
              scopeRoots: [],
              autoTrackRegistered: true,
              providers: [
                {
                  provider: "codex",
                  configPath: "/home/demo/.codex/config.toml",
                  installed: true,
                  supported: true,
                  lastEventAt: Date.now() - 60000,
                },
                {
                  provider: "claude",
                  configPath: "/home/demo/.claude/settings.json",
                  installed: true,
                  supported: true,
                  lastEventAt: Date.now() - 120000,
                },
              ],
            }
          : { scopeRoots: [], autoTrackRegistered: false, providers: [] }
      ) as T;
    if (cmd === "agent_progress_read")
      return { scopeEnabled: true, events: [] } as T;
    if (cmd === "system_health" && docs)
      return {
        system: { os: "Linux", osVersion: "24.04", arch: "x86_64" },
        tools: [
          {
            id: "git",
            found: true,
            path: "/usr/bin/git",
            version: "git 2.49.0",
            authed: "unknown",
          },
          {
            id: "glab",
            found: true,
            path: "/usr/bin/glab",
            version: "glab 1.74.0",
            authed: "authed",
          },
          {
            id: "codex",
            found: true,
            path: "/home/demo/bin/codex",
            version: "codex 0.100.0",
            authed: "authed",
          },
        ],
      } as T;
    if (cmd === "validate_repo")
      return {
        root: checkout?.path ?? "/Projects/orbit-ui",
        name: checkout?.name ?? "orbit-ui",
      } as T;
    if (cmd === "scan_local_repositories" && docs)
      return {
        repositories: [
          {
            path: "/Projects/design-tokens",
            name: "design-tokens",
            bare: false,
          },
          {
            path: "/Projects/sample-service",
            name: "sample-service",
            bare: false,
          },
          { path: "/Projects/orbit-ui", name: "orbit-ui", bare: false },
        ],
        skipped: 0,
        limited: false,
      } as T;
    if (cmd === "path_is_dir") return true as T;
    if (cmd.includes("secret")) return null as T;
    if (cmd.includes("counts")) return {} as T;
    return [] as T;
  },
});
