// Install the synthetic transport before production feature modules are evaluated.

import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { EMPTY_AUTOMATIONS_V2 } from "@/lib/automations/types";
import type { MyWorkItem } from "@/lib/git/types";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { installTransport } from "@/lib/transport";

export const repos = [
  "lantern-studio",
  "lighthouse-api",
  "paper-components",
].map((name) => ({
  name,
  repoName: name,
  path: `/Demo/Juniper/${name}`,
  owner: "demo",
  host: "git.example.test",
  provider: "gitlab",
  visibility: "private",
  isFork: false,
  pinned:
    new URLSearchParams(location.search).has("folder-grid") &&
    name === "lantern-studio",
  reviewOrigin: undefined as string | undefined,
  reviewDefaultFor: undefined as string | undefined,
  lastOpenedAt: new Date().toISOString(),
}));
if (new URLSearchParams(location.search).has("folder-grid")) {
  // Fictional repositories only: these fixtures also supply public docs captures.
  const extras = [
    [
      "/Demo/Atlas",
      [
        "map-canvas",
        "tile-service",
        "route-planner",
        "weather-widget",
        "chart-kit",
        "color-lab",
      ],
    ],
    [
      "/Demo/Harbor",
      [
        "dock-catalog",
        "fleet-console",
        "signal-board",
        "cargo-view",
        "tide-data",
        "buoy-monitor",
      ],
    ],
    ["/Demo/Juniper", ["sample-portal", "demo-workspace", "fixture-library"]],
    [
      "/Demo/Meadow",
      [
        "seed-library",
        "garden-view",
        "trail-journal",
        "sample-utils",
        "leaf-icons",
        "field-notes",
      ],
    ],
  ] as const;
  for (const [parent, names] of extras) {
    for (const name of names)
      repos.push({
        ...repos[0],
        name,
        repoName: name,
        path: parent + "/" + name,
        pinned: ["seed-library", "tile-service", "sample-portal"].includes(
          name,
        ),
      });
  }
}

export const rows: MyWorkItem[] = [
  [
    "lantern-studio",
    142,
    "Improve navigation for workspace packages",
    "alex.lee",
  ],
  ["lantern-studio", 138, "Update document preview layouts", "maya.chen"],
  [
    "lighthouse-api",
    96,
    "Add retry strategy for transient failures",
    "sam.miller",
  ],
  ["lighthouse-api", 104, "Improve request tracing", "eli.park"],
  ["paper-components", 31, "Refine focus states for icon controls", "nora.kim"],
  ["paper-components", 35, "Support compact table density", "sam.miller"],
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
const request = new URLSearchParams(location.search);
if (request.has("label-overflow")) {
  for (const row of rows.slice(0, 2)) {
    row.labels = Array.from(
      { length: 12 },
      (_, i) => `fixture-label-${row.number}-${i + 1}-with-long-description`,
    );
  }
  rows[2].labels = ["tiny"];
}

const reviewMode = request.get("review-identity-demo");
const reviewDemo = reviewMode !== null;
const reviewOrigin = (authority: string, path: string) =>
  JSON.stringify([authority, path]);
const primaryHost = "git.example.test",
  otherHost = "git.other.test",
  primaryPath = "team-a/shared/repo",
  otherPath = "team-b/shared/repo";
const cloneMeta = [
  {
    path: "/Fixture/first/repo",
    host: primaryHost,
    authority: primaryHost,
    origin: primaryPath,
  },
  {
    path: "/Fixture/chosen/repo",
    host: primaryHost,
    authority: primaryHost,
    origin: primaryPath,
  },
  {
    path: "/Fixture/port/repo",
    host: primaryHost,
    authority: primaryHost + ":8443",
    origin: primaryPath,
  },
  {
    path: "/Fixture/other/repo",
    host: otherHost,
    authority: otherHost,
    origin: primaryPath,
  },
  {
    path: "/Fixture/namespace/repo",
    host: primaryHost,
    authority: primaryHost,
    origin: otherPath,
  },
  {
    path: "/Fixture/prior",
    host: primaryHost,
    authority: primaryHost,
    origin: "team-a/shared/prior",
  },
];
if (reviewDemo) {
  const old = repos[0];
  repos.splice(
    0,
    repos.length,
    ...cloneMeta.map((m, index) => ({
      ...old,
      path: m.path,
      name: index === 5 ? "prior" : "repo",
      repoName: index === 5 ? "prior" : "repo",
      owner: "shared",
      host: m.host,
      pinned: false,
      reviewOrigin: reviewOrigin(m.authority, m.origin),
      reviewDefaultFor:
        index === 1 && reviewMode !== "automatic"
          ? reviewOrigin(m.authority, m.origin)
          : undefined,
    })),
  );
  const original = rows[0];
  const reviewRow = (
    title: string,
    host: string,
    authority: string,
    repoFullName: string,
  ): MyWorkItem => ({
    ...original,
    title,
    host,
    repoFullName,
    repoOwner: "shared",
    repoName: "repo",
    number: 42,
    authorLogin: host === otherHost ? "maya.chen" : "alex.lee",
    url: "https://" + authority + "/" + repoFullName + "/-/merge_requests/42",
  });
  rows.splice(
    0,
    rows.length,
    reviewRow("Identity primary review", primaryHost, primaryHost, primaryPath),
    reviewRow(
      "Identity alternate host review",
      otherHost,
      otherHost,
      primaryPath,
    ),
    reviewRow(
      "Identity alternate namespace review",
      primaryHost,
      primaryHost,
      otherPath,
    ),
    ...(reviewMode === "port"
      ? [
          reviewRow(
            "Identity alternate port review",
            primaryHost,
            primaryHost + ":8443",
            primaryPath,
          ),
        ]
      : []),
  );
}
const aggregate = request.has("aggregate");
const watchDemo = request.has("watch");
const pinDemo = request.has("pin-demo") && request.has("folder-grid");
const navDemo = request.has("repo-nav-demo") && request.has("folder-grid");
const navMain = "/Demo/Juniper/lantern-studio";
const navLinked = "/Demo/Juniper/lantern-studio/.worktrees/nav";
const navIdentity = "/Demo/Juniper/lantern-studio/.git";
const navLastCheckout = new Map<string, unknown>([
  [navIdentity, { path: navLinked, mainPath: navMain, at: Date.now() - 1000 }],
]);
const pinStoreKey = "fixture-repo-pin-settings-v1";
const storedPinSettings = pinDemo ? sessionStorage.getItem(pinStoreKey) : null;
if (storedPinSettings) {
  const saved = JSON.parse(storedPinSettings) as {
    recentRepos: { path: string; pinned?: boolean }[];
  };
  for (const repo of repos)
    repo.pinned =
      saved.recentRepos.find((savedRepo) => savedRepo.path === repo.path)
        ?.pinned === true;
}
const watchStoreKey =
  "fixture-watch-settings-" + request.get("layout") + "-" + request.get("dark");
const storedWatchSettings = watchDemo
  ? sessionStorage.getItem(watchStoreKey)
  : null;
export const demoWatches: string[] = watchDemo
  ? storedWatchSettings
    ? JSON.parse(storedWatchSettings).myWorkWatchedMergeRequests
    : [rows[1].url]
  : [];
let fixtureSettings = {
  ...DEFAULT_SETTINGS,
  ...(storedWatchSettings ? JSON.parse(storedWatchSettings) : {}),
  recentRepos: repos,
  autoCheckUpdates: false,
  myWorkWatchedMergeRequests: demoWatches,
};
let clipboardWatchUrl: string | null = null;
let clipboardParticipant = false;
if (watchDemo) {
  window.addEventListener("fixture-set-watch-url", (e) => {
    clipboardWatchUrl = (e as CustomEvent<string | null>).detail;
  });
  window.addEventListener("fixture-clipboard-watch", (e) => {
    const detail = (e as CustomEvent<{ url: string; participant?: boolean }>)
      .detail;
    clipboardWatchUrl = detail.url;
    clipboardParticipant = !!detail.participant;
    void emit("tauri://blur").then(() => emit("tauri://focus"));
  });
}

const loadingDemo = request.has("loading");
const loadingGate = loadingDemo
  ? new Promise<void>((resolve) =>
      window.addEventListener("fixture-release-loading", () => resolve(), {
        once: true,
      }),
    )
  : Promise.resolve();
const issueRoute = new URLSearchParams(location.search).has("issue-route");
const exactIssue = {
  number: 807,
  url: "https://git.example.test/demo/lantern-studio/-/issues/807",
  title: "Resolve the selected issue outside the first page",
  state: "OPEN",
  createdAt: "2026-11-01T00:00:00Z",
  updatedAt: "2026-12-25T00:00:00Z",
  author: { login: "maya.chen" },
  labels: [],
};
const workIssue: MyWorkItem = {
  ...rows[0],
  number: exactIssue.number,
  title: exactIssue.title,
  url: exactIssue.url,
  isPullRequest: false,
  isDraft: false,
  targetBranch: undefined,
};

const githubRows: MyWorkItem[] = [
  {
    ...rows[0],
    provider: "github",
    host: "github.com",
    number: 92,
    title: "Simplify pull request review navigation",
    url: "https://github.com/demo/lantern-studio/pull/92",
  },
  {
    ...rows[1],
    provider: "github",
    host: "github.com",
    number: 89,
    title: "Keep preview controls consistent",
    url: "https://github.com/demo/lantern-studio/pull/89",
  },
];
const sampleWorktrees = [
  {
    path: "/Demo/Juniper/lantern-studio",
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
    path: "/Demo/Juniper/lantern-studio/.worktrees/nav",
    branch: "feat/sample-navigation",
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
      path: `/Demo/Juniper/lantern-studio/.worktrees/sample-${index + 1}`,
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
if (docs || watchDemo || pinDemo || navDemo) {
  // mockIPC installs the native invoke bridge, but Tauri's isTauri() also
  // checks the runtime marker that is absent from Chromium. About needs the
  // actual stable updater provider to see the synthetic native environment.
  if (
    watchDemo ||
    pinDemo ||
    navDemo ||
    new URLSearchParams(location.search).get("panel") === "about"
  ) {
    Object.defineProperty(globalThis, "isTauri", {
      value: true,
      configurable: true,
    });
  }
  mockWindows("main");
  mockIPC(
    async (command, args) => {
      if (command === "plugin:store|load") {
        const path = (args as { path?: string })?.path;
        if (navDemo && path === "last-checkout.json") return 2;
        return 1;
      }
      if (navDemo && (args as { rid?: number })?.rid === 2) {
        const entry = args as { key: string; value: unknown };
        if (command === "plugin:store|entries") return [...navLastCheckout];
        if (command === "plugin:store|get")
          return [
            navLastCheckout.get(entry.key) ?? null,
            navLastCheckout.has(entry.key),
          ];
        if (command === "plugin:store|set") {
          navLastCheckout.set(entry.key, entry.value);
          return undefined;
        }
        if (command === "plugin:store|delete")
          return navLastCheckout.delete(entry.key);
        if (
          command === "plugin:store|reload" ||
          command === "plugin:store|save"
        )
          return undefined;
        throw new Error(
          "Unsupported isolated last-checkout store command: " + command,
        );
      }
      if (command === "plugin:store|get") {
        const key = (args as { key?: string })?.key;
        if (
          key === "settings" &&
          loadingDemo &&
          request.get("page") === "repositories"
        )
          await loadingGate;
        if (key === "settings")
          return [
            {
              ...fixtureSettings,
            },
            true,
          ];
        if (key === "config") return [EMPTY_AUTOMATIONS_V2, true];
        return [null, false];
      }
      if (
        command === "plugin:store|entries" &&
        (watchDemo || pinDemo || navDemo)
      )
        return [["settings", fixtureSettings]];
      if (command === "plugin:store|reload") {
        if (watchDemo || pinDemo) {
          const saved = sessionStorage.getItem(
            pinDemo ? pinStoreKey : watchStoreKey,
          );
          if (saved) fixtureSettings = JSON.parse(saved);
        }
        return undefined;
      }
      if (command === "plugin:store|save") {
        if (watchDemo || pinDemo)
          sessionStorage.setItem(
            pinDemo ? pinStoreKey : watchStoreKey,
            JSON.stringify(fixtureSettings),
          );
        return undefined;
      }
      if (command === "plugin:store|set" && (watchDemo || pinDemo || navDemo)) {
        const entry = args as { key: string; value: typeof fixtureSettings };
        if (entry.key === "settings") {
          fixtureSettings = entry.value;
          if (pinDemo)
            document.documentElement.dataset.fixturePinWrites = String(
              (Number(document.documentElement.dataset.fixturePinWrites) || 0) +
                1,
            );
          document.documentElement.dataset.fixtureWatchWrites = String(
            (Number(document.documentElement.dataset.fixtureWatchWrites) || 0) +
              1,
          );
          document.documentElement.dataset.fixtureSavedWatchCount = String(
            fixtureSettings.myWorkWatchedMergeRequests.length,
          );
        }
        return undefined;
      }
      if (command === "plugin:window|is_focused" && watchDemo) return true;
      if (command === "plugin:app|identifier")
        return "io.github.flowforever.gitdesktop";
      if (command === "plugin:app|version") return "0.15.100";
      if (command === "plugin:app|tauri_version") return "2.12.4";
      if (command === "plugin:window|outer_position") return { x: 0, y: 0 };
      if (command === "plugin:window|outer_size")
        return { width: innerWidth, height: innerHeight };
      if (command === "plugin:window|current_monitor") return null;
      if (command === "plugin:updater|check") return null;
      if (command === "plugin:dialog|open") return "/Demo/Juniper";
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
    if (navDemo && cmd === "git_repo_identity") {
      const path = String(args?.repoPath);
      if (path === navMain || path === navLinked) return navIdentity as T;
      if (repos.some((r) => r.path === path)) return (path + "/.git") as T;
      throw new Error("Unexpected checkout identity: " + path);
    }
    if (navDemo && cmd === "validate_repo") {
      const path = String(args?.path);
      if (path === navLinked) return { root: navLinked, name: "nav" } as T;
      if (checkout && path === checkout.path)
        return { root: path, name: checkout.name } as T;
      throw new Error("Unexpected checkout validation: " + path);
    }
    if (
      navDemo &&
      cmd === "git_worktree_list_user" &&
      args?.repoPath === navLinked
    )
      return sampleWorktrees as T;
    if (reviewDemo && cmd === "repo_origin_path") {
      const m = cloneMeta.find((m) => m.path === args?.repoPath);
      if (!m)
        throw new Error(
          "Unknown synthetic clone origin: " + String(args?.repoPath),
        );
      return {
        path:
          reviewMode === "stale" && m.path === "/Fixture/chosen/repo"
            ? otherPath
            : m.origin,
        host: m.host,
        authority: m.authority,
        provider: "gitlab",
      } as T;
    }
    if (reviewDemo && cmd === "validate_repo") {
      const path = String(args?.path);
      if (!checkout || path !== checkout.path)
        throw new Error("Unknown synthetic clone: " + path);
      return { root: path, name: checkout.name } as T;
    }
    if (reviewDemo && cmd === "git_repo_identity") {
      const path = String(args?.repoPath);
      if (!cloneMeta.some((m) => m.path === path))
        throw new Error("Unknown synthetic clone identity: " + path);
      return (path + "/.git") as T;
    }
    if (reviewDemo && cmd === "git_worktree_list_user") {
      if (!checkout) throw new Error("Unknown synthetic clone worktree list");
      return [
        {
          ...sampleWorktrees[0],
          path: checkout.path,
          branch: "master",
          isMain: true,
        },
      ] as T;
    }
    if (cmd === "repo_origin_path")
      return {
        path: `demo/${checkout?.name ?? "lantern-studio"}`,
        host: "git.example.test",
        authority: "git.example.test",
        provider: "gitlab",
      } as T;
    if (cmd === "github_work_accounts")
      return (
        aggregate ? [{ host: "github.com", login: "alex.lee" }] : []
      ) as T;
    if (cmd === "github_work_items")
      return { items: githubRows, truncated: true } as T;
    if (cmd === "work_repo_page") {
      const request = args?.request as {
        provider: string;
        repoFullName: string;
      };
      return {
        items:
          request.provider === "github" &&
          request.repoFullName === "demo/lantern-studio"
            ? [
                {
                  ...githubRows[0],
                  number: 81,
                  title: "Add pagination regression",
                  url: "https://github.com/demo/lantern-studio/pull/81",
                },
              ]
            : [],
        nextCursor: null,
      } as T;
    }
    if (cmd === "gitlab_work_clipboard_url" && watchDemo)
      return clipboardWatchUrl as T;
    if (cmd === "gitlab_work_watch_mr" && watchDemo) {
      const item = rows.find((row) => row.url === args?.url);
      if (!item) throw new Error("Merge request not found");
      return {
        item,
        state: "opened",
        eligibility: args?.checkParticipation
          ? {
              accountId: "42",
              login: "alex.lee",
              nonparticipant: !clipboardParticipant,
            }
          : null,
      } as T;
    }
    if (cmd === "gitlab_work_hosts")
      return (
        reviewDemo ? [primaryHost, otherHost] : ["git.example.test"]
      ) as T;
    if (cmd === "gitlab_work_accounts")
      return [
        { host: "git.example.test", login: "alex.lee", accountId: "42" },
        ...(reviewDemo
          ? [{ host: otherHost, login: "maya.chen", accountId: "84" }]
          : []),
      ] as T;
    if (cmd === "gitlab_work_items") {
      if (loadingDemo) await loadingGate;
      const scope = args?.section;
      if (reviewDemo) return { items: rows, truncated: false } as T;
      if (issueRoute && scope === "issues")
        return { items: [workIssue], truncated: false } as T;
      if (watchDemo && scope === "watched")
        document.documentElement.dataset.fixtureWatchedQueryCount = String(
          ((args?.watchedUrls as string[]) ?? []).length,
        );
      const items =
        scope === "watched"
          ? rows.filter((row) =>
              ((args?.watchedUrls as string[]) ?? []).includes(row.url),
            )
          : scope === "authored"
            ? rows.filter((row) => row.authorLogin === "alex.lee")
            : scope === "reviewing"
              ? rows.slice(1, 4)
              : scope === "assigned"
                ? rows.slice(3, 5)
                : scope === "mentioned"
                  ? [rows[1], rows[2], rows[4]]
                  : rows;
      return { items, truncated: false } as T;
    }
    if (cmd === "gitlab_work_todos")
      return {
        items: request.has("queue-style")
          ? [
              {
                id: "fixture-1",
                host: "git.example.test",
                title: "Review fixture merge request",
                action: "assigned",
                targetType: "MergeRequest",
                url: rows[0].url,
                updatedAt: rows[0].updatedAt,
                item: rows[0],
              },
              {
                id: "fixture-2",
                host: "git.example.test",
                title: "Follow up on fixture issue",
                action: "mentioned",
                targetType: "Issue",
                url: "https://git.example.test/demo/lantern-studio/-/issues/29",
                updatedAt: rows[1].updatedAt,
                item: null,
              },
            ]
          : [],
        truncated: false,
      } as T;
    if (cmd === "gitlab_work_mr_statuses")
      return rows.map((item, index) => ({
        url: item.url,
        pipelineStatus: index === 2 ? "running" : "success",
        approved: index === 1,
        myReview: index === 1 ? "approved" : null,
      })) as T;
    if (issueRoute && cmd === "forge_status")
      return {
        provider: "gitlab",
        host: "git.example.test",
        login: "alex.lee",
        repo: `demo/${checkout?.name ?? "lantern-studio"}`,
        installed: true,
        authenticated: true,
        capabilities: { issues: true },
        implemented: {
          issues: true,
          listFilterMine: true,
          listFilterAuthor: true,
          issueLabels: true,
        },
      } as T;
    if (issueRoute && cmd === "git_remotes") return ["origin"] as T;
    if (issueRoute && cmd === "git_repo_identity")
      return String(args?.repoPath ?? "/Demo/Juniper/lantern-studio") as T;
    if (issueRoute && cmd === "forge_issue_list") {
      const items = Array.from({ length: 20 }, (_, i) => ({
        ...exactIssue,
        number: 100 + i,
        title: `Existing loaded issue ${100 + i}`,
        url: `https://git.example.test/demo/lantern-studio/-/issues/${100 + i}`,
      }));
      if (new URLSearchParams(location.search).has("issue-in-list")) {
        await new Promise((resolve) => setTimeout(resolve, 300));
        items.push(exactIssue);
      }
      return items as T;
    }
    if (issueRoute && cmd === "forge_issue_view")
      return {
        ...exactIssue,
        id: "fixture-issue",
        author: "maya.chen",
        authorAvatarUrl: "",
        body: "Detailed issue body for the exact selected record.",
        assignees: [],
        milestone: null,
        issueType: null,
        isPinned: false,
        locked: false,
        lockUnknown: false,
        activeLockReason: null,
        confidential: false,
        dueDate: null,
        comments: [],
        ...(args?.number === exactIssue.number ? {} : { number: args?.number }),
      } as T;
    if (issueRoute && cmd === "forge_issue_reactions")
      return { body: [], comments: {} } as T;
    if (issueRoute && cmd.includes("write_access"))
      return {
        canPush: false,
        canTriage: false,
        role: "guest",
        repo: "demo/lantern-studio",
        unknownReason: null,
      } as T;
    if (cmd === "git_status")
      return {
        branch: {
          name: "feat/sample-navigation",
          oid: "a".repeat(40),
          detached: false,
        },
        entries: [],
      } as T;
    if (cmd === "git_worktree_list_user" && loadingDemo) await loadingGate;
    if (cmd === "git_worktree_list_user")
      return (
        checkout?.name === "lantern-studio"
          ? sampleWorktrees
          : checkout && new URLSearchParams(location.search).has("folder-grid")
            ? [
                {
                  ...sampleWorktrees[0],
                  path: checkout.path,
                  branch: "master",
                  isMain: true,
                },
              ]
            : []
      ) as T;
    if (
      cmd === "agent_progress_recent_repositories" &&
      new URLSearchParams(location.search).has("folder-grid")
    )
      return repos
        .filter((repo) =>
          ["map-canvas", "lantern-studio", "signal-board"].includes(repo.name),
        )
        .map((repo) => ({
          repoPath: repo.path,
          timestamp: Date.now() - 10000,
          editing: true,
        })) as T;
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
        root: checkout?.path ?? "/Demo/Juniper/lantern-studio",
        name: checkout?.name ?? "lantern-studio",
      } as T;
    if (cmd === "scan_local_repositories" && docs)
      return {
        repositories: [
          {
            path: "/Demo/Juniper/design-tokens",
            name: "design-tokens",
            bare: false,
          },
          {
            path: "/Demo/Juniper/sample-service",
            name: "sample-service",
            bare: false,
          },
          {
            path: "/Demo/Juniper/lantern-studio",
            name: "lantern-studio",
            bare: false,
          },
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
