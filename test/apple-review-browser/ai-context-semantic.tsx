import { QueryClientProvider } from "@tanstack/react-query";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@/App.css";
import "@/features/pulls/review-workbench.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import type {
  MrChatContext,
  MrChatSelectionRequest,
} from "@/features/pulls/mr-chat/context";
import { MrChatPane } from "@/features/pulls/mr-chat/MrChatPane";
import { MrChatSidebar } from "@/features/pulls/mr-chat/MrChatSidebar";
import { useMrChatStore } from "@/features/pulls/mr-chat/store";
import { PrReviewPanel } from "@/features/pulls/PrReviewPanel";
import {
  LatestReviewSummary,
  ReviewFindingCard,
} from "@/features/pulls/ReviewFindingCenter";
import {
  usePrDiffContext,
  usePrDiffContextWarmup,
} from "@/features/pulls/usePrDiffContext";
import type { ReviewEvent } from "@/lib/ai/agent";
import type { PrSnapshotComparison } from "@/lib/git/api/pr-snapshot";
import { prSnapshotComparisonOptions } from "@/lib/git/queries/pr-snapshot";
import {
  currentReviewAnchor,
  hasPatchAnchor,
  type ReviewFinding,
  suppliedFindingPath,
} from "@/lib/pulls/review-workbench";
import {
  type PersistedReview,
  reviewHistoryKey,
  reviewPartialsKey,
} from "@/lib/pulls/reviews-history";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import { installTransport } from "@/lib/transport";

const repo = "/fixture/ai-exact";
const detached = repo + "/exact-reviewed-head";
const head = "a".repeat(40),
  base = "b".repeat(40),
  start = "c".repeat(40);
const cmp = JSON.stringify({
  headSha: head,
  targetBranch: "main",
  refs: { baseSha: base, startSha: start, headSha: head },
});
const currentFile = "src/cache-renamed.ts",
  oldFile = "src/cache-old.ts";
const before = "oldValue()\n",
  after = "newPrivateValue()\n";
const patch = `diff --git a/${oldFile} b/${currentFile}\n--- a/${oldFile}\n+++ b/${currentFile}\n@@ -40,1 +41,1 @@\n-before()\n+after()\n`;
const record: PersistedReview = {
  schemaVersion: 1,
  id: "exact-current",
  kind: "remote",
  ref: "7",
  lens: "origin",
  mode: "general",
  model: "fixture",
  title: "Fixture current review",
  headSha: head,
  startedAt: 100,
  finishedAt: 200,
  text: `### [HIGH] [NEW] ${currentFile}:41 — New exact finding\nNew side evidence.\n### [MEDIUM] [OLD] ${currentFile}:40 — Old exact finding\nOld side evidence.\n### [LOW] [NEW] ${currentFile}:40 — Wrong side\nNever navigate.\n### [LOW] [NEW] excluded.ts:41 — Excluded file\nNever navigate.`,
  workbench: {
    format: "finding-headings-v1",
    provider: "codex-cli",
    comparisonKey: cmp,
    suppliedFiles: 1,
    eligiblePaths: [currentFile],
    diffTruncated: false,
    filesUnknown: false,
  },
};
const older: PersistedReview = {
  ...record,
  id: "old-result",
  headSha: "d".repeat(40),
  startedAt: 10,
  finishedAt: 20,
  text: "Original immutable historical review output.",
  workbench: undefined,
};
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  defaultAgent: "codex" as const,
  analyticsEnabled: false,
  autoCheckUpdates: false,
  aiIgnorePatterns: "",
  reviewAi: {
    ...DEFAULT_SETTINGS.reviewAi,
    provider: "codex-cli" as const,
    model: "fixture",
  },
};
const ai = settings.reviewAi;
const chatContext: MrChatContext = {
  mr: { host: "git.example.test", repoFullName: "team/project", number: 7 },
  repoPath: repo,
  url: "https://git.example.test/team/project/-/merge_requests/7",
  title: "UNPROVIDED_TITLE",
  body: "UNPROVIDED_DESCRIPTION",
  baseRefName: "main",
  headRefName: "fix/cache",
  headSha: head,
  files: [{ path: currentFile }, { path: "private-other.ts" }],
  diff: "UNPROVIDED_WHOLE_DIFF",
};
const bytes = (text: string) => ({
  base64: btoa(text),
  mime: null,
  tooLarge: false,
  size: text.length,
});
const comparison: PrSnapshotComparison = {
  baseSha: base,
  headSha: head,
  oldPath: oldFile,
  newPath: currentFile,
  before: bytes(before),
  after: bytes(after),
  patch: `diff --git a/${oldFile} b/${currentFile}\n--- a/${oldFile}\n+++ b/${currentFile}\n@@ -1 +1 @@\n-${before.trim()}\n+${after.trim()}\n`,
};
const lateMode = new URLSearchParams(location.search).has("late");
const firstLate = "src/first-late.ts",
  nextLate = "src/next-ready.ts";
let releaseOld: (() => void) | undefined;
const latePair = (path: string): PrSnapshotComparison => {
  const prefix = path === firstLate ? "FIRST_LATE_ONLY" : "NEXT_READY_ONLY";
  const old = prefix + "_OLD",
    updated = prefix + "_NEW";
  return {
    baseSha: base,
    headSha: head,
    oldPath: path,
    newPath: path,
    before: bytes(old + "\n"),
    after: bytes(updated + "\n"),
    patch: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-${old}\n+${updated}\n`,
  };
};
const chatMode = new URLSearchParams(location.search).has("chat");
const historyMode = new URLSearchParams(location.search).has("history");
const calls: Record<string, unknown>[] = [];
const errors: string[] = [];
let storeRows = [structuredClone(record), structuredClone(older)];
let saveCount = 0;
const storeIds = new Map<number, Map<string, unknown>>();
const storeNames = new Map<string, number>();
function fail(message: string): never {
  errors.push(message);
  throw new Error(message);
}
mockWindows("main");
mockIPC(
  (cmd, args) => {
    const a = (args ?? {}) as Record<string, unknown>;
    if (cmd === "plugin:store|load") {
      const name = String(a.path);
      let rid = storeNames.get(name);
      if (rid === undefined) {
        rid = storeNames.size + 1;
        storeNames.set(name, rid);
        const values = new Map<string, unknown>();
        if (name.endsWith("pr-reviews.json")) values.set(repo, storeRows);
        if (name.endsWith("settings.json")) values.set("settings", settings);
        storeIds.set(rid, values);
      }
      return rid;
    }
    if (cmd.startsWith("plugin:store|")) {
      const values = storeIds.get(Number(a.rid));
      if (!values) return fail("unknown synthetic store rid " + String(a.rid));
      if (cmd.endsWith("|get"))
        return [values.get(String(a.key)) ?? null, values.has(String(a.key))];
      if (cmd.endsWith("|entries")) return Array.from(values.entries());
      if (cmd.endsWith("|reload")) return undefined;
      if (cmd.endsWith("|set")) {
        const value = structuredClone(a.value);
        values.set(String(a.key), value);
        if (String(a.key) === repo && Array.isArray(value))
          storeRows = value as PersistedReview[];
        return undefined;
      }
      if (cmd.endsWith("|save")) {
        saveCount++;
        return undefined;
      }
      if (cmd.endsWith("|delete")) return values.delete(String(a.key));
    }
    if (cmd.startsWith("plugin:event|")) return 0;
    return fail("unexpected fixture plugin " + cmd);
  },
  { shouldMockEvents: true },
);
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (command.includes("diagnostic")) return undefined as T;
    if (command === "git_repo_identity" && args?.repoPath === repo)
      return repo as T;
    if (
      command === "app_store_lock_acquire" ||
      command === "app_store_lock_release"
    )
      return null as T;
    if (
      command === "read_repo_ai_ignore" ||
      command === "git_list_tracked" ||
      command === "agent_models"
    )
      return [] as T;
    if (command === "read_agent_commands") {
      if (args?.repoPath !== repo || args.agent !== "codex")
        return fail("foreign skill lookup");
      calls.push({ command, repoPath: args.repoPath, agent: args.agent });
      return [
        {
          name: "exact-audit",
          kind: "skill",
          scope: "project",
          description: "",
          prompt: "",
          argumentHint: "",
        },
      ] as T;
    }
    if (command === "git_pr_snapshot_comparison") {
      if (
        lateMode &&
        args?.repoPath === repo &&
        args.headSha === head &&
        args.number === 7 &&
        args.lens === "origin" &&
        (args.filePath === firstLate || args.filePath === nextLate)
      ) {
        const path = args.filePath;
        calls.push({ command, path });
        if (path === firstLate) {
          await new Promise<void>((resolve) => {
            releaseOld = resolve;
          });
          calls.push({ command: "old-comparison-delivered", path });
        }
        return latePair(path) as T;
      }
      if (
        args?.repoPath !== repo ||
        args.headSha !== head ||
        args.filePath !== currentFile ||
        args.number !== 7 ||
        args.lens !== "origin"
      )
        return fail("foreign snapshot");
      return comparison as T;
    }
    if (command === "git_fetch_objects") {
      if (
        args?.repoPath !== repo ||
        JSON.stringify(args.refs) !== JSON.stringify([head])
      )
        return fail("wrong review fetch");
      calls.push({ command, repoPath: args.repoPath, refs: args.refs });
      return true as T;
    }
    if (command === "git_review_worktree") {
      if (args?.repoPath !== repo || !Object.values(args).includes(head))
        return fail("wrong exact review checkout");
      calls.push({ command, ...args });
      return detached as T;
    }
    if (
      command === "git_remove_worktree" ||
      command === "git_worktree_remove"
    ) {
      calls.push({ command, ...args });
      return undefined as T;
    }
    if (command === "agent_review") {
      if (
        args?.repoPath !== detached ||
        args.kind !== "codex" ||
        args.repoAware !== false
      )
        return fail("wrong recheck routing");
      calls.push({
        command,
        repoPath: args.repoPath,
        userPrompt: args.userPrompt,
        repoAware: args.repoAware,
      });
      const terminal: ReviewEvent = {
        kind: "done",
        text: "Exact private recheck output.",
        isError: false,
        costUsd: null,
      };
      (args.onEvent as Channel<ReviewEvent>).onmessage(terminal);
      return terminal as T;
    }
    if (command === "agent_session") {
      if (args?.worktreePath !== repo || args.agent !== "codex")
        return fail("foreign chat send");
      calls.push({
        command,
        worktreePath: args.worktreePath,
        userPrompt: args.userPrompt,
      });
      const terminal: ReviewEvent = {
        kind: "done",
        text: "Fixed synthetic MR response.",
        isError: false,
        costUsd: null,
      };
      (args.onEvent as Channel<ReviewEvent>).onmessage(terminal);
      return terminal as T;
    }
    if (command === "repo_origin_path")
      return {
        path: "team/project",
        host: "git.example.test",
        authority: "git.example.test",
        provider: "gitlab",
      } as T;
    if (command === "agent_progress_settings")
      return { scopeRoots: [], providers: [] } as T;
    throw Error("unavailable fixture passive command " + command);
  },
});
queryClient.setDefaultOptions({
  queries: { retry: false, staleTime: Infinity },
});
queryClient.setQueryData(settingsKeys.settings, settings);
queryClient.setQueryData(settingsKeys.secret("ollama"), null);
for (const agent of ["codex", "claude", "copilot", "opencode"])
  queryClient.setQueryData(["agent-models", agent], {
    models: [],
    live: false,
  });
queryClient.setQueryData(
  reviewHistoryKey(repo, "origin", "remote", "7"),
  storeRows,
);
queryClient.setQueryData(reviewPartialsKey(repo, "origin", "remote", "7"), []);
queryClient.setQueryData(["review-workbench-skills", repo, "codex"], []);
queryClient.setQueryData(
  prSnapshotComparisonOptions(repo, 7, head, currentFile, "origin").queryKey,
  comparison,
);
useUiStore.setState({ repoName: "fixture" });
useDiffLayoutStore.setState({ mrChatCollapsed: false });
useMrChatStore.setState({ hydrated: true });
const selected = {
  id: "exact-old",
  kind: "selection" as const,
  path: oldFile,
  lookupPath: currentFile,
  side: "old" as const,
  startLine: 1,
  endLine: 1,
  startColumn: 0,
  endColumn: 8,
  text: "oldValue",
  format: "code" as const,
  headSha: head,
};
const consumed: string[] = [];
const opened: Record<string, unknown>[] = [];
Object.defineProperty(window, "geAiContext", {
  value: () => ({
    calls: structuredClone(calls),
    errors: [...errors],
    storeRows: structuredClone(storeRows),
    saveCount,
    consumed: [...consumed],
    opened: structuredClone(opened),
  }),
});
function Findings() {
  const [stale, setStale] = useState(false);
  const [saved, setSaved] = useState(record);
  const [finding, setFinding] = useState<ReviewFinding>();
  const ref = useRef(false);
  ref.current = stale;
  const key = stale ? cmp.replace("main", "other") : cmp;
  const can = (r: PersistedReview, f: ReviewFinding) =>
    currentReviewAnchor(r, head, key) &&
    suppliedFindingPath(r, f.path) &&
    f.path === currentFile &&
    hasPatchAnchor(patch, f);
  const open = (_r: PersistedReview, f?: ReviewFinding) => {
    if (f) {
      opened.push({ recordId: _r.id, ...f });
      setFinding(f);
    }
  };
  if (historyMode)
    return (
      <PrReviewPanel
        context={{
          title: "Fixture",
          body: "",
          commitSubjects: [],
          repoPath: repo,
          lens: "origin",
          provider: "gitlab",
          headSha: head,
          comparisonKey: cmp,
          loadDiff: async () => ({ text: patch, truncated: false, files: [] }),
        }}
        prKind="remote"
        prRef="7"
        onOpenFinding={open}
        canNavigateFinding={can}
      />
    );
  return (
    <main className="p-4 space-y-3">
      <button
        onClick={() => {
          setStale(true);
          setFinding(undefined);
        }}
      >
        Switch comparison
      </button>
      <LatestReviewSummary
        record={saved}
        currentHead={head}
        comparisonKey={key}
        canNavigate={can}
        onOpen={open}
      />
      {finding && (
        <ReviewFindingCard
          finding={finding}
          onDismiss={() => setFinding(undefined)}
          recheck={{
            record: saved,
            finding,
            repoPath: repo,
            comparisonKey: key,
            patch,
            ai,
            isCurrent: () => !ref.current,
            onSaved: () =>
              setSaved(storeRows.find((r) => r.id === record.id) ?? record),
          }}
        />
      )}
    </main>
  );
}
function LateContext() {
  const [path, setPath] = useState(firstLate);
  const data = {
    filePath: path,
    text: latePair(path).patch!,
    isBinary: false,
    isTruncated: false,
  };
  const target = {
    repoPath: repo,
    number: 7,
    headSha: head,
    lens: "origin" as const,
    path,
    enabled: true,
  };
  usePrDiffContextWarmup(target);
  const resource = usePrDiffContext({ ...target, data, composerOpen: false });
  return (
    <main className="p-3">
      <button onClick={() => setPath(nextLate)}>Select next file</button>
      <button onClick={() => releaseOld?.()}>Deliver old file</button>
      <output aria-label="Current verified file context">
        {path +
          " " +
          resource.state +
          " " +
          JSON.stringify(resource.context ?? null)}
      </output>
    </main>
  );
}
function Chat() {
  const host = useRef<HTMLDivElement>(null);
  const [request, setRequest] = useState<MrChatSelectionRequest | null>(null);
  const [context, setContext] = useState(chatContext);
  const requestFor = (id: string, repoPath: string, h = head) =>
    setRequest({
      id,
      mr: chatContext.mr,
      repoPath,
      headSha: h,
      selection: selected,
    });
  return (
    <main className="h-screen flex flex-col">
      <div ref={host} className="p-2">
        <button onClick={() => requestFor("foreign", "/fixture/foreign")}>
          Foreign selection
        </button>
        <button onClick={() => requestFor("stale", repo, "e".repeat(40))}>
          Stale selection
        </button>
        <button onClick={() => requestFor("exact", repo)}>
          Exact old selection
        </button>
        <button
          onClick={() =>
            setContext({ ...chatContext, headSha: "e".repeat(40) })
          }
        >
          Switch MR head
        </button>
      </div>
      <MrChatPane>
        {({ onCollapse }) => (
          <MrChatSidebar
            context={context}
            lens="origin"
            codeHostRef={host}
            enabled
            onCollapse={onCollapse}
            selectionRequest={request}
            onSelectionConsumed={(id) => consumed.push(id)}
          />
        )}
      </MrChatPane>
    </main>
  );
}
document.documentElement.dataset.appBrand = "giteverything";
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <PanelPortalBoundary>
        <Toaster />
        {lateMode ? <LateContext /> : chatMode ? <Chat /> : <Findings />}
      </PanelPortalBoundary>
    </TooltipProvider>
  </QueryClientProvider>,
);
