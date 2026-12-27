import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { getTransport } from "@/lib/transport";
import { repo } from "../../apple-repo-browser/fixture-data";
import { conversationReads } from "../../apple-review-browser/conversation-fixture-data";

const backing = getTransport();
const params = new URLSearchParams(location.search);
const profile = params.get("profile") || "fresh";
// Only the native version response changes across the synthetic boundary;
// the same persistent store and real main/App entry are used on both launches.
const installedVersion =
  params.get("installed-version") === "0.15.112" ? "0.15.112" : "0.15.111";
const main = "/synthetic/orbit-ui";
const shellDemo = profile === "shell-open";
const tabDemo = profile === "workspace-tabs";
const tabMrNumber = 142;
const tabMrTitle = "Resolve workspace entry against source mapping";
const tabMrReads = tabDemo
  ? conversationReads({
      host: "git.example.test",
      repoFullName: "team/orbit-ui",
      number: tabMrNumber,
      source: "feat/1",
      url: "https://git.example.test/team/orbit-ui/-/merge_requests/142",
      headSha: "a".repeat(40),
      files: [],
      diff: "",
    })
  : null;
if (tabMrReads) {
  const d = tabMrReads.get("forge_pr_view") as { title: string };
  tabMrReads.set("forge_pr_view", { ...d, title: tabMrTitle });
}
const shellCold = repo + "/src";
const shellMain = main + "/src";
const shellInvalid = "/synthetic/not-a-repository";
const shellError = "private synthetic bridge error";
let shellRequest: string | null = shellDemo ? shellCold : null;
let shellFail = false;
const storeKey = "fixture-profile-" + profile;
const previous = sessionStorage.getItem(storeKey);
const oldSettings = {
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
  myWorkTeamLabels: ["team", " team ", 42],
  recentRepos: [
    {
      path: main,
      name: "orbit-ui",
      alias: "Legacy orbit",
      lastOpenedAt: "2026-12-25T12:00:00.000Z",
      pinned: true,
      owner: "team",
      host: "git.example.test",
      provider: "gitlab",
      repoName: "orbit-ui",
      visibility: "private",
      isFork: false,
    },
  ],
};
const disk: Record<string, Record<string, unknown>> = previous
  ? JSON.parse(previous)
  : profile === "legacy"
    ? {
        "settings.json": { settings: oldSettings },
        "last-checkout.json": {
          [main]: { path: repo, mainPath: main, at: Date.now() - 1000 },
          malformed: { path: "keep recovery bytes", at: "bad timestamp" },
        },
      }
    : shellDemo || tabDemo
      ? {
          "settings.json": {
            settings: { ...oldSettings, theme: "light", recentRepos: [] },
          },
        }
      : {};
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
let gitProbes = 0;
// The fixture supplies only the native slot and Tauri event. App owns
// startup gating, subscription, validation, recents and navigation.
if (shellDemo)
  window.addEventListener("fixture-shell-open-request", (event) => {
    const detail = (
      event as CustomEvent<{ path: string | null; fail?: boolean }>
    ).detail;
    shellRequest = detail.path;
    shellFail = Boolean(detail.fail);
    void emit("shell-open-folder");
  });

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
          if (
            file === "settings.json" &&
            sessionStorage.getItem("fixture-profile-corrupt") === "yes"
          )
            throw new Error(
              "Failed to deserialize store. EOF while parsing an object at line 1 column 7",
            );
          if (!disk[file])
            throw new Error("No such file or directory (os error 2)");
          staged.set(file, structuredClone(disk[file]));
          return;
        case "plugin:store|set":
          cache[String(a.key)] = structuredClone(a.value);
          return;
        case "plugin:store|delete":
          return delete cache[String(a.key)];
        case "plugin:store|save":
          disk[file] = structuredClone(cache);
          persist();
          return;
        default:
          throw new Error("Forbidden fixture store operation " + command);
      }
    }
    switch (command) {
      case "check_git_installed":
        gitProbes++;
        if ((profile === "fresh" || shellDemo) && !previous && gitProbes === 1)
          throw new Error("Synthetic missing Git");
        return { version: "git version 2.47.1" };
      case "take_shell_open_folder": {
        if (!shellDemo) return null;
        if (shellFail) {
          shellFail = false;
          trace(command, null, "synthetic-bridge-failure");
          throw new Error(shellError);
        }
        const result = shellRequest;
        shellRequest = null;
        trace(command, result, "synthetic-shell-slot-consumed");
        return result;
      }
      case "plugin:dialog|open":
        if (shellDemo)
          throw new Error("Shell event must not launch a folder picker");
        return main;
      case "validate_repo":
        if (shellDemo) {
          if (a.path === shellInvalid)
            throw { kind: "notARepo", message: "Not a Git repository" };
          if (a.path === shellCold || a.path === repo)
            return { root: repo, name: "nav" };
          if (a.path === shellMain || a.path === main)
            return { root: main, name: "orbit-ui" };
          throw new Error("Unexpected shell validation path");
        }
        if (a.path !== main && a.path !== repo)
          throw new Error("Unexpected validation path");
        return { root: a.path, name: a.path === main ? "orbit-ui" : "nav" };
      case "git_repo_identity":
        return main;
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
        return installedVersion;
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
      (shellDemo &&
        ["clone_repo", "forge_clone", "create_repo"].includes(command)) ||
      /^(git_(checkout|switch|reset|restore|stage|unstage|commit$|fetch|pull|push|create|delete|worktree_(add|remove|move)|merge(?!_base)|rebase|cherry_pick|revert|stash_(all|paths|pop|apply|drop)|discard))/.test(
        command,
      )
    ) {
      trace(command, args, "forbidden-mutation");
      throw new Error("Forbidden Git mutation");
    }
    if (
      tabMrReads &&
      tabMrReads.has(command) &&
      (command.startsWith("forge_pr_") ||
        command === "forge_gl_mr_merge_state") &&
      command !== "forge_pr_list" &&
      command !== "forge_pr_list_page"
    ) {
      if (a.repoPath !== main && a.repoPath !== repo)
        throw new Error("Wrong MR checkout");
      if ("number" in a && a.number !== tabMrNumber)
        throw new Error("Wrong MR number");
      if ("prNumber" in a && a.prNumber !== tabMrNumber)
        throw new Error("Wrong MR number");
      trace(command, args, "exact-tab-mr-read");
      return tabMrReads.get(command);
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
