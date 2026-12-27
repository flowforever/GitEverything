import { QueryClientProvider } from "@tanstack/react-query";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import type { ReviewEvent } from "@/lib/ai/agent";
import {
  branchRulesOptions,
  sharedBranchRulesOptions,
} from "@/lib/branch-rules/queries";
import { EMPTY_BRANCH_RULES } from "@/lib/branch-rules/types";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";
import { conversationReads } from "./conversation-fixture-data";

// Real retained GitLab MR document + actual docked MR Chat. All native,
// provider, storage and clipboard operations terminate in this fixture only.
// No seed of chat sessions or turns: real hydrate, send, resume and persistence.
const query = new URLSearchParams(location.search);
const scenario = query.get("scenario") ?? "codex";
if (
  !["codex", "claude", "excluded", "unsupported", "security"].includes(scenario)
)
  throw Error("Invalid chat fixture scenario");
const agent = scenario === "claude" ? "claude" : "codex";
const repoPath = "/fixture/mr-chat";
const headSha = "a".repeat(40);
const baseSha = "b".repeat(40);
const startSha = "c".repeat(40);
const identity = {
  host: "git.example.test",
  repoFullName: "team/project",
  number: 42,
};
const mrUrl = "https://git.example.test/team/project/-/merge_requests/42";
const publicPath = "src/navigation/resolve.ts";
const privatePath = "src/private/fixture-secret.ts";
const versions = new Map([
  [
    publicPath,
    {
      before:
        "const first = true;\nconst workspace = baseSnapshot;\nconst last = true;\n",
      after:
        "const first = true;\nconst workspace = targetSnapshot;\nconst last = true;\n",
    },
  ],
  [
    privatePath,
    {
      before:
        "const first = true;\nconst secret = oldSyntheticSecret;\nconst last = true;\n",
      after:
        "const first = true;\nconst secret = newSyntheticSecret;\nconst last = true;\n",
    },
  ],
]);
function diffFor(path: string) {
  const version = versions.get(path);
  if (!version) throw Error("Unexpected fixture file");
  return [
    "diff --git a/" + path + " b/" + path,
    "index 1111aaa..2222bbb 100644",
    "--- a/" + path,
    "+++ b/" + path,
    "@@ -1,3 +1,3 @@",
    " const first = true;",
    "-" + version.before.split("\n")[1],
    "+" + version.after.split("\n")[1],
    " const last = true;",
    "",
  ].join("\n");
}
const files = [...versions.keys()].map((path) => ({
  path,
  additions: 1,
  deletions: 1,
}));
const reads = conversationReads({
  ...identity,
  source: "feat/fixture-chat",
  url: mrUrl,
  headSha,
  files,
  diff: files.map(({ path }) => diffFor(path)).join(""),
  reviewCenter: true,
});
const hostileTitle =
  '<script>document.documentElement.dataset.fixtureExecuted="1"</script>';
if (scenario === "security") {
  reads.set("forge_pr_view", {
    ...(reads.get("forge_pr_view") as Record<string, unknown>),
    title: hostileTitle,
    body: [
      "## Synthetic hostile MR description",
      '<a href="javascript:document.documentElement.dataset.fixtureExecuted=1">Script URL</a>',
      '<a href="//untrusted.invalid/synthetic-token">Authority link</a>',
      '<form action="https://untrusted.invalid/form"><button>Blocked form</button></form>',
      '<script>document.documentElement.dataset.fixtureExecuted="1"</script>',
      '<span onclick="document.documentElement.dataset.fixtureExecuted=1">Inline event</span>',
    ].join("\n\n"),
  });
}
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  defaultAgent: agent as "claude" | "codex",
  agentDefaults: {
    codex: { model: "fixture-model", effort: "" as const },
    claude: { model: "fixture-model", effort: "" as const },
  },
  aiIgnorePatterns: "src/private/**",
  customCommands: [
    {
      id: "fixture-command",
      name: "fixture-check",
      description: "Fixture custom review command",
      prompt: "Inspect fixture MR: $ARGUMENTS",
    },
  ],
  autoCheckUpdates: false,
  seenGuideNudge: true,
  theme: query.get("theme") === "dark" ? ("dark" as const) : ("light" as const),
  recentRepos: [
    {
      name: "project",
      repoName: "project",
      path: repoPath,
      owner: "team",
      host: identity.host,
      provider: "gitlab",
      lastOpenedAt: "2026-10-01T08:00:00Z",
    },
  ],
};
const root = document.documentElement;
root.dataset.appBrand = "giteverything";
const trace: Record<string, unknown>[] = [];
function entry(command: string, args?: Record<string, unknown>) {
  const { onEvent: _channel, ...safe } = args ?? {};
  trace.push({ command, ...safe });
  root.dataset.fixtureTrace = JSON.stringify(trace);
}
function reject(message: string): never {
  root.dataset.fixtureViolation = [root.dataset.fixtureViolation, message]
    .filter(Boolean)
    .join("; ");
  throw new Error(message);
}
function expect(condition: unknown, message: string): asserts condition {
  if (!condition) reject(message);
}
const prefix = "ge-chat-fixture:" + scenario + ":";
const stores = new Map<
  number,
  { name: string; data: Record<string, unknown> }
>();
const loadStored = (name: string): Record<string, unknown> => {
  const saved = sessionStorage.getItem(prefix + name);
  return saved
    ? JSON.parse(saved)
    : name === "settings.json"
      ? { settings }
      : {};
};
mockWindows("main");
mockIPC(
  (command, raw) => {
    const args = (raw ?? {}) as Record<string, unknown>;
    if (command === "plugin:store|load") {
      const name = String(args.path);
      expect(
        /^(settings|mr-chats|pr-reviews|notifications|notification-overrides|analytics|jira-links|repo-lens|pr-review-drafts|agent-sessions)\.json$/.test(
          name,
        ),
        "Unexpected fixture store: " + name,
      );
      const existing = [...stores].find(([, store]) => store.name === name);
      if (existing) return existing[0];
      const rid = stores.size + 1;
      stores.set(rid, { name, data: loadStored(name) });
      return rid;
    }
    if (command.startsWith("plugin:store|")) {
      const store = stores.get(Number(args.rid));
      if (!store) return reject("Unknown fixture store handle");
      const key = String(args.key);
      switch (command) {
        case "plugin:store|get":
          return [store.data[key] ?? null, Object.hasOwn(store.data, key)];
        case "plugin:store|has":
          return Object.hasOwn(store.data, key);
        case "plugin:store|entries":
          return Object.entries(store.data);
        case "plugin:store|set":
          store.data[key] = structuredClone(args.value);
          return;
        case "plugin:store|delete":
          return delete store.data[key];
        case "plugin:store|reload":
          store.data = loadStored(store.name);
          return;
        case "plugin:store|save":
          sessionStorage.setItem(
            prefix + store.name,
            JSON.stringify(store.data),
          );
          entry(command, { store: store.name });
          return;
      }
    }
    return reject("Unexpected fixture native command: " + command);
  },
  { shouldMockEvents: true },
);
// Record the real renderer's clipboard API call, without touching the host's
// clipboard (which might belong to another concurrently running workstream).
Object.defineProperty(navigator, "clipboard", {
  configurable: true,
  value: {
    async writeText(text: string) {
      entry("fixture_clipboard_write", { text });
    },
  },
});
type Active = {
  id: string;
  channel: Channel<ReviewEvent>;
  resolve: (terminal: ReviewEvent | null) => void;
  index: number;
  number: number;
  turnId: string;
};
let active: Active | undefined;
let sequence = 0;
const nativeId = "11111111-2222-4333-8444-555555555555";
const callbacks = (
  window as unknown as {
    __TAURI_INTERNALS__: { runCallback(id: number, data: unknown): void };
  }
).__TAURI_INTERNALS__;
const emit = (run: Active, message: ReviewEvent) =>
  callbacks.runCallback(run.channel.id, { index: run.index++, message });
const settle = (run: Active, terminal: ReviewEvent | null) => {
  if (terminal) emit(run, terminal);
  callbacks.runCallback(run.channel.id, { index: run.index, end: true });
  active = undefined;
  run.resolve(terminal);
};
window.addEventListener("fixture-chat-provider", (event) => {
  const run = active;
  if (!run) return reject("No active fixture chat turn");
  switch ((event as CustomEvent<string>).detail) {
    case "steer-ready":
      expect(agent === "codex", "Non-Codex cannot steer");
      emit(run, { kind: "steeringReady", turnId: run.turnId });
      break;
    case "unsupported":
      expect(agent === "codex", "Non-Codex steering event");
      emit(run, { kind: "steeringUnavailable" });
      break;
    case "security-done": {
      expect(scenario === "security", "Unexpected security fixture event");
      const suffix =
        "\n\n" +
        [
          "../outside.ts",
          "%2e%2e/outside.ts",
          "/fixture/mr-chat-other/outside.ts",
          "/fixture/mr-chat/../outside.ts",
          "src/navigation/resolve.ts:0",
          "src/navigation/resolve.ts:2",
        ]
          .map((ref) => "`" + ref + "`")
          .join("\n\n");
      emit(run, { kind: "delta", text: suffix });
      settle(run, {
        kind: "done",
        text: "Synthetic streaming answer " + run.number + suffix,
        isError: false,
        costUsd: null,
      });
      break;
    }
    case "done":
      // Native session deltas and terminal text agree; the renderer stores
      // segments separately for an ordered transcript.
      emit(run, { kind: "delta", text: " · completed" });
      settle(run, {
        kind: "done",
        text: "Synthetic streaming answer " + run.number + " · completed",
        isError: false,
        costUsd: null,
      });
      break;
    default:
      reject("Unknown synthetic provider event");
  }
});
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (command.includes("diagnostic")) return undefined as T;
    entry(command, args);
    if (reads.has(command)) {
      expect(
        args?.repoPath == null || args.repoPath === repoPath,
        "Forge repo retargeted",
      );
      expect(
        args?.number == null || args.number === identity.number,
        "Forge MR retargeted",
      );
      expect(
        args?.lens == null || args.lens === "origin",
        "Forge lens retargeted",
      );
      if (command === "forge_pr_diff" && args?.expectedComparison)
        expect(
          JSON.stringify(args.expectedComparison) ===
            JSON.stringify({
              headSha,
              targetBranch: "master",
              refs: { baseSha, startSha, headSha },
            }),
          "Diff comparison retargeted",
        );
      return reads.get(command) as T;
    }
    switch (command) {
      case "repo_origin_path":
        return {
          path: identity.repoFullName,
          host: identity.host,
          authority: identity.host,
          provider: "gitlab",
        } as T;
      case "git_repo_identity":
        expect(args?.repoPath === repoPath, "Repo identity retargeted");
        return (repoPath + "/.git") as T;
      case "app_store_lock_acquire":
        return null as T;
      case "get_secret":
        return null as T;
      case "agent_detect":
        return {
          found: true,
          authed: "authed",
          path: "/fixture/" + agent,
          version: "fixture",
        } as T;
      case "agent_models":
        return ["fixture-model"] as T;
      case "read_agent_commands":
        expect(
          args?.repoPath === repoPath && args?.agent === agent,
          "Command discovery retargeted",
        );
        return [
          {
            kind: "skill",
            name: "fixture-skill",
            scope: "project",
            description: "Fixture installed skill",
            prompt: "NEVER_UPLOAD_SKILL_CONTENT",
            argumentHint: "",
          },
        ] as T;
      case "agent_progress_settings":
        return { scopeRoots: [], autoTrackRegistered: false } as T;
      case "read_repo_ai_ignore":
        expect(args?.repoPath === repoPath, "Ignore read retargeted");
        return [] as T;
      case "git_list_tracked":
        expect(args?.repoPath === repoPath, "Tracked file list retargeted");
        return [...versions.keys(), ".env.fixture"].map((path) => ({
          path,
          undecodable: false,
        })) as T;
      case "git_filter_ai_ignored":
        expect(
          args?.repoPath === repoPath &&
            Array.isArray(args?.paths) &&
            Array.isArray(args?.exclude) &&
            args.exclude.includes("src/private/**"),
          "AI exclusion scope missing",
        );
        return args.paths.filter((path: string) =>
          path.startsWith("src/private/"),
        ) as T;
      case "git_pr_snapshot_comparison": {
        expect(
          args?.repoPath === repoPath &&
            args?.number === identity.number &&
            args?.headSha === headSha &&
            args?.lens === "origin" &&
            versions.has(String(args?.filePath)),
          "Snapshot comparison retargeted",
        );
        const path = String(args?.filePath);
        const version = versions.get(path)!;
        const bytes = (text: string) => ({
          base64: btoa(text),
          size: text.length,
          mime: null,
          tooLarge: false,
        });
        return {
          baseSha,
          headSha,
          oldPath: path,
          newPath: path,
          before: bytes(version.before),
          after: bytes(version.after),
          patch: diffFor(path),
        } as T;
      }
      case "agent_session":
        expect(
          !active &&
            args?.agent === agent &&
            args?.model === "fixture-model" &&
            args?.worktreePath === repoPath &&
            args?.mcpSelf === true &&
            args?.mcpSelfRemote === "origin" &&
            args?.isolation === "worktree" &&
            typeof args?.sessionId === "string" &&
            Boolean(args?.onEvent),
          "Wrong session invocation",
        );
        return new Promise<ReviewEvent | null>((resolve) => {
          const run: Active = {
            id: String(args?.sessionId),
            channel: args?.onEvent as Channel<ReviewEvent>,
            resolve,
            index: 0,
            number: ++sequence,
            turnId: "fixture-turn-" + sequence,
          };
          active = run;
          if (agent === "codex" && !args?.resume)
            emit(run, { kind: "nativeSession", id: nativeId });
          emit(run, {
            kind: "status",
            text: "Synthetic chat provider working",
          });
          emit(run, {
            kind: "delta",
            text: "Synthetic streaming answer " + run.number,
          });
        }) as Promise<T>;
      case "agent_session_steer":
        expect(
          agent === "codex" &&
            active &&
            args?.sessionId === active.id &&
            args?.expectedTurnId === active.turnId,
          "Steer addressed stale or wrong turn",
        );
        return undefined as T;
      case "agent_review_cancel":
        if (!active || args?.reviewId !== active.id)
          return reject("Stop addressed wrong session");
        settle(active, null);
        return undefined as T;
      case "read_repo_instructions":
        return null as T;
      default:
        // Optional native reads fail visibly rather than silently simulating
        // mutating commands. No transport outside this fixture is installed.
        if (
          /(?:post|comment|approve|merge|push|commit|edit|write|session)/.test(
            command,
          ) &&
          !/^forge_pr_(?:review_threads|timeline|reactions|mergeability|approvals|external_reviews)$/.test(
            command,
          )
        )
          return reject("Unexpected fixture write: " + command);
        throw Error("Unhandled optional fixture command: " + command);
    }
  },
});
queryClient.setDefaultOptions({ queries: { retry: false } });
queryClient.setQueryData(
  branchRulesOptions(repoPath).queryKey,
  EMPTY_BRANCH_RULES,
);
queryClient.setQueryData(
  sharedBranchRulesOptions(repoPath).queryKey,
  EMPTY_BRANCH_RULES,
);
useDiffLayoutStore.setState({ mrChatCollapsed: true });
commitTheme(settings);

async function openMR() {
  await new Promise<void>((onApplied) =>
    useUiStore
      .getState()
      .openRepo({ root: repoPath, name: "project" }, { onApplied }),
  );
  await new Promise<void>((onApplied) =>
    useUiStore.getState().openPr({
      kind: "remote",
      ref: "42",
      repoPath,
      repoName: "project",
      section: "conversation",
      document: {
        ...identity,
        title:
          scenario === "security" ? hostileTitle : "Resolve package sources",
        section: "conversation",
        repoPath,
        repoName: "project",
        url: mrUrl,
      },
      onApplied,
    }),
  );
  const mount = document.getElementById("root");
  if (!mount || useUiStore.getState().selectedPr?.id !== "42")
    return reject("Did not open actual MR");
  createRoot(mount).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
            <RemotePrView repoPath={repoPath} number={42} retainedDocument />
            {scenario === "security" && (
              <Toaster position="bottom-right" theme={settings.theme} />
            )}
          </div>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
  root.dataset.fixtureReady = "true";
}
void openMR();
