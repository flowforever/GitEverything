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
import type { PrDetails } from "@/lib/git/types";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";
import { conversationReads } from "../conversation-fixture-data";

const identity = {
  host: "git.example.test",
  repoFullName: "team/metadata",
  number: 7,
};
const repoPath = "/fixture/metadata";
const commonIdentity = repoPath + "/.git";
const headSha = "a".repeat(40);
const baseSha = "b".repeat(40);
const source = "feat/worktree-navigation/retain-exact-review-context";
const target = "release/2026.12/long-term-support";
const mode = new URLSearchParams(location.search).get("mode") ?? "known";
const theme =
  new URLSearchParams(location.search).get("variant") === "dark"
    ? "dark"
    : "light";
const description =
  '## Synthetic metadata overview\n\n[Build documentation](https://docs.example.invalid/build)\n\n```tsx\nconst status = "ready";\n```';

const url = "https://git.example.test/team/metadata/-/merge_requests/7";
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
  inlineDiscussion: true,
});
const details = reads.get("forge_pr_view") as PrDetails;
details.title = "Synthetic metadata review";
details.author = "author.fixture";
details.headRefName = source;
details.baseRefName = target;
details.body = description;
const user = (label: string) => ({
  id: label,
  label,
  avatarUrl: "",
  isBot: false,
});
details.assignees = [user("assignee.fixture")];
details.reviewers = [user("reviewer.fixture")];
details.labels = [
  { id: "11", name: "fixture-review", color: "4061a0" },
  { id: "12", name: "requires-validation", color: "a16140" },
];
reads.set("forge_pr_approvals", {
  viewerHasApproved: false,
  approvedBy: ["reviewer.fixture"],
  approvalsRequired: 2,
  approvalsLeft: 1,
  viewerRequestedChanges: false,
});
if (mode === "unknown") {
  details.checks = [];
  details.checksUnknown = true;
  details.reviewersUnknown = true;
  reads.set("forge_gl_mr_merge_state", {
    autoMergeEnabled: false,
    detailedMergeStatus: "checking",
    pipelineStatus: null,
    pipelineUrl: null,
  });
} else if (mode === "failed") {
  details.checks = [{ name: "Synthetic failing test", status: "FAILURE" }];
  reads.set("forge_gl_mr_merge_state", {
    autoMergeEnabled: false,
    detailedMergeStatus: "ci_must_pass",
    pipelineStatus: "failed",
    pipelineUrl: null,
  });
} else if (mode === "empty") {
  details.checks = [];
  details.checksUnknown = false;
  reads.set("forge_gl_mr_merge_state", {
    autoMergeEnabled: false,
    detailedMergeStatus: "mergeable",
    pipelineStatus: null,
    pipelineUrl: null,
  });
}

reads.set("gitlab_work_mr_statuses", [
  {
    url,
    pipelineStatus:
      mode === "known" ? "success" : mode === "failed" ? "failed" : null,
    approved: mode === "unknown" ? null : false,
    myReview: null,
  },
]);
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  diffViewMode: "split" as const,
  diffFileListCollapsed: false,
  autoCheckUpdates: false,
  seenGuideNudge: true,
  theme: theme as "light" | "dark",
  uiLanguage: "en" as const,
  analyticsEnabled: false,
  recordReplay: false,
  seenAnalyticsNotice: true,
  recentRepos: [
    {
      name: "metadata",
      repoName: "metadata",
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
const clipboard: string[] = [];
Object.defineProperty(navigator, "clipboard", {
  configurable: true,
  value: {
    writeText: async (text: string) => {
      clipboard.push(text);
      root.dataset.metadataClipboard = JSON.stringify(clipboard);
    },
  },
});
root.dataset.metadataClipboard = "[]";
const trace: Array<{ command: string; args?: Record<string, unknown> }> = [];
function record(command: string, args?: Record<string, unknown>) {
  trace.push({ command, args });
  root.dataset.metadataTrace = JSON.stringify(trace);
}
const violation = (message: string): never => {
  root.dataset.metadataViolation = [root.dataset.metadataViolation, message]
    .filter(Boolean)
    .join("; ");
  throw Error(message);
};
const expect = (value: unknown, message: string) => {
  if (!value) violation(message);
};
root.dataset.metadataTrace = "[]";
root.dataset.metadataViolation = "";
const prefix = "ge-mr-metadata-fixture:";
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
    if (command === "system_health")
      return {
        system: { os: "linux", osVersion: "fixture", arch: "x86_64" },
        tools: [],
      } as T;
    if (command === "get_secret") {
      expect(
        args?.provider === "anthropic",
        "unexpected synthetic credential lookup",
      );
      return null as T; // Strict synthetic no-key response; never read real keyring.
    }
    if (command === "forge_repo_labels") {
      expect(
        args?.repoPath === repoPath && args?.lens === "origin",
        "wrong label read identity",
      );
      return structuredClone(details.labels) as T;
    }
    if (command === "git_find_remote_pr_resolve") {
      expect(
        args?.repoPath === repoPath &&
          args?.number === identity.number &&
          args?.lens === "origin",
        "wrong conflict-resolution lookup",
      );
      return null as T;
    }
    if (command === "forge_gl_mr_merge_state" && mode === "unknown") {
      expect(
        args?.repoPath === repoPath && args?.number === identity.number,
        "wrong pipeline read identity",
      );
      throw Error("Synthetic pipeline read unavailable");
    }
    if (command === "forge_pr_approvals" && mode === "unknown") {
      expect(
        args?.repoPath === repoPath && args?.number === identity.number,
        "wrong approval read identity",
      );
      throw Error("Synthetic approval read unavailable");
    }
    if (
      command === "forge_pr_view" ||
      command === "forge_pr_approvals" ||
      command === "forge_gl_mr_merge_state" ||
      command === "forge_pr_review_threads"
    )
      expect(
        args?.repoPath === repoPath && args?.number === identity.number,
        "wrong MR metadata read identity: " + command,
      );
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
    return violation("Unexpected fixture command " + command);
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
      .openRepo({ root: repoPath, name: "metadata" }, { onApplied }),
  );
  await new Promise<void>((onApplied) =>
    useUiStore.getState().openPr({
      kind: "remote",
      ref: String(identity.number),
      repoPath,
      repoName: "metadata",
      section: "conversation",
      document: {
        ...identity,
        title: "Synthetic metadata review",
        repoPath,
        repoName: "metadata",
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
          </div>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}
void start();
