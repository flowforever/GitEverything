import { QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { Toaster } from "sonner";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import "@/features/pulls/review-workbench.css";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useMrChatStore } from "@/features/pulls/mr-chat/store";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import {
  branchRulesOptions,
  sharedBranchRulesOptions,
} from "@/lib/branch-rules/queries";
import { EMPTY_BRANCH_RULES } from "@/lib/branch-rules/types";
import type { PrDetails, PrThreadOut, ReviewThreadsOut } from "@/lib/git/types";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";
import { conversationReads } from "../conversation-fixture-data";

const scenario =
  new URLSearchParams(location.search).get("scenario") ?? "normal";
const identity = {
  host: "git.example.test",
  repoFullName: "team/actions",
  number: 7,
};
const repoPath = "/fixture/actions";
const commonIdentity = repoPath + "/.git";
const headSha = "a".repeat(40);
const baseSha = "b".repeat(40);
const source = "feat/review-actions";
const url = "https://git.example.test/team/actions/-/merge_requests/7";
const file = "src/main.ts";
const oldText =
  "// synthetic MR\nconst seed = 1;\nexport const result = seed + 1;\n// end\n";
const newText =
  "// synthetic MR\nconst seed = 1;\nexport const result = seed + 5;\n// end\n";
const patch = [
  "diff --git a/src/main.ts b/src/main.ts",
  "index 1111aaa..2222bbb 100644",
  "--- a/src/main.ts",
  "+++ b/src/main.ts",
  "@@ -1,4 +1,4 @@",
  " // synthetic MR",
  " const seed = 1;",
  "-export const result = seed + 1;",
  "+export const result = seed + 5;",
  " // end",
  "",
].join("\n");
const reads = conversationReads({
  ...identity,
  source,
  url,
  headSha,
  files: [{ path: file, additions: 1, deletions: 1 }],
  diff: patch,
  reviewCenter: true,
});
const details = reads.get("forge_pr_view") as PrDetails;
details.author = "maya.chen";
if (scenario === "no-head") {
  details.headSha = null;
  details.commits = [];
  delete details.gitlabDiffRefs;
}
if (scenario === "denied")
  reads.set("forge_repo_write_access", {
    canPush: false,
    canTriage: false,
    role: "Guest",
    repo: identity.repoFullName,
    unknownReason: null,
  });
const threads = reads.get("forge_pr_review_threads") as ReviewThreadsOut;
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  diffViewMode: "split" as const,
  diffFileListCollapsed: false,
  autoCheckUpdates: false,
  seenGuideNudge: true,
  theme: "light" as const,
  recentRepos: [
    {
      name: "actions",
      repoName: "actions",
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
const root = document.documentElement;
root.dataset.appBrand = "giteverything";
const trace: Array<{ command: string; args?: Record<string, unknown> }> = [];
function record(command: string, args?: Record<string, unknown>) {
  trace.push({ command, args });
  root.dataset.actionsTrace = JSON.stringify(trace);
}
const violation = (message: string): never => {
  root.dataset.actionsViolation = [root.dataset.actionsViolation, message]
    .filter(Boolean)
    .join("; ");
  throw Error(message);
};
const expect = (value: unknown, message: string) => {
  if (!value) violation(message);
};
root.dataset.actionsTrace = "[]";
root.dataset.actionsViolation = "";
const prefix = "ge-mr-actions-fixture:";
const knownStores =
  /^(settings|pr-reviews|notifications|notification-overrides|analytics|pr-review-drafts|jira-links|repo-lens|mr-chat|agent-sessions)\.json$/;
const stores = new Map<
  number,
  { name: string; data: Record<string, unknown> }
>();
function load(name: string): Record<string, unknown> {
  const raw = sessionStorage.getItem(prefix + name);
  return raw ? JSON.parse(raw) : name === "settings.json" ? { settings } : {};
}
// Synthetic persisted app-data only; page reload reads it through the real
// native store API. Drafts are never seeded, and other stores cannot save them.
mockWindows("main");
mockIPC(
  (command, raw) => {
    const args = (raw ?? {}) as Record<string, unknown>;
    if (command === "plugin:store|load") {
      const name = String(args.path);
      expect(knownStores.test(name), "unexpected fixture store " + name);
      const existing = [...stores].find(([, store]) => store.name === name);
      if (existing) return existing[0];
      const rid = stores.size + 1;
      stores.set(rid, { name, data: load(name) });
      return rid;
    }
    if (command.startsWith("plugin:store|")) {
      const store = stores.get(Number(args.rid));
      if (!store) return violation("unknown synthetic store handle");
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
          store.data = load(store.name);
          return;
        case "plugin:store|save":
          sessionStorage.setItem(
            prefix + store.name,
            JSON.stringify(store.data),
          );
          record(command, { store: store.name });
          return;
      }
    }
    return violation("unexpected isolated native command " + command);
  },
  { shouldMockEvents: true },
);
const bytes = (text: string) => ({
  base64: btoa(text),
  size: new TextEncoder().encode(text).length,
  mime: null,
  tooLarge: false,
});
let approved = false;
let approvalAttempts = 0;
let batchAttempts = 0;
function fakeComment(id: string, body: string): PrThreadOut {
  return {
    id,
    author: "alex.lee",
    authorAvatarUrl: "",
    body,
    date: "2026-10-01T09:00:00Z",
    state: "",
    url: url + "#note_" + id,
    viewerDidAuthor: true,
    isMinimized: false,
    minimizedReason: "",
    reviewId: "",
  };
}
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (command.includes("diagnostic")) return undefined as T;
    record(command, args);
    if (command === "git_repo_identity") {
      expect(args?.repoPath === repoPath, "wrong checkout identity");
      return commonIdentity as T;
    }
    if (command === "app_store_lock_acquire") return null as T;
    if (command === "repo_origin_path")
      return {
        path: identity.repoFullName,
        host: identity.host,
        authority: identity.host,
        provider: "gitlab",
      } as T;
    if (command === "git_pr_snapshot_comparison") {
      expect(
        args?.repoPath === repoPath &&
          args?.number === identity.number &&
          args?.headSha === headSha &&
          args?.filePath === file &&
          args?.lens === "origin",
        "wrong MR comparison",
      );
      return {
        baseSha,
        headSha,
        oldPath: file,
        newPath: file,
        before: bytes(oldText),
        after: bytes(newText),
        patch,
      } as T;
    }
    if (command === "git_pr_snapshot_files") {
      expect(
        args?.repoPath === repoPath &&
          args?.number === identity.number &&
          args?.headSha === headSha &&
          args?.lens === "origin",
        "wrong MR listing",
      );
      return [{ path: file, undecodable: false }] as T;
    }
    if (command === "git_pr_snapshot_file") {
      expect(
        args?.repoPath === repoPath &&
          args?.headSha === headSha &&
          args?.filePath === file &&
          args?.lens === "origin",
        "wrong MR file",
      );
      return bytes(newText) as T;
    }
    const exactMr = () =>
      expect(
        args?.repoPath === repoPath && args?.number === identity.number,
        "MR mutation targeted another repo/number",
      );
    if (command === "forge_pr_review_submit") {
      exactMr();
      expect(
        args?.lens === "origin" &&
          args?.verdict === "comment" &&
          args?.summary === "Synthetic final review summary",
        "unexpected batch verdict/summary/lens",
      );
      expect(
        JSON.stringify(args?.comments) ===
          JSON.stringify([
            {
              path: file,
              line: 3,
              side: "new",
              body: "Edited private inline draft",
            },
          ]),
        "unexpected batch comment anchor/body",
      );
      batchAttempts++;
      expect(batchAttempts === 1, "duplicate batch submit");
      await delay(120);
      threads.threads.push({
        id: "fixture-posted-thread",
        reviewId: "",
        path: file,
        line: 3,
        startLine: 0,
        side: "new",
        isResolved: false,
        isOutdated: false,
        diffHunk: "",
        comments: [fakeComment("777", "Edited private inline draft")],
      });
      return { posted: 1, total: 1, verdictApplied: true } as T;
    }
    if (command === "forge_pr_thread_reply") {
      exactMr();
      expect(
        args?.threadId === "fixture-posted-thread" &&
          args?.body === "Synthetic remote thread reply" &&
          !Object.hasOwn(args ?? {}, "lens"),
        "unexpected thread reply anchor/body",
      );
      const target = threads.threads.find(
        (t) => t.id === "fixture-posted-thread",
      );
      if (!target || target.comments.some((c) => c.id === "779"))
        return violation("missing target thread or duplicate reply");
      target.comments.push(fakeComment("779", "Synthetic remote thread reply"));
      return undefined as T;
    }
    if (command === "forge_pr_edit_review_comment") {
      exactMr();
      expect(
        args?.commentId === "777" &&
          args?.body === "Edited posted review note" &&
          !Object.hasOwn(args ?? {}, "lens"),
        "unexpected review comment edit id/body",
      );
      const target = threads.threads
        .find((t) => t.id === "fixture-posted-thread")
        ?.comments.find((c) => c.id === "777");
      if (!target || target.body !== "Edited private inline draft")
        return violation("missing target comment or duplicate edit");
      target.body = "Edited posted review note";
      return undefined as T;
    }
    if (command === "forge_pr_comment") {
      exactMr();
      expect(
        args?.lens === "origin" &&
          args?.body === "LGTM" &&
          args?.asBot === null &&
          args?.attachments === null,
        "unexpected plain comment payload",
      );
      expect(
        !details.comments.some((c) => c.id === "778"),
        "duplicate LGTM post",
      );
      details.comments.push(fakeComment("778", "LGTM"));
      return { failedAttachments: [] } as T;
    }
    if (command === "forge_pr_approve") {
      exactMr();
      expect(
        args?.lens === "origin" && !approved,
        "invalid approval target/state",
      );
      approvalAttempts++;
      if (approvalAttempts === 1) {
        await delay(60);
        throw Error("Synthetic approval denied");
      }
      expect(approvalAttempts === 2, "duplicate approval");
      approved = true;
      return undefined as T;
    }
    if (command === "forge_pr_unapprove") {
      exactMr();
      expect(
        approved && !Object.hasOwn(args ?? {}, "lens"),
        "invalid withdrawal state/target",
      );
      approved = false;
      return undefined as T;
    }
    if (command === "forge_pr_close" || command === "forge_pr_reopen") {
      exactMr();
      expect(
        scenario === "normal" && args?.lens === "origin",
        "unapproved state change",
      );
      expect(
        details.state === (command === "forge_pr_close" ? "OPEN" : "CLOSED"),
        "duplicate state change",
      );
      details.state = command === "forge_pr_close" ? "CLOSED" : "OPEN";
      return undefined as T;
    }
    if (command === "forge_pr_merge") {
      exactMr();
      expect(
        ["normal", "stale"].includes(scenario) &&
          details.state === "OPEN" &&
          args?.lens === "origin" &&
          args?.sha === headSha &&
          args?.strategy === "squash" &&
          args?.deleteBranch === false,
        "unsafe merge target/revision/strategy",
      );
      if (scenario === "stale")
        throw Error("Synthetic 409: head revision moved");
      details.state = "MERGED";
      return { queued: false, cleanupWarning: null } as T;
    }
    if (command === "git_fetch") {
      expect(
        scenario === "normal" &&
          details.state === "MERGED" &&
          args?.repoPath === repoPath,
        "unsafe background fetch",
      );
      return undefined as T;
    }
    if (command === "forge_pr_approvals") {
      exactMr();
      return {
        viewerHasApproved: approved,
        approvedBy: approved ? ["alex.lee"] : [],
        approvalsRequired: 1,
        approvalsLeft: approved ? 0 : 1,
        viewerRequestedChanges: false,
      } as T;
    }
    if (command === "forge_pr_review_threads")
      return structuredClone(threads) as T;
    if (command === "forge_pr_view") return structuredClone(details) as T;
    if (command === "agent_progress_settings")
      return { scopeRoots: [], autoTrackRegistered: false } as T;
    if (reads.has(command)) return structuredClone(reads.get(command)) as T;
    // Unknown reads must fail offline, just like other fixture transports. In
    // particular unknown mutation-shaped commands are visible and fail closed.
    if (
      /^(forge_pr_(?:comment|approve|unapprove|thread_create|thread_reply|thread_resolve|edit_review_comment|review_submit|merge|close|request_changes)|git_(?:checkout|switch|reset|commit|push|pull|fetch))$/.test(
        command,
      )
    )
      return violation("unapproved mutation " + command);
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
async function start() {
  await new Promise<void>((onApplied) =>
    useUiStore
      .getState()
      .openRepo({ root: repoPath, name: "actions" }, { onApplied }),
  );
  await new Promise<void>((onApplied) =>
    useUiStore.getState().openPr({
      kind: "remote",
      ref: String(identity.number),
      repoPath,
      repoName: "actions",
      section: scenario === "normal" ? "files" : "conversation",
      document: {
        ...identity,
        title: "Synthetic mutation-safe review",
        repoPath,
        repoName: "actions",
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
          <div className="flex h-dvh min-h-0 min-w-0 flex-col overflow-hidden">
            <RemotePrView repoPath={repoPath} number={identity.number} />
            <Toaster />
            <ConfirmDialogHost />
          </div>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
void start();
