import { QueryClientProvider } from "@tanstack/react-query";
import type { Channel } from "@tauri-apps/api/core";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useMrChatStore } from "@/features/pulls/mr-chat/store";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import type { ReviewEvent } from "@/lib/ai/agent";
import {
  branchRulesOptions,
  sharedBranchRulesOptions,
} from "@/lib/branch-rules/queries";
import { EMPTY_BRANCH_RULES } from "@/lib/branch-rules/types";
import type { DraftCommentIn, PrDetails } from "@/lib/git/types";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";
import { conversationReads } from "./conversation-fixture-data";

// Browser-only fixture: real MR view, review components, stream driver and
// persistence client. Every native/forge/provider request stays in the
// synthetic boundary below. No production AI key, process, or repository.
const query = new URLSearchParams(location.search);
const scenario = query.get("scenario") ?? "skills";
if (
  ![
    "skills",
    "prompt",
    "failed",
    "generated",
    "missing-skill",
    "stale-draft",
    "whole-comment",
  ].includes(scenario)
)
  throw new Error("Unknown review fixture scenario");
const repoPath = "/fixture/ai-review";
const pinnedPath = "/fixture/ai-review-pinned";
const repoKey = repoPath + "/.git";
const headSha = (query.get("revision") === "new" ? "d" : "a").repeat(40);
const identity = {
  host: "git.example.test",
  repoFullName: "team/project",
  number: 42,
};
const source = "feat/fixture-review";
const mrUrl = "https://git.example.test/team/project/-/merge_requests/42";
const filePath = "src/navigation/resolve.ts";
const files = [{ path: filePath, additions: 1, deletions: 1 }];
const patch = [
  "diff --git a/" + filePath + " b/" + filePath,
  "index 1111aaa..2222bbb 100644",
  "--- a/" + filePath,
  "+++ b/" + filePath,
  "@@ -1,3 +1,3 @@",
  " const first = true;",
  "-const workspace = baseSnapshot;",
  "+const workspace = targetSnapshot;",
  " const last = true;",
  "",
].join("\n");
const reads = conversationReads({
  ...identity,
  source,
  url: mrUrl,
  headSha,
  files,
  diff: patch,
  reviewCenter: true,
});
// The shared screenshot fixture never starts CLI runs; override that read.
reads.delete("git_review_worktree");
const installed = [
  "skills",
  "missing-skill",
  "stale-draft",
  "whole-comment",
].includes(scenario)
  ? [
      {
        kind: "skill",
        name: "code-review",
        scope: "project",
        description: "Fixture code review",
        prompt: "",
        argumentHint: "",
      },
      {
        kind: "skill",
        name: "security-review",
        scope: "global",
        description: "Fixture security review",
        prompt: "",
        argumentHint: "",
      },
      {
        kind: "command",
        name: "not-a-skill",
        scope: "global",
        description: "Must not be offered as a skill",
        prompt: "",
        argumentHint: "",
      },
    ]
  : [];
const settings = {
  ...structuredClone(DEFAULT_SETTINGS),
  reviewAi: {
    ...DEFAULT_SETTINGS.reviewAi,
    provider: "codex-cli" as const,
    model: "fixture-model",
    cliRepoAware: false,
  },
  securityReviewAi: undefined,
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
const entry = (command: string, args?: Record<string, unknown>) => {
  const { onEvent: _channel, ...safe } = args ?? {};
  trace.push({ command, ...safe });
  root.dataset.fixtureTrace = JSON.stringify(trace);
};
const reject = (message: string): never => {
  root.dataset.fixtureViolation = [root.dataset.fixtureViolation, message]
    .filter(Boolean)
    .join("; ");
  throw new Error(message);
};
const expect = (condition: unknown, message: string) => {
  if (!condition) reject(message);
};

// Tauri store boundary models a reload/save, not React state. Session storage
// holds only synthetic app-data so Chromium reload exercises the real read
// path. Never seed completed/partial AI records.
const dbPrefix = "ge-ai-post-fixture:" + scenario + ":";
const stores = new Map<
  number,
  { name: string; data: Record<string, unknown> }
>();
const loadStored = (name: string): Record<string, unknown> => {
  const value = sessionStorage.getItem(dbPrefix + name);
  return value
    ? JSON.parse(value)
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
        /^(settings|pr-reviews|notifications|notification-overrides|analytics|pr-review-drafts|jira-links|repo-lens|mr-chat|agent-sessions)\.json$/.test(
          name,
        ),
        "Unexpected store: " + name,
      );
      const existing = [...stores].find(([, store]) => store.name === name);
      if (existing) return existing[0];
      const rid = stores.size + 1;
      stores.set(rid, { name, data: loadStored(name) });
      return rid;
    }
    if (command.startsWith("plugin:store|")) {
      const store = stores.get(Number(args.rid));
      if (!store) return reject("Unknown synthetic store handle");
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
            dbPrefix + store.name,
            JSON.stringify(store.data),
          );
          entry(command, { store: store.name });
          return;
      }
    }
    // A non-store native call must not silently target host state.
    return reject("Unexpected fixture native command: " + command);
  },
  { shouldMockEvents: true },
);

type Active = {
  id: string;
  channel: Channel<ReviewEvent>;
  resolve: (terminal: ReviewEvent | null) => void;
  index: number;
  purpose: "prompt" | "review" | "recheck";
};
let active: Active | undefined;
const tauriCallbacks = (
  window as unknown as {
    __TAURI_INTERNALS__: { runCallback(id: number, data: unknown): void };
  }
).__TAURI_INTERNALS__;
const sendProvider = (run: Active, message: ReviewEvent) => {
  // Deliver via the actual Tauri Channel callback with index ordering.
  tauriCallbacks.runCallback(run.channel.id, {
    index: run.index++,
    message,
  });
};
const complete = (run: Active, terminal: ReviewEvent | null) => {
  if (terminal) sendProvider(run, terminal);
  tauriCallbacks.runCallback(run.channel.id, {
    index: run.index,
    end: true,
  });
  active = undefined;
  run.resolve(terminal);
};
window.addEventListener("fixture-provider-terminal", (event) => {
  if (!active) return reject("No synthetic provider run to settle");
  const detail = (event as CustomEvent<"done" | "failed">).detail;
  if (detail === "done")
    complete(active, {
      kind: "done",
      text:
        active.purpose === "prompt"
          ? "Synthetic generated checklist"
          : active.purpose === "recheck"
            ? "Synthetic private recheck: the finding is supported by the supplied patch."
            : "### [HIGH] [NEW] " +
              filePath +
              ":2 — Actual streamed fixture finding\nThe targetSnapshot replaces baseSnapshot; verify the new lookup. Related !77.",
      isError: false,
      costUsd: null,
    });
  else if (detail === "failed")
    complete(active, {
      kind: "error",
      message: "Synthetic provider failed",
      partialText: "Synthetic partial review text",
      timedOut: false,
    });
  else reject("Unknown synthetic provider terminal");
});

// Synthetic Forge write boundary. The actual RemotePrView invokes it only
// after its user-action gate. No real repo/provider exists. Hold acknowledgments
// to prove the UI does not clear drafts or stamp a result before success.
let pendingPost: { command: string; finish: () => void } | undefined;
window.addEventListener("fixture-post-terminal", (event) => {
  if ((event as CustomEvent<string>).detail !== "done" || !pendingPost)
    return reject("No synthetic Forge post to settle");
  const post = pendingPost;
  pendingPost = undefined;
  post.finish();
  entry("fixture_post_accepted", { postCommand: post.command });
});
installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (command.includes("diagnostic")) return undefined as T;
    entry(command, args);
    if (reads.has(command)) {
      expect(
        args?.repoPath == null || args.repoPath === repoPath,
        "Forge repo was retargeted",
      );
      expect(
        args?.number == null || args.number === identity.number,
        "Forge MR was retargeted",
      );
      expect(
        args?.lens == null || args.lens === "origin",
        "Forge lens was retargeted",
      );
      if (command === "forge_pr_diff" && args?.expectedComparison) {
        expect(
          JSON.stringify(args.expectedComparison) ===
            JSON.stringify({
              headSha,
              targetBranch: "master",
              refs: {
                baseSha: "b".repeat(40),
                startSha: "c".repeat(40),
                headSha,
              },
            }),
          "Forge diff comparison was retargeted",
        );
      }
      return reads.get(command) as T;
    }
    switch (command) {
      case "forge_pr_review_submit": {
        expect(
          !pendingPost &&
            scenario === "skills" &&
            args?.repoPath === repoPath &&
            args.number === 42 &&
            args.lens === "origin" &&
            args.verdict === "comment" &&
            args.summary === null &&
            Array.isArray(args.comments) &&
            args.comments.length === 1,
          "Wrong synthetic positional review target or duplicate write",
        );
        const persisted = loadStored("pr-review-drafts.json")[
          repoKey
        ] as Record<string, unknown[]>;
        const draft = persisted?.["origin#42"]?.[0] as
          | { body: string; aiReviewAnchor: { headSha: string } }
          | undefined;
        const comment = ((args?.comments ?? []) as DraftCommentIn[])[0];
        expect(
          draft &&
            draft.aiReviewAnchor.headSha === headSha &&
            comment.path === filePath &&
            comment.line === 2 &&
            comment.side === "new" &&
            comment.body === draft.body &&
            JSON.stringify(comment.aiReviewExpectedRefs) ===
              JSON.stringify({
                baseSha: "b".repeat(40),
                startSha: "c".repeat(40),
                headSha,
              }),
          "Inline comment was not pinned to exact private finding draft and comparison",
        );
        return new Promise<T>((resolve) => {
          pendingPost = {
            command,
            finish: () =>
              resolve({ posted: 1, total: 1, verdictApplied: false } as T),
          };
        });
      }
      case "forge_pr_comment": {
        const body = String(args?.body);
        expect(
          !pendingPost &&
            scenario === "whole-comment" &&
            args?.repoPath === repoPath &&
            args.number === 42 &&
            args.lens === "origin" &&
            args.asBot === true &&
            args.attachments === null &&
            body.includes("Actual streamed fixture finding") &&
            body.includes("Related !77") &&
            body.includes("fixture-model"),
          "Wrong synthetic AI comment or duplicate write",
        );
        return new Promise<T>((resolve) => {
          pendingPost = {
            command,
            finish: () => {
              // Update the synthetic server's read snapshot only after acceptance.
              const detail = reads.get("forge_pr_view") as PrDetails;
              detail.comments.push({
                id: "fixture-post-1",
                author: "fixture-review-bot",
                authorAvatarUrl: "",
                body,
                date: new Date().toISOString(),
                state: "",
                url: mrUrl + "#note_fixture-post-1",
                viewerDidAuthor: false,
                isMinimized: false,
                minimizedReason: "",
                reviewId: "",
              });
              resolve({ failedAttachments: [] } as T);
            },
          };
        });
      }
      case "repo_origin_path":
        return {
          path: identity.repoFullName,
          host: identity.host,
          authority: identity.host,
          provider: "gitlab",
        } as T;
      case "git_repo_identity":
        expect(args?.repoPath === repoPath, "Unexpected identity target");
        return repoKey as T;
      case "get_secret":
        expect(args?.provider === "codex-cli", "Unexpected secret provider");
        return null as T;
      case "app_store_lock_acquire":
        return null as T;
      case "agent_detect":
        return {
          found: true,
          authed: "authed",
          path: "/fixture/codex",
          version: "fixture",
        } as T;
      case "read_agent_commands":
        expect(
          [repoPath, pinnedPath].includes(String(args?.repoPath)) &&
            args?.agent === "codex",
          "Unexpected skill discovery scope",
        );
        return (
          scenario === "missing-skill" && args?.repoPath === pinnedPath
            ? installed.filter((row) => row.name !== "security-review")
            : installed
        ) as T;
      case "agent_progress_settings":
        return { scopeRoots: [], autoTrackRegistered: false } as T;
      case "git_fetch_objects":
        expect(
          args?.repoPath === repoPath &&
            JSON.stringify(args?.refs) === JSON.stringify([headSha]),
          "Incorrect review fetch scope",
        );
        return true as T;
      case "git_review_worktree":
        expect(
          args?.repoPath === repoPath &&
            args?.sha === headSha &&
            args?.forceIsolated === true,
          "Review isn't pinned to exact MR head",
        );
        return pinnedPath as T;
      case "git_remove_worktree":
        expect(
          args?.repoPath === repoPath && args?.worktreePath === pinnedPath,
          "Incorrect cleanup scope",
        );
        return undefined as T;
      case "agent_review":
        expect(
          !active &&
            args?.kind === "codex" &&
            args?.model === "fixture-model" &&
            args?.repoPath === pinnedPath &&
            typeof args?.reviewId === "string" &&
            Boolean(args?.onEvent),
          "Incorrect synthetic provider invocation",
        );
        return new Promise<ReviewEvent | null>((resolve) => {
          const run: Active = {
            id: String(args?.reviewId),
            channel: args?.onEvent as Channel<ReviewEvent>,
            resolve,
            index: 0,
            purpose: String(args?.systemPrompt).startsWith(
              "Create a concise editable code-review checklist",
            )
              ? "prompt"
              : String(args?.systemPrompt).startsWith(
                    "Recheck only the selected private AI finding",
                  )
                ? "recheck"
                : "review",
          };
          active = run;
          sendProvider(run, {
            kind: "status",
            text: "Synthetic provider inspecting exact revision",
          });
          sendProvider(run, {
            kind: "delta",
            text:
              run.purpose === "prompt"
                ? "Synthetic draft checklist"
                : "Synthetic partial review text",
          });
        }) as Promise<T>;
      case "agent_review_cancel":
        if (!active || active.id !== args?.reviewId)
          return reject("Incorrect cancel identity");
        complete(active, null);
        return undefined as T;
      case "read_repo_ai_ignore":
        expect(args?.repoPath === repoPath, "Unexpected ignore scope");
        return [] as T;
      case "read_repo_instructions":
        return null as T;
      case "git_list_tracked":
        return files.map(({ path }) => ({ path, undecodable: false })) as T;
      case "forge_pr_external_reviews":
        return { items: [], reviewers: [], incomplete: false } as T;
      case "git_pr_snapshot_comparison": {
        expect(
          args?.repoPath === repoPath &&
            args?.number === identity.number &&
            args?.headSha === headSha &&
            args?.filePath === filePath &&
            args?.lens === "origin",
          "Finding navigation retargeted snapshot",
        );
        const bytes = (text: string) => ({
          base64: btoa(text),
          size: text.length,
          mime: null,
          tooLarge: false,
        });
        return {
          baseSha: "b".repeat(40),
          headSha,
          oldPath: filePath,
          newPath: filePath,
          before: bytes(
            "const first = true;\nconst workspace = baseSnapshot;\nconst last = true;\n",
          ),
          after: bytes(
            "const first = true;\nconst workspace = targetSnapshot;\nconst last = true;\n",
          ),
          patch,
        } as T;
      }
      default:
        // The real view performs additional optional reads. Log and fail the
        // command; writes can never succeed implicitly.
        if (
          /post|comment|approve|merge|push|commit|edit|write|session/.test(
            command,
          ) &&
          !/^forge_pr_(?:review_threads|timeline|reactions|mergeability|approvals|external_reviews)$/.test(
            command,
          )
        )
          return reject("Unpermitted synthetic write: " + command);
        throw new Error("Unhandled optional fixture command: " + command);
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
useMrChatStore.setState({ hydrated: true });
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
        title: "Resolve package sources",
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
    return reject("Did not open the actual fixture MR");
  createRoot(mount).render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <PanelPortalBoundary>
          <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
            <RemotePrView repoPath={repoPath} number={42} retainedDocument />
            <ConfirmDialogHost />
            <Toaster position="bottom-right" theme="light" />
          </div>
        </PanelPortalBoundary>
      </TooltipProvider>
    </QueryClientProvider>,
  );
  root.dataset.fixtureReady = "true";
}
void openMR();
