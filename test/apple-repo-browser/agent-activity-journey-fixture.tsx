import { QueryClientProvider } from "@tanstack/react-query";
import { emit } from "@tauri-apps/api/event";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { Toaster } from "@/components/ui/sonner";
import type { AgentFileEvent } from "@/features/agent-progress/activity";
import {
  TrayPopoverWindow,
  type TraySnapshot,
} from "@/features/agent-progress/TrayPopover";
import { useTrayWorktreeNavigation } from "@/features/agent-progress/use-tray-worktree-navigation";
import { queryClient } from "@/lib/query-client";
import { commitTheme } from "@/lib/theme";
import { getTransport, installTransport } from "@/lib/transport";

const root = document.documentElement;
const query = new URLSearchParams(location.search);
const surface = query.get("surface") ?? "tray";
if (surface !== "tray" && surface !== "activity" && surface !== "settings")
  throw Error("Unknown agent activity fixture");
const trace: Record<string, unknown>[] = [];
function entry(command: string, args?: Record<string, unknown>) {
  trace.push({ command, ...args });
  root.dataset.fixtureTrace = JSON.stringify(trace);
}
function reject(message: string): never {
  root.dataset.fixtureViolation = [root.dataset.fixtureViolation, message]
    .filter(Boolean)
    .join("; ");
  throw Error(message);
}
function expect(condition: unknown, message: string): asserts condition {
  if (!condition) reject(message);
}

// Actual tray webview controller. The native boundary has an independently
// evolving snapshot, exact generation and index checks. No real tray, external
// program, account, or checkout can be touched by these synthetic actions.
function mountTray() {
  root.dataset.trayPopover = "";
  root.dataset.appBrand = "giteverything";
  const dark = query.get("theme") === "dark";
  commitTheme({
    theme: dark ? "dark" : "light",
    lightTheme: "light",
    darkTheme: "dark",
  });
  const now = Date.now();
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const today =
    now - Math.min(30 * 60_000, Math.max(0, Math.floor((now - midnight) / 2)));
  const hour = 3_600_000;
  const initial = [
    {
      path: "/fixture/trays/project/.worktrees/recent-two",
      project: "Same project",
      worktree: "recent-2h",
      fileCount: 2,
      editing: false,
      timestamp: now - 2 * hour,
    },
    {
      path: "/fixture/trays/project/.worktrees/active-old",
      project: "Same project",
      worktree: "active-older",
      fileCount: 3,
      editing: true,
      timestamp: now - 80 * hour,
    },
    {
      path: "/fixture/trays/project/.worktrees/today",
      project: "Same project",
      worktree: "recent-today",
      fileCount: 1,
      editing: false,
      timestamp: today,
    },
    {
      path: "/fixture/trays/project/.worktrees/26h",
      project: "Same project",
      worktree: "recent-26h",
      fileCount: 4,
      editing: false,
      timestamp: now - 26 * hour,
    },
    {
      path: "/fixture/trays/project/.worktrees/future",
      project: "Same project",
      worktree: "future-unverified",
      fileCount: 5,
      editing: false,
      timestamp: now + hour,
    },
    {
      path: "/fixture/trays/project/.worktrees/80h",
      project: "Same project",
      worktree: "recent-too-old",
      fileCount: 6,
      editing: false,
      timestamp: now - 80 * hour,
    },
  ];
  let rows = [...initial];
  let days = 3;
  let generation = 9;
  let holdNext = false;
  let raceNext = false;
  let deferred:
    | { snapshot: TraySnapshot; resolve: (value: TraySnapshot) => void }
    | undefined;
  const snapshot = (): TraySnapshot => ({
    generation,
    days,
    historyHours: 72,
    worktrees: rows.map(({ path: _path, ...row }) => row),
    mine: [
      {
        title: "Fixture my recent MR",
        project: "fixture/project",
        author: "fixture-author",
        number: 1,
        createdAt: today,
        isDraft: true,
      },
    ],
    team:
      days === 1
        ? []
        : [
            {
              title: "Fixture older team MR",
              project: "fixture/project",
              author: "fixture-reviewer",
              number: 2,
              createdAt: now - 26 * hour,
              isDraft: false,
            },
          ],
  });
  function updateRows() {
    generation++;
    rows = [
      {
        ...rows[2],
        worktree: "fresh-worktree-" + generation,
        editing: true,
        timestamp: now,
      },
      { ...rows[0], editing: false },
      { ...rows[1], editing: false },
      ...rows.slice(3),
    ];
    entry("fixture_backend_generation", {
      generation,
      paths: rows.map((r) => r.path),
    });
  }
  window.addEventListener("fixture-tray-control", (event) => {
    const action = (event as CustomEvent<string>).detail;
    if (action === "hold-next") holdNext = true;
    else if (action === "advance") updateRows();
    else if (action === "release-held") {
      if (!deferred) return reject("No pending older snapshot");
      const previous = deferred;
      deferred = undefined;
      entry("fixture_old_snapshot_released", {
        generation: previous.snapshot.generation,
      });
      previous.resolve(previous.snapshot);
    } else if (action === "invalidate-next-action") raceNext = true;
    else reject("Invalid tray fixture control");
  });
  mockWindows("tray-popover");
  mockIPC(
    (command, raw) => {
      const args = (raw ?? {}) as Record<string, unknown>;
      if (command === "tray_popover_snapshot") {
        const value = snapshot();
        entry(command, { generation: value.generation, days: value.days });
        if (holdNext) {
          holdNext = false;
          return new Promise<TraySnapshot>((resolve) => {
            deferred = { snapshot: value, resolve };
            entry("fixture_snapshot_held", { generation: value.generation });
          });
        }
        return value;
      }
      if (command === "tray_popover_action") {
        entry(command, args);
        const action = args.action;
        if (action === "range") {
          expect(
            [1, 3, 7].includes(Number(args.days)),
            "Unexpected MR time range",
          );
          days = Number(args.days);
          generation++;
          return;
        }
        if (action === "worktree" || action === "mine" || action === "team") {
          if (raceNext) {
            raceNext = false;
            updateRows();
          }
          if (args.generation !== generation) {
            entry("fixture_stale_action_rejected", {
              generation: args.generation,
              current: generation,
              index: args.index,
            });
            throw Error("Tray activity changed. Please try again.");
          }
          expect(Number.isInteger(args.index), "Missing tray action index");
          const index = Number(args.index);
          if (action === "worktree") {
            const row = rows[index];
            expect(row, "Invalid synthetic checkout index");
            entry("fixture_checkout_target", {
              path: row.path,
              index,
              generation,
            });
          } else {
            const row = snapshot()[action][index];
            expect(row, "Invalid synthetic MR index");
            entry("fixture_mr_target", {
              number: row.number,
              index,
              generation,
              group: action,
            });
          }
          return;
        }
        expect(
          [
            "refresh",
            "close",
            "open",
            "settings",
            "view-mine",
            "view-team",
          ].includes(String(action)),
          "Unexpected tray action",
        );
        return;
      }
      return reject("Unexpected tray command: " + command);
    },
    { shouldMockEvents: true },
  );
  // Observe actual DOM transitions to catch even a brief old-generation flash.
  // The observer never mutates component state or contents.
  let freshSeen = false;
  const observer = new MutationObserver(() => {
    const content =
      document.querySelector("section[aria-label='Active Worktrees']")
        ?.textContent ?? "";
    if (content.includes("fresh-worktree-")) freshSeen = true;
    if (freshSeen && content.includes("active-older"))
      root.dataset.fixtureOldGenerationReappeared = "true";
  });
  observer.observe(document.getElementById("root")!, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  createRoot(document.getElementById("root")!).render(<TrayPopoverWindow />);
}

// Run the production Repo Changes surface from the existing renderer's real
// fixture entry; only intercept synthetic backend activity reads and Codex
// opener. No query cache injection or direct file/selection mutation.
async function mountActivity() {
  const { repo, demoPaths } = await import("./fixture-data");
  const base = getTransport();
  const now = Date.now();
  const ids = {
    first: "11111111-2222-4333-8444-555555555555",
    second: "22222222-3333-4444-8555-666666666666",
    other: "33333333-4444-4555-8666-777777777777",
    foreign: "/synthetic/orbit-ui/.worktrees/search",
  };
  const first: AgentFileEvent = {
    provider: "codex",
    sessionId: ids.first,
    toolUseId: "session-only",
    worktreePath: repo,
    paths: [],
    status: "pending",
    timestamp: now,
  };
  const second: AgentFileEvent = {
    provider: "codex",
    sessionId: ids.second,
    toolUseId: "apply",
    worktreePath: repo,
    paths: [demoPaths[0]],
    status: "reported",
    timestamp: now - 1000,
  };
  const claude: AgentFileEvent = {
    provider: "claude",
    sessionId: "synthetic-claude",
    toolUseId: "edit",
    worktreePath: repo,
    paths: [demoPaths[0]],
    status: "reported",
    timestamp: now - 2000,
  };
  const foreign: AgentFileEvent = {
    ...second,
    sessionId: ids.other,
    toolUseId: "foreign",
    worktreePath: ids.foreign,
    paths: [demoPaths[1]],
    timestamp: now + 500,
  };
  let events: AgentFileEvent[] = [
    second,
    { ...second },
    foreign,
    claude,
    first,
  ];
  let scope = true;
  let failNext = false;
  window.addEventListener("fixture-agent-control", (event) => {
    switch ((event as CustomEvent<string>).detail) {
      case "settle":
        // Backend-published new snapshot removes the ambiguous actor.
        // The normal 1.5s renderer poll consumes the new observations.
        events = [
          { ...first, status: "ended", timestamp: now + 2000 },
          second,
          foreign,
        ];
        break;
      case "out-of-scope":
        scope = false;
        break;
      case "fail-next-open":
        failNext = true;
        break;
      default:
        reject("Unexpected activity fixture control");
    }
  });
  installTransport({
    async invoke<T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> {
      if (command === "agent_progress_settings")
        return {
          scopeRoots: [repo],
          autoTrackRegistered: false,
          providers: [
            {
              provider: "codex",
              configPath: "/fixture/codex/hooks.json",
              installed: true,
              lastEventAt: now,
            },
            {
              provider: "claude",
              configPath: "/fixture/claude/settings.json",
              installed: true,
              lastEventAt: now - 2000,
            },
          ],
        } as T;
      if (command === "agent_progress_read") {
        expect(args?.repoPath === repo, "Unexpected activity checkout");
        entry(command, {
          repoPath: repo,
          scope,
          events: events.map((e) => ({
            provider: e.provider,
            sessionId: e.sessionId,
            worktreePath: e.worktreePath,
            status: e.status,
          })),
        });
        return { scopeEnabled: scope, events } as T;
      }
      if (command === "agent_progress_active")
        return (scope ? events : []) as T;
      if (command === "git_diff_file") {
        entry(command, args);
        expect(
          args?.repoPath === repo && demoPaths.some((p) => p === args.filePath),
          "Wrong local activity Diff checkout/path",
        );
      }
      if (command === "agent_progress_open_codex_session") {
        entry(command, args);
        expect(
          args?.repoPath === repo &&
            [ids.first, ids.second].includes(String(args?.sessionId)),
          "Wrong Codex session or checkout",
        );
        if (failNext) {
          failNext = false;
          throw Error("Synthetic Codex opener unavailable");
        }
        return undefined as T;
      }
      return base.invoke<T>(command, args);
    },
  });
  // A test-only auxiliary surface hosts the same production toast + native
  // tray event listener as the main window; the actual activity bell is in the
  // existing Repo fixture, not a fake notification counter.
  const auxiliary = document.createElement("div");
  document.body.append(auxiliary);
  // Tauri core's isTauri() requires its native marker; mockIPC installs the
  // IPC handlers but deliberately does not install this marker. Emulate it
  // only for mounting the native event subscription, then restore web mode
  // before mounting the existing browser-only app shell.
  const priorNative = Object.getOwnPropertyDescriptor(window, "isTauri");
  Object.defineProperty(window, "isTauri", { value: true, configurable: true });
  let listenerReady!: () => void;
  const listenerMounted = new Promise<void>((resolve) => {
    listenerReady = resolve;
  });
  function NativeListener() {
    useTrayWorktreeNavigation(true);
    useEffect(() => {
      if (priorNative) Object.defineProperty(window, "isTauri", priorNative);
      else Reflect.deleteProperty(window, "isTauri");
      root.dataset.fixtureNativeListener = "ready";
      listenerReady();
    }, []);
    return <Toaster position="bottom-right" theme="light" />;
  }
  createRoot(auxiliary).render(
    <QueryClientProvider client={queryClient}>
      <NativeListener />
    </QueryClientProvider>,
  );
  window.addEventListener("fixture-tray-edit-wave", (event) => {
    const payload = (event as CustomEvent<unknown>).detail;
    entry("fixture_native_edit_wave", { payload });
    // Official Tauri mock event dispatch exercises the listener, real
    // settings gate and notification producer; not pushNotification directly.
    void emit("tray-worktree-edit-started", payload);
  });
  await listenerMounted;
  await import("./fixture");
}

// Actual SettingsScreen/rail is mounted from the desktop renderer fixture.
// All configure operations affect only this in-memory backend, never a user's
// Codex Home, Claude settings file, hooks, Git checkout or native process.
async function mountSettings() {
  const { repos } = await import("../desktop-layout-browser/fixture-data");
  const base = getTransport();
  const unsupportedClaude = query.has("unsupported-claude");
  const custom = "/fixture/custom-codex";
  const paths = {
    codex: "/fixture/default-codex/hooks.json",
    claude: "/fixture/claude/settings.json",
  };
  type Provider = keyof typeof paths;
  const providers = {
    codex: {
      provider: "codex",
      configPath: paths.codex,
      installed: false,
      supported: true,
      lastEventAt: null as number | null,
    },
    claude: {
      provider: "claude",
      configPath: paths.claude,
      installed: false,
      supported: !unsupportedClaude,
      lastEventAt: null as number | null,
    },
  };
  const roots = new Set<string>([repos[0].path]);
  let autoTrackRegistered = false;
  let failClaude = true;
  const preview = new Map<Provider, string>();
  const changes = {
    codex: [
      "PreToolUse: ^apply_patch$|^Bash$",
      "PostToolUse: ^apply_patch$|^Bash$",
    ],
    claude: [
      "PreToolUse: ^(Edit|Write|Bash)$",
      "PostToolUse: ^(Edit|Write|Bash)$",
      "PostToolUseFailure: ^(Edit|Write|Bash)$",
    ],
  };
  window.addEventListener("fixture-agent-settings-control", (event) => {
    const detail = (event as CustomEvent<string>).detail;
    if (detail === "codex-event") {
      expect(
        providers.codex.installed,
        "Synthetic event before hook installed",
      );
      providers.codex.lastEventAt = Date.now();
    } else if (detail === "claude-ok") failClaude = false;
    else reject("Unexpected agent settings fixture control");
  });
  installTransport({
    async invoke<T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> {
      if (command === "agent_progress_settings") {
        entry(command, {
          scopeRoots: [...roots],
          autoTrackRegistered,
          providers: Object.values(providers).map((p) => ({
            provider: p.provider,
            installed: p.installed,
            supported: p.supported,
            lastEventAt: p.lastEventAt,
            configPath: p.configPath,
          })),
        });
        return {
          scopeRoots: [...roots],
          autoTrackRegistered,
          providers: structuredClone(Object.values(providers)),
        } as T;
      }
      if (command === "agent_progress_configure") {
        entry(command, args);
        expect(
          args?.provider === "codex" || args?.provider === "claude",
          "Unexpected agent provider",
        );
        const provider = args.provider as Provider;
        expect(
          providers[provider].supported,
          "Unsupported platform attempted hook configuration",
        );
        expect(
          provider === "codex"
            ? args.configRoot === custom
            : args.configRoot === undefined,
          "Wrong explicit Codex Home or cross-provider path",
        );
        const configPath =
          provider === "codex" ? custom + "/hooks.json" : paths.claude;
        const action = args.action;
        expect(
          action === "preview" || action === "install" || action === "remove",
          "Unexpected hook action",
        );
        if (action === "preview") {
          preview.set(provider, configPath);
          return {
            ...providers[provider],
            configPath,
            changes: changes[provider],
          } as T;
        }
        expect(
          preview.get(provider) === configPath,
          "Hook mutation without exact provider/path preview",
        );
        if (action === "install") {
          expect(!providers[provider].installed, "Duplicate install");
          if (provider === "claude" && failClaude)
            throw Error("Synthetic Claude hook configuration unavailable");
          providers[provider].installed = true;
          providers[provider].lastEventAt = null;
          providers[provider].configPath = configPath;
        } else {
          expect(providers[provider].installed, "Remove for uninstalled hook");
          providers[provider].installed = false;
          providers[provider].lastEventAt = null;
        }
        preview.delete(provider);
        return { ...providers[provider], changes: changes[provider] } as T;
      }
      if (command === "agent_progress_set_scope") {
        entry(command, args);
        expect(
          !autoTrackRegistered &&
            typeof args?.enabled === "boolean" &&
            repos.some((r) => r.path === args.repoPath),
          "Invalid or automatic-mode manual scope mutation",
        );
        const target = String(args.repoPath);
        if (args.enabled) roots.add(target);
        else roots.delete(target);
        return { scopeRoots: [...roots] } as T;
      }
      if (command === "agent_progress_set_auto_tracking") {
        entry(command, args);
        expect(typeof args?.enabled === "boolean", "Invalid automatic scope");
        autoTrackRegistered = args.enabled;
        return undefined as T;
      }
      if (
        command === "agent_progress_active" ||
        command === "agent_progress_recent_repositories"
      )
        return [] as T;
      return base.invoke<T>(command, args);
    },
  });
  await import("../desktop-layout-browser/fixture");
}
if (surface === "tray") mountTray();
else if (surface === "settings") void mountSettings();
else void mountActivity();
