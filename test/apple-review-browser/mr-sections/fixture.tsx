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
import { DetachedReviewWindow } from "@/features/review-windows/DetachedReviewWindow";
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

const detached =
  new URLSearchParams(location.search).get("window") === "detached";
const label = "mr-review-fixture";
const identity = {
  host: "git.example.test",
  repoFullName: "team/mr-sections",
  number: 7,
};
const repoPath = "/fixture/mr-sections";
const source = "feat/media";
const url = "https://git.example.test/team/mr-sections/-/merge_requests/7";
const headA = "a".repeat(40),
  base = "b".repeat(40),
  start = "c".repeat(40);
const a: ExpectedGitLabComparison = {
  headSha: headA,
  targetBranch: "master",
  refs: { baseSha: base, startSha: start, headSha: headA },
};
const cases = [
  {
    path: "added.ts",
    oldPath: null,
    before: null,
    after: "export const created = 42;\n// created tail\n",
    additions: 2,
    deletions: 0,
    patch:
      "diff --git a/added.ts b/added.ts\nnew file mode 100644\n--- /dev/null\n+++ b/added.ts\n@@ -0,0 +1,2 @@\n+export const created = 42;\n+// created tail\n",
  },
  {
    path: "deleted.ts",
    oldPath: "deleted.ts",
    before: "export const removed = 99;\n",
    after: null,
    additions: 0,
    deletions: 1,
    patch:
      "diff --git a/deleted.ts b/deleted.ts\ndeleted file mode 100644\n--- a/deleted.ts\n+++ /dev/null\n@@ -1 +0,0 @@\n-export const removed = 99;\n",
  },
  {
    path: "modified.ts",
    oldPath: "modified.ts",
    before: "// context\nexport const updated = 10;\n",
    after: "// context\nexport const updated = 20;\n",
    additions: 1,
    deletions: 1,
    patch:
      "diff --git a/modified.ts b/modified.ts\n--- a/modified.ts\n+++ b/modified.ts\n@@ -1,2 +1,2 @@\n // context\n-export const updated = 10;\n+export const updated = 20;\n",
  },
  {
    path: "renamed.ts",
    oldPath: "old-name.ts",
    before: "// retained line\nexport const renamed = 30;\n",
    after: "// retained line\nexport const renamed = 31;\n",
    additions: 1,
    deletions: 1,
    patch:
      "diff --git a/old-name.ts b/renamed.ts\nsimilarity index 73%\nrename from old-name.ts\nrename to renamed.ts\n--- a/old-name.ts\n+++ b/renamed.ts\n@@ -1,2 +1,2 @@\n // retained line\n-export const renamed = 30;\n+export const renamed = 31;\n",
  },
];
const files = cases.map(({ path, additions, deletions }) => ({
  path,
  additions,
  deletions,
}));
const patch = cases.map((f) => f.patch).join("");
const reads = conversationReads({
  ...identity,
  source,
  url,
  headSha: headA,
  files,
  diff: patch,
  reviewCenter: true,
});
const details = {
  ...(reads.get("forge_pr_view") as PrDetails),
  body: "Independent MR section fixture overview",
  gitlabDiffRefs: a.refs,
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
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  diffViewMode: "split" as const,
  diffFileListCollapsed: false,
  autoCheckUpdates: false,
  seenGuideNudge: true,
  theme: "light" as const,
  recentRepos: [
    {
      name: "revision",
      repoName: "revision",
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
const initialDoc = {
  ...identity,
  title: "Immutable media fixture",
  repoPath,
  repoName: "mr-sections",
  url,
  section: "files" as const,
  selectedPath: "modified.ts",
  selectedCommitOid: "b".repeat(40),
};
const privateNote = "Exact detached private draft";
const snapshot = {
  document: initialDoc,
  drafts: { [documentId(identity) + "|comment"]: privateNote },
  chatSessions: [],
  uploads: [],
  chatCollapsed: true,
  selectedChat: null,
  scroll: { diff: { top: 0, left: 0 } },
};
if (detached)
  Object.defineProperty(globalThis, "isTauri", {
    value: true,
    configurable: true,
  });
mockWindows(detached ? label : "main");
mockIPC(
  (command, raw) => {
    const args = (raw ?? {}) as Record<string, unknown>;
    if (detached && command === "review_window_boot") {
      record(command, args);
      return structuredClone(snapshot);
    }
    if (
      detached &&
      [
        "review_window_ready",
        "review_window_set_parked",
        "plugin:window|set_title",
        "record_diagnostic_event",
      ].includes(command)
    ) {
      record(command, args);
      return;
    }
    if (detached && command === "review_window_return") {
      record(command, args);
      expect(args.dock === true, "unexpected close instead of dock");
      root.dataset.returnedSnapshot = JSON.stringify(args.snapshot);
      return;
    }
    if (detached && command === "plugin:app|identifier")
      return "io.github.flowforever.gitdesktop";
    if (detached && command === "plugin:app|version") return "0.15.111";
    if (command === "plugin:store|load") {
      const name = String(args.path);
      expect(
        /^(settings|pr-reviews|notifications|notification-overrides|analytics|pr-review-drafts|jira-links|repo-lens|mr-chat|agent-sessions)\.json$/.test(
          name,
        ) ||
          (detached && /^(local-prs|scripts|automations)\.json$/.test(name)),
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
      if (
        store.name === "settings.json" &&
        command === "plugin:store|set" &&
        key === "settings"
      ) {
        store.data[key] = args.value;
        return;
      }
      if (store.name === "settings.json" && command === "plugin:store|save")
        return;
      record(command, { store: store.name, ...args });
      return violation("unexpected fixture store mutation " + command);
    }
    return violation("unexpected isolated IPC command " + command);
  },
  { shouldMockEvents: true },
);
const bytes = (text: string) => ({
  base64: btoa(text),
  size: text.length,
  mime: null,
  tooLarge: false,
});
const commitPatch =
  "diff --git a/modified.ts b/modified.ts\n--- a/modified.ts\n+++ b/modified.ts\n@@ -1,2 +1,2 @@\n // context\n-export const updated = 4;\n+export const updated = 10;\n";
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
      expect(
        !args?.expectedComparison ||
          JSON.stringify(args.expectedComparison) === JSON.stringify(a),
        "wrong comparison",
      );
      return patch as T;
    }
    if (command === "forge_pr_commit_diff") {
      expect(
        args?.repoPath === repoPath &&
          args?.number === 7 &&
          args?.oid === "b".repeat(40),
        "incorrect commit diff identity",
      );
      return commitPatch as T;
    }
    if (command === "forge_commit_comments") {
      expect(
        args?.repoPath === repoPath &&
          args?.sha === "b".repeat(40) &&
          args?.lens === "origin",
        "incorrect commit comments identity",
      );
      return [] as T;
    }
    if (command === "agent_detect") return [] as T;
    if (
      command === "read_agent_commands" ||
      command === "read_repo_instructions" ||
      command === "read_repo_ai_ignore"
    )
      return null as T;
    if (command === "forge_pr_external_reviews") return [] as T;
    if (command === "git_pr_snapshot_comparison") {
      exactMr();
      expect(args?.headSha === headA, "wrong comparison head");
      const f = cases.find((f) => f.path === args?.filePath);
      if (!f) return violation("unknown comparison path");
      return {
        baseSha: base,
        headSha: headA,
        oldPath: f.oldPath,
        newPath: f.after === null && f.path !== "opaque.dat" ? null : f.path,
        before: f.before === null ? null : bytes(f.before),
        after: f.after === null ? null : bytes(f.after),
        patch: f.patch,
      } as T;
    }
    if (command === "git_pr_snapshot_files") {
      exactMr();
      expect(args?.headSha === headA, "wrong files head");
      return cases
        .filter((f) => f.after !== null || f.path === "opaque.dat")
        .map((f) => ({ path: f.path, undecodable: false })) as T;
    }
    if (command === "git_pr_snapshot_file") {
      expect(
        args?.repoPath === repoPath &&
          args?.lens === "origin" &&
          args?.headSha === headA,
        "wrong file snapshot identity",
      );
      const f = cases.find((f) => f.path === args?.filePath);
      if (!f) return violation("unknown snapshot path");
      return (f.after === null ? null : bytes(f.after)) as T;
    }
    if (command === "git_file_base64") {
      expect(
        args?.repoPath === repoPath &&
          [base, headA].includes(String(args?.rev)),
        "wrong file revision",
      );
      const f = cases.find((f) =>
        args?.rev === base
          ? f.oldPath === args?.filePath
          : f.path === args?.filePath,
      );
      if (!f) return violation("unknown file revision");
      const t = args?.rev === base ? f.before : f.after;
      return (t === null ? null : bytes(t)) as T;
    }
    if (command === "system_health")
      return {
        system: { os: "linux", osVersion: "test", arch: "x64" },
        tools: [],
      } as T;
    if (
      command === "get_secret" ||
      command === "git_find_remote_pr_resolve" ||
      command === "read_repo_syntax"
    )
      return null as T;
    if (command === "forge_repo_labels") return [] as T;
    if (command === "git_objects_present") return false as T;
    if (command === "agent_progress_settings")
      return { scopeRoots: [], autoTrackRegistered: false } as T;
    if (detached && command === "forge_repo_visibility") {
      expect(args?.repoPath === repoPath, "unexpected visibility lookup");
      return { visibility: "private", isFork: false, parent: null } as T;
    }
    if (detached && command === "app_store_lock_acquire") {
      expect(args?.store === "settings.json", "unexpected store lock target");
      return "synthetic-settings-lock" as T;
    }
    if (detached && command === "app_store_lock_release") {
      expect(args?.id === "synthetic-settings-lock", "unexpected lock release");
      return undefined as T;
    }
    // RepositoryView runs local stale-operation sweeps at startup. This
    // disposable synthetic checkout contains no worktrees/abandoned updates;
    // assert exact target + empty preserve set, simulate no-op only.
    if (detached && command === "git_cleanup_orphaned_resolve_worktrees") {
      expect(
        args?.repoPath === repoPath && JSON.stringify(args?.keepPaths) === "[]",
        "unexpected local cleanup scope",
      );
      return undefined as T;
    }
    if (detached && command === "git_close_abandoned_local_pr_updates") {
      expect(
        args?.repoPath === repoPath && JSON.stringify(args?.keepOpIds) === "[]",
        "unexpected local update sweep scope",
      );
      return 0 as T;
    }
    if (detached && command === "git_repo_owners") {
      expect(
        JSON.stringify(args?.repoPaths) === JSON.stringify([repoPath]),
        "unexpected owner lookup",
      );
      return [
        {
          path: repoPath,
          owner: "team",
          host: identity.host,
          provider: "gitlab",
        },
      ] as T;
    }
    if (
      detached &&
      [
        "git_op_state",
        "git_oplog_check",
        "git_worktree_list_user",
        "git_remote_branches",
        "git_stash_count",
        "git_log",
        "git_refs_stamp",
        "forge_session_health",
        "forge_pr_poll",
        "forge_ci_run_list",
      ].includes(command)
    ) {
      expect(args?.repoPath === repoPath, "unexpected repository read");
      const known: Record<string, unknown> = {
        git_op_state: {
          merging: false,
          rebasing: false,
          cherryPicking: false,
          reverting: false,
          editPaused: false,
          rebaseStop: null,
        },
        git_oplog_check: [],
        git_worktree_list_user: [],
        git_remote_branches: [],
        git_stash_count: 0,
        git_log: [],
        git_refs_stamp: "synthetic-stable-refs",
        forge_session_health: {
          provider: "gitlab",
          host: identity.host,
          state: "healthy",
          login: "alex.lee",
          active: null,
          detail: null,
          method: null,
          expiresAt: null,
          daysLeft: null,
          resetAt: null,
        },
        forge_pr_poll: [],
        forge_ci_run_list: [],
      };
      return known[command] as T;
    }
    if (reads.has(command)) return structuredClone(reads.get(command)) as T;
    return violation("unexpected fixture command " + command);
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
  if (!detached)
    await new Promise<void>((onApplied) =>
      useUiStore
        .getState()
        .openRepo({ root: repoPath, name: "mr-sections" }, { onApplied }),
    );
  if (!detached)
    await new Promise<void>((onApplied) =>
      useUiStore.getState().openPr({
        kind: "remote",
        ref: String(identity.number),
        repoPath,
        repoName: "mr-sections",
        section: "conversation",
        document: {
          ...identity,
          title: "Immutable media fixture",
          repoPath,
          repoName: "mr-sections",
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
          {detached ? <DetachedReviewWindow /> : <Fixture />}
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
void startFixture();
