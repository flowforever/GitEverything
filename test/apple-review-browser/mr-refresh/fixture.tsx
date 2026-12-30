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
import { rememberReviewChatSelection } from "@/features/pulls/mr-chat/window-selection";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import { captureReview } from "@/features/review-windows/bridge";
import {
  receiveReturnedReview,
  relinquishMainReview,
} from "@/features/review-windows/useReviewWindows";
import {
  branchRulesOptions,
  sharedBranchRulesOptions,
} from "@/lib/branch-rules/queries";
import { EMPTY_BRANCH_RULES } from "@/lib/branch-rules/types";
import type { ExpectedGitLabComparison, PrDetails } from "@/lib/git/types";
import { useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import {
  exportMrDrafts,
  MrDocumentDraftScope,
} from "@/lib/pulls/mr-document-drafts";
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
  repoFullName: "team/revision",
  number: 7,
};
const repoPath = "/fixture/revision";
const file = "src/main.ts";
const decoy = "src/decoy.ts";
const source = "feat/revision";
const url = "https://git.example.test/team/revision/-/merge_requests/7";
const headA = "a".repeat(40);
const headB = "d".repeat(40);
const base = "b".repeat(40);
const start = "c".repeat(40);
const tail = Array.from(
  { length: 120 },
  (_, i) => `// persistent context line ${i + 1}`,
);
const tailText = tail.join("\n") + "\n";
const oldText =
  "// immutable base\nconst seed = 1;\nexport const result = seed + 1;\n// end\n" +
  tailText;
const textA =
  "// immutable base\nconst seed = 1;\nexport const result = seed + 5;\n// end\n" +
  tailText;
const textB =
  "// immutable base\nconst seed = 1;\n// incoming commit shifts line positions\nconst incoming = 17;\nexport const result = seed + incoming;\n// end\n" +
  tailText;
const patchPrefix = [
  "diff --git a/src/main.ts b/src/main.ts",
  "index 1111aaa..2222bbb 100644",
  "--- a/src/main.ts",
  "+++ b/src/main.ts",
];
const patchA = [
  ...patchPrefix,
  "@@ -1,124 +1,124 @@",
  " // immutable base",
  " const seed = 1;",
  "-export const result = seed + 1;",
  "+export const result = seed + 5;",
  " // end",
  ...tail.map((line) => ` ${line}`),
  "",
].join("\n");
const patchB = [
  ...patchPrefix,
  "@@ -1,124 +1,126 @@",
  " // immutable base",
  " const seed = 1;",
  "-export const result = seed + 1;",
  "+// incoming commit shifts line positions",
  "+const incoming = 17;",
  "+export const result = seed + incoming;",
  " // end",
  ...tail.map((line) => ` ${line}`),
  "",
].join("\n");
const decoyOld = "const decoy = 1;\n";
const decoyNew = "const decoy = 2;\n";
const decoyPatch = [
  "diff --git a/src/decoy.ts b/src/decoy.ts",
  "index aaa..bbb 100644",
  "--- a/src/decoy.ts",
  "+++ b/src/decoy.ts",
  "@@ -1 +1 @@",
  "-const decoy = 1;",
  "+const decoy = 2;",
  "",
].join("\n");
const compare = (headSha: string): ExpectedGitLabComparison => ({
  headSha,
  targetBranch: "master",
  refs: { baseSha: base, startSha: start, headSha },
});
const a = compare(headA),
  b = compare(headB);
const reads = conversationReads({
  ...identity,
  source,
  url,
  headSha: headA,
  files: [
    { path: decoy, additions: 1, deletions: 1 },
    { path: file, additions: 1, deletions: 1 },
  ],
  diff: decoyPatch + patchA,
  reviewCenter: true,
});
const initial = reads.get("forge_pr_view") as PrDetails;
initial.author = "maya.chen";
const detailsA = {
  ...initial,
  body: "Old revision overview",
  gitlabDiffRefs: a.refs,
};
const detailsB = {
  ...initial,
  body: "Incoming commit overview",
  headSha: headB,
  gitlabDiffRefs: b.refs,
  files: [
    { path: decoy, additions: 1, deletions: 1 },
    { path: file, additions: 3, deletions: 1 },
  ],
  additions: 4,
  deletions: 2,
  commits: [
    ...initial.commits,
    {
      oid: headB,
      headline: "Shift changed line to five",
      date: "2026-10-01T09:00:00Z",
      author: "maya.chen",
      messageBody: "Synthetic incoming commit.",
    },
  ],
};
let backendHead = headA;
let pendingNewPatch = false;
let releaseNewPatch: (() => void) | undefined;
let newPatchGate: Promise<void> | undefined;
let rejectDetailsOnce = false;
const root = document.documentElement;
root.dataset.appBrand = "giteverything";
root.dataset.fixtureSession = crypto.randomUUID();
root.dataset.backendHead = backendHead;
root.dataset.readHead = "";
root.dataset.refreshTrace = "[]";
root.dataset.refreshViolation = "";
root.dataset.patchWaiting = "false";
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
// These synthetic events model ONLY remote server state changes, never query
// cache, UI state, selection or a React action. The user must explicitly
// refresh the actual retained MR via the real keyboard shortcut.
window.addEventListener("fixture-publish-next-head", () => {
  if (backendHead !== headA)
    return violation("duplicate synthetic incoming commit");
  backendHead = headB;
  pendingNewPatch = true;
  newPatchGate = new Promise<void>((resolve) => {
    releaseNewPatch = resolve;
  });
  root.dataset.backendHead = backendHead;
});
window.addEventListener("fixture-release-next-diff", () => {
  if (
    !pendingNewPatch ||
    !releaseNewPatch ||
    root.dataset.patchWaiting !== "true"
  )
    return violation("new diff not yet requested");
  pendingNewPatch = false;
  releaseNewPatch();
  releaseNewPatch = undefined;
});
window.addEventListener("fixture-rate-limit-refresh", () => {
  rejectDetailsOnce = true;
});
// Read-only use of the production draft export (used for window handoff) to
// verify an inactive old-comparison draft wasn't silently lost or rebound.
// It never imports, modifies or restores a draft.
window.addEventListener("fixture-inspect-private-drafts", () => {
  root.dataset.privateDrafts = JSON.stringify(
    exportMrDrafts(documentId(identity)),
  );
});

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
mockWindows("main");
mockIPC(
  (command, raw) => {
    const args = (raw ?? {}) as Record<string, unknown>;
    if (command === "review_window_destroy") {
      expect(
        args.label === "mr-review-close-fixture",
        "foreign window destroy",
      );
      root.dataset.closedNativeReceipt = "true";
      return;
    }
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
const bytes = (text: string) => ({
  base64: btoa(text),
  size: new TextEncoder().encode(text).length,
  mime: null,
  tooLarge: false,
});
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let readCount = 0;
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
      readCount++;
      const selected = backendHead;
      if (readCount > 1) await delay(220);
      if (rejectDetailsOnce) {
        rejectDetailsOnce = false;
        root.dataset.readHead = "rate-limited";
        throw Error("HTTP 429: synthetic rate limit");
      }
      root.dataset.readHead = selected;
      return structuredClone(selected === headA ? detailsA : detailsB) as T;
    }
    if (command === "forge_pr_diff") {
      exactMr();
      const comparison = args?.expectedComparison as
        | ExpectedGitLabComparison
        | undefined;
      // The real view may prefetch a legacy diff before details disclose the
      // comparison at first mount. Permit that initial A-only read; once a
      // revision is published, no unscoped diff request is accepted.
      if (!comparison && backendHead === headA)
        return (decoyPatch + patchA) as T;
      expect(
        comparison &&
          [a, b].some(
            (ref) => JSON.stringify(ref) === JSON.stringify(comparison),
          ),
        "missing or mismatched expected comparison",
      );
      if (comparison?.headSha === headA) {
        if (backendHead !== headA)
          throw Error("Expected comparison changed before diff fetch");
        return (decoyPatch + patchA) as T;
      }
      expect(backendHead === headB, "new diff requested before published");
      if (pendingNewPatch) {
        root.dataset.patchWaiting = "true";
        await newPatchGate;
        root.dataset.patchWaiting = "false";
      }
      return (decoyPatch + patchB) as T;
    }
    if (command === "git_pr_snapshot_comparison") {
      exactMr();
      expect(
        [file, decoy].includes(String(args?.filePath)) &&
          [headA, headB].includes(String(args?.headSha)),
        "bad snapshot identity",
      );
      const selected = args?.headSha === headA ? headA : headB;
      const selectedPath = String(args?.filePath);
      return {
        baseSha: base,
        headSha: selected,
        oldPath: selectedPath,
        newPath: selectedPath,
        before: bytes(selectedPath === decoy ? decoyOld : oldText),
        after: bytes(
          selectedPath === decoy
            ? decoyNew
            : selected === headA
              ? textA
              : textB,
        ),
        patch:
          selectedPath === decoy
            ? decoyPatch
            : selected === headA
              ? patchA
              : patchB,
      } as T;
    }
    if (command === "git_pr_snapshot_files") {
      exactMr();
      expect(
        [headA, headB].includes(String(args?.headSha)),
        "bad snapshot listing identity",
      );
      return [
        { path: decoy, undecodable: false },
        { path: file, undecodable: false },
      ] as T;
    }
    if (command === "git_pr_snapshot_file") {
      expect(
        args?.repoPath === repoPath &&
          args?.lens === "origin" &&
          [file, decoy].includes(String(args?.filePath)) &&
          [headA, headB].includes(String(args?.headSha)),
        "bad snapshot file identity",
      );
      return bytes(
        args?.filePath === decoy
          ? decoyNew
          : args?.headSha === headA
            ? textA
            : textB,
      ) as T;
    }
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
const fixtureChat = {
  id: "close-reopen-fixture-chat",
  mr: identity,
  repoPath,
  agent: "codex" as const,
  model: "",
  effort: "",
  readOnly: true,
  nativeSessionId: "close-reopen-fixture-native",
  state: "active" as const,
  running: false,
  turns: [
    {
      prompt: "Fixed synthetic prompt",
      narration: "Fixed synthetic completed answer",
      status: "done" as const,
      statusText: "",
      commitHash: null,
      costUsd: null,
      error: null,
    },
  ],
};
useMrChatStore.setState({ hydrated: true, sessions: [fixtureChat] });
rememberReviewChatSelection(documentId(identity), fixtureChat.id);
function Fixture() {
  useHotkeysListener();
  const active = useUiStore(
    (state) => state.workDocuments.activeId === documentId(identity),
  );
  if (!active) return <div data-fixture-review-closed />;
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
      .openRepo({ root: repoPath, name: "revision" }, { onApplied }),
  );
  await new Promise<void>((onApplied) =>
    useUiStore.getState().openPr({
      kind: "remote",
      ref: String(identity.number),
      repoPath,
      repoName: "revision",
      section: "conversation",
      document: {
        ...identity,
        title: "Retained revision",
        repoPath,
        repoName: "revision",
        url,
      },
      onApplied,
    }),
  );
  // Model only the dedicated native return and explicit subsequent open.
  // The actual persisted file choice, draft, and restored geometry remain
  // production renderer behavior; neither event chooses any file or scroll.
  window.addEventListener("fixture-affirmative-close", async () => {
    try {
      delete root.dataset.closeComplete;
      delete root.dataset.closedNativeReceipt;
      delete root.dataset.reopenComplete;
      delete root.dataset.reopenedSessionExact;
      const doc = useUiStore
        .getState()
        .workDocuments.documents.find(
          (entry) => documentId(entry) === documentId(identity),
        );
      if (!doc || doc.selectedPath !== file || !doc.selectedRevisionStamp)
        return violation(
          "fixture close lacks settled nondefault immutable file",
        );
      const snapshot = captureReview(doc);
      expect(
        await relinquishMainReview(documentId(identity)),
        "review removal refused",
      );
      await receiveReturnedReview({
        label: "mr-review-close-fixture",
        snapshot,
        dock: false,
      });
      root.dataset.closeComplete = "true";
    } catch (error) {
      violation(String(error));
    }
  });
  window.addEventListener("fixture-explicit-reopen", async () => {
    try {
      expect(
        root.dataset.closeComplete === "true" &&
          !useUiStore
            .getState()
            .workDocuments.documents.some(
              (entry) => documentId(entry) === documentId(identity),
            ),
        "review already reopened",
      );
      await new Promise<void>((onApplied) =>
        useUiStore.getState().openPr({
          kind: "remote",
          ref: String(identity.number),
          repoPath,
          repoName: "revision",
          section: "files",
          document: {
            ...identity,
            title: "Retained revision",
            repoPath,
            repoName: "revision",
            url,
          },
          onApplied,
        }),
      );
      const doc = useUiStore
        .getState()
        .workDocuments.documents.find(
          (entry) => documentId(entry) === documentId(identity),
        );
      if (!doc) return violation("missing reopened exact owner");
      const snapshot = captureReview(doc);
      expect(
        snapshot.selectedChat === fixtureChat.id &&
          JSON.stringify(snapshot.chatSessions) ===
            JSON.stringify([fixtureChat]),
        "reopened synthetic session drift",
      );
      root.dataset.reopenedSessionExact = "true";
      root.dataset.reopenComplete = "true";
    } catch (error) {
      violation(String(error));
    }
  });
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
