import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import "@/features/pulls/review-workbench.css";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useMrChatStore } from "@/features/pulls/mr-chat/store";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import {
  branchRulesOptions,
  sharedBranchRulesOptions,
} from "@/lib/branch-rules/queries";
import { EMPTY_BRANCH_RULES } from "@/lib/branch-rules/types";
import type { ExpectedGitLabComparison, PrDetails } from "@/lib/git/types";
import { useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { MrDocumentDraftScope } from "@/lib/pulls/mr-document-drafts";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";
import { conversationReads } from "../conversation-fixture-data";

const identity = {
  host: "git.example.test",
  repoFullName: "team/concurrent",
  number: 7,
};
const repoPath = "/fixture/concurrent";
const source = "feat/context";
const url = "https://git.example.test/team/concurrent/-/merge_requests/7";
const head = "a".repeat(40),
  base = "b".repeat(40),
  start = "c".repeat(40);
const comparison: ExpectedGitLabComparison = {
  headSha: head,
  targetBranch: "master",
  refs: { headSha: head, baseSha: base, startSha: start },
};
const bytes = (text: string) => ({
  base64: btoa(text),
  size: new TextEncoder().encode(text).length,
  mime: null,
  tooLarge: false,
});
function snapshot(path: string, tag: string) {
  const before = Array.from(
    { length: 70 },
    (_, i) => tag + " context " + String(i + 1).padStart(2, "0"),
  );
  const after = [...before];
  before[19] = tag + " old first";
  after[19] = tag + " new first";
  before[49] = tag + " old second";
  after[49] = tag + " new second";
  const prefix = `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n`;
  const rows = (from: number, to: number) =>
    before
      .slice(from, to)
      .flatMap((line, i) =>
        line === after[from + i]
          ? [" " + line]
          : ["-" + line, "+" + after[from + i]],
      )
      .join("\n");
  return {
    path,
    partial: `${prefix}@@ -19,3 +19,3 @@\n${rows(18, 21)}\n@@ -49,3 +49,3 @@\n${rows(48, 51)}\n`,
    before: before.join("\n") + "\n",
    after: after.join("\n") + "\n",
    pair: {
      baseSha: base,
      headSha: head,
      oldPath: path,
      newPath: path,
      before: bytes(before.join("\n") + "\n"),
      after: bytes(after.join("\n") + "\n"),
      patch: `${prefix}@@ -1,70 +1,70 @@\n${rows(0, 70)}\n`,
    },
  };
}
const alpha = snapshot("src/alpha.txt", "ALPHA");
const beta = snapshot("src/beta.txt", "BETA");
const all = [alpha, beta];
const reads = conversationReads({
  ...identity,
  source,
  url,
  headSha: head,
  files: all.map((f) => ({ path: f.path, additions: 2, deletions: 2 })),
  diff: all.map((f) => f.partial).join(""),
  reviewCenter: true,
});
const details = {
  ...(reads.get("forge_pr_view") as PrDetails),
  body: "Synthetic concurrent context overview",
  gitlabDiffRefs: comparison.refs,
};
const root = document.documentElement;
root.dataset.appBrand = "giteverything";
root.dataset.refreshTrace = "[]";
root.dataset.refreshViolation = "";
const trace: Array<{ command: string; args?: Record<string, unknown> }> = [];
const record = (command: string, args?: Record<string, unknown>) => {
  trace.push({ command, args });
  root.dataset.refreshTrace = JSON.stringify(trace);
};
const violation = (message: string): never => {
  root.dataset.refreshViolation = [root.dataset.refreshViolation, message]
    .filter(Boolean)
    .join("; ");
  throw Error(message);
};
const expect = (condition: unknown, message: string) => {
  if (!condition) violation(message);
};
const pending = new Map<string, () => void>();
const released = new Set<string>();
window.addEventListener("fixture-release-snapshot", (event) => {
  const path = (event as CustomEvent<string>).detail;
  const resolve = pending.get(path);
  if (!resolve) return violation("release without pending snapshot " + path);
  pending.delete(path);
  released.add(path);
  resolve();
});
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  diffViewMode: "unified" as const,
  diffFileListCollapsed: false,
  autoCheckUpdates: false,
  seenGuideNudge: true,
  theme: "light" as const,
  recentRepos: [
    {
      name: "concurrent",
      repoName: "concurrent",
      path: repoPath,
      owner: "team",
      host: identity.host,
      provider: "gitlab" as const,
      visibility: "private" as const,
      isFork: false,
      lastOpenedAt: "2026-10-01T08:00:00Z",
    },
  ],
};
const stores = new Map<
  number,
  { name: string; data: Record<string, unknown> }
>();
mockWindows("main");
mockIPC(
  (command, raw) => {
    const args = (raw ?? {}) as Record<string, unknown>;
    if (command === "plugin:store|load") {
      const name = String(args.path);
      expect(
        /^(settings|pr-reviews|notifications|notification-overrides|analytics|pr-review-drafts|jira-links|repo-lens|mr-chat|agent-sessions)\.json$/.test(
          name,
        ),
        "unexpected store " + name,
      );
      const existing = [...stores].find(([, s]) => s.name === name);
      if (existing) return existing[0];
      const rid = stores.size + 1;
      stores.set(rid, {
        name,
        data: name === "settings.json" ? { settings } : {},
      });
      return rid;
    }
    if (command.startsWith("plugin:store|")) {
      const store = stores.get(Number(args.rid));
      if (!store) return violation("unknown store");
      const key = String(args.key);
      if (command === "plugin:store|get")
        return [store.data[key] ?? null, Object.hasOwn(store.data, key)];
      if (command === "plugin:store|has") return Object.hasOwn(store.data, key);
      if (command === "plugin:store|entries") return Object.entries(store.data);
      if (command === "plugin:store|reload") return;
      // No staged review drafts or settings writes are intended in this case.
      record(command, { store: store.name, ...args });
      return violation("unexpected fixture store mutation " + command);
    }
    return violation("unexpected isolated IPC command " + command);
  },
  { shouldMockEvents: true },
);
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (command.includes("diagnostic")) return undefined as T;
    record(command, args);
    if (command === "git_repo_identity") return (repoPath + "/.git") as T;
    if (command === "repo_origin_path")
      return {
        path: identity.repoFullName,
        host: identity.host,
        authority: identity.host,
        provider: "gitlab",
      } as T;
    const exactMr = () =>
      expect(
        args?.repoPath === repoPath &&
          args?.number === identity.number &&
          args?.lens === "origin",
        "incorrect MR read identity",
      );
    if (command === "forge_pr_view") {
      exactMr();
      return structuredClone(details) as T;
    }
    if (command === "forge_pr_diff") {
      exactMr();
      const expected = args?.expectedComparison;
      if (expected)
        expect(
          JSON.stringify(expected) === JSON.stringify(comparison),
          "wrong comparison",
        );
      return all.map((f) => f.partial).join("") as T;
    }
    if (command === "git_pr_snapshot_comparison") {
      exactMr();
      const current = all.find((f) => f.pair.newPath === args?.filePath);
      expect(current && args?.headSha === head, "wrong context file/revision");
      if (!current) return violation("unknown snapshot");
      // Both fixture requests independently start and remain pending. The actual
      // warmup and active consumer must share one exact query; a duplicate
      // attempt is visible and fails, not silently coalesced by the fixture.
      if (pending.has(current.path) || released.has(current.path))
        return violation("duplicate exact snapshot request " + current.path);
      await new Promise<void>((resolve) => pending.set(current.path, resolve));
      record("fixture-snapshot-settled", {
        filePath: current.path,
        headSha: head,
      });
      return structuredClone(current.pair) as T;
    }
    if (command === "git_pr_snapshot_files") {
      exactMr();
      expect(args?.headSha === head, "wrong snapshot inventory");
      return all.map((f) => ({ path: f.path, undecodable: false })) as T;
    }
    if (command === "git_pr_snapshot_file") {
      expect(
        args?.repoPath === repoPath &&
          args?.lens === "origin" &&
          args?.headSha === head,
        "wrong file snapshot identity",
      );
      const current = all.find((f) => f.path === args?.filePath);
      if (!current) return violation("unknown file snapshot");
      return bytes(current.after) as T;
    }
    if (command === "git_file_base64")
      return violation("unexpected mutable checkout read");
    if (command === "agent_progress_settings")
      return { scopeRoots: [], autoTrackRegistered: false } as T;
    if (reads.has(command)) return structuredClone(reads.get(command)) as T;
    if (
      /^(?:forge_pr_(?:comment|approve|unapprove|thread_create|thread_reply|thread_resolve|edit_review_comment|review_submit|merge|close|request_changes)|git_(?:checkout|switch|reset|commit|push|pull|fetch))$/.test(
        command,
      )
    )
      return violation("unexpected mutation " + command);
    throw Error("Unexpected fixture command " + command);
  },
});
commitTheme(settings);
queryClient.setDefaultOptions({ queries: { retry: false } });
queryClient.setQueryData(settingsKeys.settings, settings);
queryClient.setQueryData(
  branchRulesOptions(repoPath).queryKey,
  EMPTY_BRANCH_RULES,
);
queryClient.setQueryData(
  sharedBranchRulesOptions(repoPath).queryKey,
  EMPTY_BRANCH_RULES,
);
useDiffLayoutStore.setState({ mrChatCollapsed: true });
useMrChatStore.setState({ hydrated: true });
function Fixture() {
  useHotkeysListener();
  return (
    <div className="flex h-dvh min-h-0 min-w-0 flex-col overflow-hidden">
      <MrDocumentDraftScope id={documentId(identity)}>
        <RemotePrView
          repoPath={repoPath}
          number={identity.number}
          retainedDocument
        />
      </MrDocumentDraftScope>
      <Toaster />
    </div>
  );
}
async function startFixture() {
  await new Promise<void>((onApplied) =>
    useUiStore
      .getState()
      .openRepo({ root: repoPath, name: "concurrent" }, { onApplied }),
  );
  await new Promise<void>((onApplied) =>
    useUiStore.getState().openPr({
      kind: "remote",
      ref: String(identity.number),
      repoPath,
      repoName: "concurrent",
      section: "conversation",
      document: {
        ...identity,
        title: "Concurrent context",
        repoPath,
        repoName: "concurrent",
        url,
      },
      onApplied,
    }),
  );
  const mount = document.getElementById("root");
  if (!mount) throw Error("missing mount");
  createRoot(mount).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <Fixture />
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
void startFixture();
