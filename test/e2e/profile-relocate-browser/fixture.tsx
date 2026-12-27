import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { getTransport } from "@/lib/transport";
import { repo } from "../../apple-repo-browser/fixture-data";

const backing = getTransport();
const old = "/synthetic/old/orbit-ui";
const main = "/synthetic/orbit-ui";
const identity = main + "/.git";
const oldIdentity = old + "/.git";
const foreign = "/synthetic/other/.git";
const storeKey = "fixture-profile-migration";
const previous = sessionStorage.getItem(storeKey);
const at = "2026-12-25T12:00:00.000Z";
const pr = (id: string, title: string) => ({
  id,
  title,
  body: "Private synthetic description",
  base: "master",
  head: "feat/nav",
  status: "closed",
  approved: false,
  labels: ["legacy"],
  comments: [],
  createdAt: at,
});
const draft = (id: string, body: string) => ({
  id,
  path: "src/navigation/source-map.ts",
  line: 13,
  side: "new",
  body,
  createdAt: at,
});
const initial = {
  "settings.json": {
    settings: {
      theme: "dark",
      uiLanguage: "en",
      autoFetch: false,
      autoCheckUpdates: false,
      openClipboardMergeRequests: false,
      analyticsEnabled: false,
      seenAnalyticsNotice: true,
      lastSeenVersion: "0.15.111",
      hideAi: true,
      myWorkIncludeGitHub: false,
      myWorkWatchedMergeRequests: [
        "https://git.example.test/team/orbit-ui/-/merge_requests/42",
      ],
      recentRepos: [
        {
          path: old,
          name: "orbit-ui",
          alias: "Legacy orbit",
          lastOpenedAt: at,
          pinned: true,
          owner: "team",
          host: "git.example.test",
          provider: "gitlab",
          repoName: "orbit-ui",
          visibility: "private",
          isFork: false,
        },
      ],
    },
  },
  "local-prs.json": {
    [oldIdentity]: [
      pr("same", "Old duplicate must lose"),
      pr("old-only", "Original local review"),
    ],
    [old]: [pr("raw-only", "Legacy raw-key review")],
    [identity]: [pr("same", "New duplicate wins")],
    [foreign]: [pr("unrelated", "Foreign private review")],
  },
  "pr-review-drafts.json": {
    [oldIdentity]: {
      "origin#42": [draft("old-42", "Original origin comment")],
      "upstream#42": [draft("up-42", "Original upstream comment")],
    },
    [old]: { "origin#43": [draft("raw-43", "Legacy draft")] },
    [identity]: { "origin#42": [draft("new-42", "Newer origin comment wins")] },
    [foreign]: {
      "origin#42": [draft("foreign", "Foreign review must not transfer")],
    },
  },
  "review-notes.json": {
    [oldIdentity]: {
      "feat/nav": { body: "Recoverable malformed-store bytes", savedAt: at },
    },
  },
  "jira-links.json": {
    [oldIdentity]: { project: "OLD" },
    [foreign]: { project: "OTHER" },
  },
  "last-checkout.json": {
    malformed: { path: "keep recovery bytes", at: "bad timestamp" },
  },
};
const disk: Record<string, Record<string, unknown>> = previous
  ? JSON.parse(previous)
  : initial;
if (!previous)
  localStorage.setItem(
    "giteverything.work-tab-layout",
    JSON.stringify({
      vertical: true,
      railCollapsed: false,
      railWidth: 300,
      queuesCollapsed: false,
    }),
  );
let jiraSaveFailed = false;
const staged = new Map<string, Record<string, unknown>>();
const names = new Map<number, string>();
const calls: unknown[] = [];
function trace(command: string, args: unknown, note?: string) {
  calls.push({ command, args, note });
  document.documentElement.dataset.fixtureCalls = JSON.stringify(calls);
}
function persist() {
  sessionStorage.setItem(storeKey, JSON.stringify(disk));
}
persist();
mockWindows("main");
mockIPC(
  async (command, args) => {
    const a = args as Record<string, unknown>;
    trace(command, args);
    if (command.startsWith("plugin:store|")) {
      if (command === "plugin:store|load") {
        const file = String(a.path);
        const existing = [...names].find(([, n]) => n === file);
        if (existing) return existing[0];
        const rid = names.size + 1;
        names.set(rid, file);
        staged.set(file, structuredClone(disk[file] || {}));
        return rid;
      }
      const file = names.get(Number(a.rid));
      if (!file) throw new Error("Unknown store handle");
      const cache = staged.get(file)!;
      switch (command) {
        case "plugin:store|get":
          return [
            cache[String(a.key)] ?? null,
            Object.hasOwn(cache, String(a.key)),
          ];
        case "plugin:store|entries":
          return Object.entries(cache);
        case "plugin:store|keys":
          return Object.keys(cache);
        case "plugin:store|values":
          return Object.values(cache);
        case "plugin:store|length":
          return Object.keys(cache).length;
        case "plugin:store|has":
          return Object.hasOwn(cache, String(a.key));
        case "plugin:store|reload":
          if (file === "review-notes.json") {
            trace(command, args, "corrupt-review-notes-refusal");
            throw new Error(
              "Failed to deserialize store. EOF while parsing an object at line 1 column 7",
            );
          }
          if (!disk[file])
            throw new Error("No such file or directory (os error 2)");
          staged.set(file, structuredClone(disk[file]));
          return;
        case "plugin:store|set":
          cache[String(a.key)] = structuredClone(a.value);
          return;
        case "plugin:store|delete":
          return delete cache[String(a.key)];
        case "plugin:store|clear":
          staged.set(file, {});
          return;
        case "plugin:store|save":
          if (file === "jira-links.json" && !jiraSaveFailed) {
            jiraSaveFailed = true;
            trace(command, args, "simulated-jira-save-failure");
            throw new Error("Synthetic I/O save failure");
          }
          disk[file] = structuredClone(cache);
          persist();
          return;
        default:
          throw new Error("Forbidden fixture store operation " + command);
      }
    }
    switch (command) {
      case "check_git_installed":
        return { version: "git version 2.47.1" };
      case "plugin:dialog|open":
        if (
          a.options &&
          (a.options as Record<string, unknown>).title !== "Locate repository"
        )
          throw new Error("Unexpected native picker");
        return main;
      case "validate_repo":
        if (a.path === old)
          throw { kind: "notARepo", message: "Original checkout moved" };
        if (a.path !== main && a.path !== repo)
          throw new Error("Unexpected validation path");
        return { root: a.path, name: a.path === main ? "orbit-ui" : "nav" };
      case "git_repo_identity":
        return a.repoPath === old ? old : identity;
      case "git_repo_owners":
        return (a.repoPaths as string[]).map((path) => ({
          path,
          owner: "team",
          host: "git.example.test",
          provider: "gitlab",
          repoName: "orbit-ui",
          visibility: "private",
          isFork: false,
        }));
      case "repo_origin_path":
        return {
          host: "git.example.test",
          path: "team/orbit-ui",
          authority: "git.example.test",
          provider: "gitlab",
        };
      case "repo_window_manifest":
      case "review_window_manifest":
        return [];
      case "plugin:app|identifier":
        return "io.github.flowforever.gitdesktop";
      case "plugin:app|version":
        return "0.15.111";
      case "plugin:app|tauri_version":
        return "2.12.4";
      case "plugin:window|set_title":
      case "plugin:webview|set_webview_zoom":
      case "plugin:window|set_min_size":
      case "set_close_to_tray":
      case "app_store_lock_release":
      case "record_diagnostic_event":
        return;
      case "app_store_lock_acquire":
        return "fixture-lock";
      case "plugin:window|current_monitor":
        return {
          name: "fixture",
          position: { x: 0, y: 0 },
          size: { width: 1920, height: 1080 },
          scaleFactor: 1,
          workArea: {
            position: { x: 0, y: 0 },
            size: { width: 1920, height: 1040 },
          },
        };
      case "plugin:window|outer_position":
      case "plugin:window|inner_position":
        return { x: 0, y: 0 };
      case "plugin:window|inner_size":
      case "plugin:window|outer_size":
        return { width: innerWidth, height: innerHeight };
      case "plugin:window|scale_factor":
        return 1;
      case "plugin:window|is_maximized":
      case "plugin:window|is_minimized":
      case "plugin:window|is_fullscreen":
        return false;
      case "get_secret":
        return null;
      case "git_hooks_list":
        return {
          hooksPath: main + "/.git/hooks",
          customHooksPath: false,
          manager: null,
          managerConfig: null,
          entries: [],
        };
      case "git_default_branch":
        return "master";
      case "git_stash_count":
        return 0;
      case "read_repo_branch_rules":
        return null;
    }
    if (
      /^(git_(checkout|switch|reset|restore|stage|unstage|commit$|fetch|pull|push|create|delete|worktree_(add|remove|move)|merge(?!_base)|rebase|cherry_pick|revert|stash_(all|paths|pop|apply|drop)|discard))/.test(
        command,
      )
    ) {
      trace(command, args, "forbidden-mutation");
      throw new Error("Forbidden Git mutation");
    }
    try {
      const payload = a?.repoPath === main ? { ...a, repoPath: repo } : a;
      const result = await backing.invoke(command, payload);
      if (command === "git_status" && a?.repoPath === main) {
        const status = result as {
          branch: Record<string, unknown>;
          entries: unknown[];
        };
        return {
          ...status,
          branch: {
            ...status.branch,
            name: "master",
            upstream: "origin/master",
            upstreamBranch: "master",
            pushBranch: "master",
          },
        };
      }
      return result;
    } catch (err) {
      trace(command, args, "unsupported");
      throw err;
    }
  },
  { shouldMockEvents: true },
);

await import("@/main");
