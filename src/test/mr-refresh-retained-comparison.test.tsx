// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  type MrChatSession,
  useMrChatStore,
} from "@/features/pulls/mr-chat/store";
import {
  getReviewChatSelection,
  rememberReviewChatSelection,
} from "@/features/pulls/mr-chat/window-selection";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import {
  captureReview,
  type ReviewSnapshot,
} from "@/features/review-windows/bridge";
import { closedReviewRevisionStamp } from "@/features/review-windows/closed-selection";
import { DetachedReviewWindow } from "@/features/review-windows/DetachedReviewWindow";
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
import { eventToBinding, isMac } from "@/lib/hotkeys/binding";
import { useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import {
  exportMrDrafts,
  importMrDrafts,
  MrDocumentDraftScope,
} from "@/lib/pulls/mr-document-drafts";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";
import { getTransport, installTransport } from "@/lib/transport";
import { conversationReads } from "../../test/apple-review-browser/conversation-fixture-data";
import { stubCanvas } from "./canvas-stub";

const identity = {
  host: "git.example.test",
  repoFullName: "team/contract-revision",
  number: 17,
};
const repoPath = "/fixture/contract-revision";
const file = "src/main.ts";
const decoy = "src/decoy.ts";
const unchanged = "src/unchanged.ts";
const url =
  "https://git.example.test/team/contract-revision/-/merge_requests/17";
const headA = "a".repeat(40),
  headB = "d".repeat(40),
  base = "b".repeat(40),
  start = "c".repeat(40);
const compare = (headSha: string): ExpectedGitLabComparison => ({
  headSha,
  targetBranch: "master",
  refs: { baseSha: base, startSha: start, headSha },
});
const a = compare(headA),
  b = compare(headB);
const old =
  "const seed = 1;\n// unchanged\nexport const result = seed + 1;\n// end\n";
const textA =
  "const seed = 1;\n// unchanged\nexport const result = seed + 5;\n// end\n";
const textB =
  "const seed = 1;\n// unchanged\n// incoming shifts line\nconst incoming = 17;\nexport const result = seed + incoming;\n// end\n";
const patch = (name: string, hunks: string) =>
  `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n${hunks}\n`;
const patchA = patch(
  file,
  "@@ -1,4 +1,4 @@\n const seed = 1;\n // unchanged\n-export const result = seed + 1;\n+export const result = seed + 5;\n // end",
);
const patchB = patch(
  file,
  "@@ -1,4 +1,6 @@\n const seed = 1;\n // unchanged\n-export const result = seed + 1;\n+// incoming shifts line\n+const incoming = 17;\n+export const result = seed + incoming;\n // end",
);
const decoyPatch = patch(
  decoy,
  "@@ -1 +1 @@\n-const decoy = 1;\n+const decoy = 2;",
);
const files = [
  { path: decoy, additions: 1, deletions: 1 },
  { path: file, additions: 1, deletions: 1 },
];
const readFixture = () =>
  conversationReads({
    ...identity,
    source: "feat/revision",
    url,
    headSha: headA,
    files,
    diff: decoyPatch + patchA,
    reviewCenter: true,
  });
const bytes = (text: string) => ({
  base64: btoa(text),
  size: new TextEncoder().encode(text).length,
  mime: null,
  tooLarge: false,
});
const id = documentId(identity);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  clearMocks();
});

it("keeps the exact old selected file and unsent line draft read-only until explicit adoption of the next comparison, then never rebinds old text to the shifted line", async () => {
  stubCanvas();
  const scrollDescriptor = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "scrollIntoView",
  );
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    value: vi.fn(),
    configurable: true,
  });
  const before = useUiStore.getState();
  const priorTransport = getTransport();
  const priorLayout = useDiffLayoutStore.getState();
  const priorChat = useMrChatStore.getState();
  const previousSelectedChat = getReviewChatSelection(id);
  const detachedChat: MrChatSession = {
    id: "detached-review-session",
    mr: identity,
    repoPath,
    agent: "codex",
    model: "",
    effort: "",
    readOnly: true,
    nativeSessionId: "detached-native-session",
    state: "active",
    running: false,
    turns: [
      {
        prompt: "Review immutable selection",
        narration: "Exact review context",
        status: "done",
        statusText: "",
        commitHash: null,
        costUsd: null,
        error: null,
      },
    ],
  };
  let bootSnapshot: ReviewSnapshot | undefined;
  let returnedSnapshot: ReviewSnapshot | undefined;
  const previousDrafts = exportMrDrafts(id);
  const initial = readFixture();
  const detailA = {
    ...(initial.get("forge_pr_view") as PrDetails),
    body: "Original revision",
    gitlabDiffRefs: a.refs,
  };
  const detailB = {
    ...detailA,
    body: "Incoming revision",
    headSha: headB,
    gitlabDiffRefs: b.refs,
    files: [files[0], { ...files[1], additions: 3 }],
  };
  let serverHead = headA;
  let reopenDetailsGate: Promise<void> | null = null;
  let reopenDetailsWaiting = false;
  let rejectReopenDetails = false;
  let releaseReopenDetails!: () => void;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let waiting = false;
  const calls: { command: string; args?: Record<string, unknown> }[] = [];
  const violations: string[] = [];
  const fail = (message: string): never => {
    violations.push(message);
    throw Error(message);
  };
  const settings = {
    ...DEFAULT_SETTINGS,
    diffViewMode: "split" as const,
    diffFileListCollapsed: false,
    autoCheckUpdates: false,
    recentRepos: [
      {
        path: repoPath,
        name: "contract-revision",
        lastOpenedAt: "2026-10-01T00:00:00.000Z",
      },
    ],
  };
  const stores = new Map<number, string>();
  const storeValues = new Map<string, Map<string, unknown>>([
    ["settings.json", new Map([["settings", settings]])],
  ]);
  mockWindows("mr-review-fixture", "main");
  mockIPC(
    (command, raw) => {
      const args = (raw ?? {}) as Record<string, unknown>;
      if (command === "review_window_boot" && bootSnapshot)
        return structuredClone(bootSnapshot);
      if (
        command === "review_window_ready" ||
        command === "review_window_set_parked" ||
        command === "plugin:window|set_title"
      )
        return undefined;
      if (command === "review_window_return") {
        if (args.dock !== false || !args.snapshot)
          return fail("Wrong affirmative close receipt");
        returnedSnapshot = structuredClone(args.snapshot as ReviewSnapshot);
        return undefined;
      }
      if (
        command === "review_window_destroy" &&
        args.label === "mr-review-fixture"
      )
        return undefined;
      if (command === "plugin:store|load") {
        const name = String(args.path);
        if (
          !/^(settings|pr-reviews|notifications|notification-overrides|analytics|pr-review-drafts|jira-links|repo-lens|mr-chat|agent-sessions|local-prs|scripts|automations|mr-chats)\.json$/.test(
            name,
          )
        )
          return fail("Unknown store " + name);
        const rid = stores.size + 1;
        stores.set(rid, name);
        return rid;
      }
      const store = stores.get(Number(args.rid));
      const values = store
        ? (storeValues.get(store) ?? new Map<string, unknown>())
        : null;
      if (values && command === "plugin:store|get")
        return values.has(String(args.key))
          ? [structuredClone(values.get(String(args.key))), true]
          : [null, false];
      if (values && command === "plugin:store|has")
        return values.has(String(args.key));
      if (values && command === "plugin:store|entries")
        return [...values.entries()];
      if (values && command === "plugin:store|reload") return undefined;
      if (
        values &&
        command === "plugin:store|set" &&
        ["settings.json", "local-prs.json", "mr-chats.json"].includes(store!)
      ) {
        values.set(String(args.key), structuredClone(args.value));
        storeValues.set(store!, values);
        return undefined;
      }
      if (
        values &&
        command === "plugin:store|save" &&
        ["settings.json", "local-prs.json", "mr-chats.json"].includes(store!)
      )
        return undefined;
      return fail("Unexpected isolated IPC action " + command);
    },
    { shouldMockEvents: true },
  );
  installTransport({
    async invoke<T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> {
      if (command === "record_diagnostic_event") return undefined as T;
      calls.push({ command, args: structuredClone(args) });
      const exact = () => {
        if (
          args?.repoPath !== repoPath ||
          args?.number !== identity.number ||
          args?.lens !== "origin"
        )
          fail("Wrong MR read identity");
      };
      switch (command) {
        case "forge_pr_auto_merge_state": {
          // Native auto-merge is a read-only live status query in this
          // retained-comparison fixture. Require the full provider identity;
          // any auto-merge mutation still hits the fail-closed default.
          const target = args?.target as Record<string, unknown> | undefined;
          if (
            args?.repoPath !== repoPath ||
            target?.provider !== "gitlab" ||
            target?.lens !== "origin" ||
            target?.number !== identity.number ||
            target?.url !== url ||
            target?.viewer !== "alex.lee"
          )
            return fail("Wrong auto-merge read identity");
          return {
            enabled: false,
            canEnable: false,
            canDisable: false,
            status: "BLOCKED",
            pipelineStatus: "",
            state: "OPEN",
            headSha: serverHead,
            requestKey: "",
            url,
            viewer: "alex.lee",
            id: String(identity.number),
          } as T;
        }
        case "forge_pr_view":
          exact();
          if (reopenDetailsGate) {
            reopenDetailsWaiting = true;
            await reopenDetailsGate;
            reopenDetailsWaiting = false;
          }
          if (rejectReopenDetails)
            throw Error("HTTP 429: synthetic gated reopen read failed");
          return structuredClone(serverHead === headA ? detailA : detailB) as T;
        case "forge_pr_diff": {
          exact();
          const comparison = args?.expectedComparison as
            | ExpectedGitLabComparison
            | undefined;
          if (!comparison && serverHead === headA)
            return (decoyPatch + patchA) as T;
          if (JSON.stringify(comparison) === JSON.stringify(a)) {
            if (serverHead !== headA)
              throw Error("Expected comparison changed before diff fetch");
            return (decoyPatch + patchA) as T;
          }
          if (
            JSON.stringify(comparison) !== JSON.stringify(b) ||
            serverHead !== headB
          )
            return fail("Bad expected comparison");
          waiting = true;
          await gate;
          waiting = false;
          return (decoyPatch + patchB) as T;
        }
        case "git_pr_snapshot_comparison": {
          exact();
          if (
            ![file, decoy].includes(String(args?.filePath)) ||
            ![headA, headB].includes(String(args?.headSha))
          )
            return fail("Wrong immutable snapshot");
          const isDecoy = args?.filePath === decoy,
            isA = args?.headSha === headA;
          return {
            baseSha: base,
            headSha: args?.headSha,
            oldPath: args?.filePath,
            newPath: args?.filePath,
            before: bytes(isDecoy ? "const decoy = 1;\n" : old),
            after: bytes(isDecoy ? "const decoy = 2;\n" : isA ? textA : textB),
            patch: isDecoy ? decoyPatch : isA ? patchA : patchB,
          } as T;
        }
        case "git_pr_snapshot_files":
          exact();
          return [
            { path: decoy, undecodable: false },
            { path: file, undecodable: false },
            { path: unchanged, undecodable: false },
          ] as T;
        case "git_pr_snapshot_file":
          if (
            args?.repoPath !== repoPath ||
            args?.lens !== "origin" ||
            args?.headSha !== headA ||
            args?.filePath !== unchanged
          )
            return fail("Wrong immutable unchanged source identity");
          return bytes("export const unchanged = 17;\n") as T;
        // RepositoryView's detached shell keeps its repo health/read-only
        // background queries. Mock only these named exact fixture reads.
        case "git_oplog_check":
        case "git_log":
        case "forge_pr_poll":
        case "forge_ci_run_list":
          if (args?.repoPath !== repoPath)
            return fail("Wrong detached repository read");
          return [] as T;
        case "forge_repo_visibility":
          if (args?.repoPath !== repoPath)
            return fail("Wrong detached visibility identity");
          return { visibility: "private", isFork: false, parent: null } as T;
        case "app_store_lock_acquire":
          if (
            !["local-prs.json", "mr-chats.json", "settings.json"].includes(
              String(args?.store),
            )
          )
            return fail("Wrong detached fixture store lock");
          return ("fixture-lock-" + String(args?.store)) as T;
        case "app_store_lock_release":
          if (
            !/^fixture-lock-(local-prs|mr-chats|settings)\.json$/.test(
              String(args?.id),
            )
          )
            return fail("Wrong detached fixture store unlock");
          return undefined as T;
        case "git_cleanup_orphaned_resolve_worktrees":
          if (
            args?.repoPath !== repoPath ||
            !Array.isArray(args.keepPaths) ||
            args.keepPaths.length !== 0
          )
            return fail("Unexpected detached fixture cleanup");
          return undefined as T;
        case "git_close_abandoned_local_pr_updates":
          if (
            args?.repoPath !== repoPath ||
            !Array.isArray(args.keepOpIds) ||
            args.keepOpIds.length !== 0
          )
            return fail("Unexpected detached fixture abandoned-update cleanup");
          return 0 as T;
        case "git_refs_stamp":
          if (args?.repoPath !== repoPath)
            return fail("Wrong detached refs identity");
          return "fixture-refs" as T;
        case "git_repo_owners":
          if (
            !Array.isArray(args?.repoPaths) ||
            args.repoPaths.some((path) => path !== repoPath)
          )
            return fail("Wrong detached owner identity");
          return args.repoPaths.map((path) => ({
            path,
            owner: "team",
            host: identity.host,
            provider: "gitlab",
            repoName: "contract-revision",
          })) as T;
        case "forge_session_health":
          if (args?.repoPath !== repoPath)
            return fail("Wrong detached forge session identity");
          return {
            provider: "gitlab",
            host: identity.host,
            state: "healthy",
            login: "fixture",
            active: null,
            detail: null,
            method: "token",
            expiresAt: null,
            daysLeft: null,
            resetAt: null,
          } as T;
        case "git_repo_identity":
          return (repoPath + "/.git") as T;
        case "repo_origin_path":
          return {
            path: identity.repoFullName,
            host: identity.host,
            authority: identity.host,
            provider: "gitlab",
          } as T;
        case "system_health":
          return {
            system: { os: "fixture", osVersion: "1", arch: "fixture" },
            tools: [],
          } as T;
        case "get_secret":
          if (args?.provider !== "anthropic")
            return fail("Wrong synthetic provider secret read");
          return null as T;
        case "forge_repo_labels":
          if (args?.repoPath !== repoPath || args?.lens !== "origin")
            return fail("Wrong repo labels identity");
          return [] as T;
        case "git_find_remote_pr_resolve":
          exact();
          return null as T;
        case "git_objects_present":
          if (
            args?.repoPath !== repoPath ||
            !Array.isArray(args?.oids) ||
            args.oids.some(
              (oid) => ![headA, headB, base, start].includes(String(oid)),
            )
          )
            return fail("Wrong exact object probe");
          return false as T;
        case "read_repo_syntax":
          if (args?.repoPath !== repoPath)
            return fail("Wrong synthetic syntax checkout");
          return null as T;
        case "extension_list":
          if (args !== undefined)
            return fail("Unexpected extension registry read arguments");
          return {
            developerMode: false,
            plugins: [],
            harnessDescriptors: [],
            passiveSlotRegistryAvailable: true,
            passiveSlotConflicts: [],
          } as T;
        case "agent_progress_settings":
          return {
            scopeRoots: [],
            autoTrackRegistered: false,
            providers: [],
          } as T;
        default:
          if (initial.has(command))
            return structuredClone(initial.get(command)) as T;
          return fail("Unexpected backend action " + command);
      }
    },
  });
  queryClient.clear();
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
  importMrDrafts(id, {});
  function Host() {
    useHotkeysListener();
    return (
      <MrDocumentDraftScope id={id}>
        <RemotePrView
          repoPath={repoPath}
          number={identity.number}
          retainedDocument
        />
      </MrDocumentDraftScope>
    );
  }
  try {
    await act(async () => {
      await new Promise<void>((onApplied) =>
        useUiStore
          .getState()
          .openRepo(
            { root: repoPath, name: "contract-revision" },
            { onApplied },
          ),
      );
      await new Promise<void>((onApplied) =>
        useUiStore.getState().openPr({
          kind: "remote",
          ref: String(identity.number),
          repoPath,
          repoName: "contract-revision",
          section: "conversation",
          document: {
            ...identity,
            title: "Contract revision",
            repoPath,
            repoName: "contract-revision",
            url,
          },
          onApplied,
        }),
      );
    });
    const bootDoc = useUiStore
      .getState()
      .workDocuments.documents.find((entry) => documentId(entry) === id)!;
    useMrChatStore.setState({ sessions: [detachedChat] });
    rememberReviewChatSelection(id, detachedChat.id);
    bootSnapshot = captureReview(bootDoc);
    const { container, rerender } = render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <PanelPortalBoundary>
            <DetachedReviewWindow />
          </PanelPortalBoundary>
        </TooltipProvider>
      </QueryClientProvider>,
    );
    await screen.findByText("Original revision");
    fireEvent.change(screen.getByRole("textbox", { name: "Leave a comment" }), {
      target: { value: "Private conversation draft" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Changes/ }));
    await waitFor(() =>
      expect(
        container.querySelector('button[data-path="src/decoy.ts"]'),
      ).toBeInTheDocument(),
    );
    const picked = () =>
      [
        ...container.querySelectorAll(
          'button[data-path][aria-selected="true"]',
        ),
      ].map((e) => e.getAttribute("data-path"));
    const pick = container.querySelector('button[data-path="src/main.ts"]')!;
    fireEvent.click(pick);
    await waitFor(() => expect(picked()).toEqual([file]));
    expect(
      calls.some(
        ({ command, args }) =>
          command === "forge_pr_diff" &&
          JSON.stringify(args?.expectedComparison) === JSON.stringify(a),
      ),
    ).toBe(true);
    // The actual detached composition has painted the nondefault selection.
    // Capture the actual affirmative-close snapshot at the mocked native IPC boundary.
    // Model the main owner
    // relinquishing to a detached window and its affirmative return receipt;
    // only explicit reopening may restore that exact immutable selection.
    await waitFor(() => {
      expect(
        useUiStore
          .getState()
          .workDocuments.documents.find((entry) => documentId(entry) === id)
          ?.selectedRevisionStamp,
      ).toBe(closedReviewRevisionStamp("origin", a));
    });
    const saved = useUiStore
      .getState()
      .workDocuments.documents.find((entry) => documentId(entry) === id)!;
    expect(captureReview(saved).document.selectedRevisionStamp).toBe(
      closedReviewRevisionStamp("origin", a),
    );
    await act(async () => {
      await emit("review-window-close-requested");
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Close window" }),
    );
    await waitFor(() => expect(returnedSnapshot).toBeDefined());
    const returned = returnedSnapshot!;
    expect(returned.document.selectedPath).toBe(file);
    expect(returned.document.selectedRevisionStamp).toBe(
      closedReviewRevisionStamp("origin", a),
    );
    expect(returned.chatSessions).toEqual([detachedChat]);
    expect(returned.selectedChat).toBe(detachedChat.id);
    expect(Object.values(returned.drafts)).toContain(
      "Private conversation draft",
    );
    await act(async () => {
      expect(await relinquishMainReview(id)).toBe(true);
    });
    rerender(<></>);
    await act(async () => {
      await receiveReturnedReview({
        label: "mr-review-fixture",
        snapshot: returned,
        dock: false,
      });
    });
    expect(
      useUiStore
        .getState()
        .workDocuments.documents.some((entry) => documentId(entry) === id),
    ).toBe(false);
    expect(useMrChatStore.getState().sessions).toEqual([detachedChat]);
    expect(getReviewChatSelection(id)).toBe(detachedChat.id);
    await act(async () => {
      await new Promise<void>((onApplied) =>
        useUiStore.getState().openPr({
          kind: "remote",
          ref: String(identity.number),
          repoPath,
          repoName: "contract-revision",
          section: "conversation",
          document: {
            ...identity,
            title: "Contract revision",
            repoPath,
            repoName: "contract-revision",
            url,
          },
          onApplied,
        }),
      );
    });
    reopenDetailsGate = new Promise<void>((resolve) => {
      releaseReopenDetails = resolve;
    });
    await queryClient.invalidateQueries({
      queryKey: ["repo", repoPath, "pr", "origin", identity.number],
      exact: true,
      refetchType: "none",
    });
    rerender(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <PanelPortalBoundary>
            <Host />
          </PanelPortalBoundary>
        </TooltipProvider>
      </QueryClientProvider>,
    );
    await screen.findByText("Original revision");
    expect(
      screen.getByRole("textbox", { name: "Leave a comment" }),
    ).toHaveValue("Private conversation draft");
    fireEvent.click(screen.getByRole("button", { name: /^Changes/ }));
    await waitFor(() => expect(reopenDetailsWaiting).toBe(true));
    await waitFor(() =>
      expect(screen.getByText("Restoring selected file…")).toBeInTheDocument(),
    );
    expect(picked()).toEqual([]);
    expect(
      container.querySelector("[data-diff-file-path]"),
    ).not.toBeInTheDocument();
    expect(
      container.querySelector('button[data-path="src/main.ts"]'),
    ).toBeInTheDocument();
    await act(async () => {
      releaseReopenDetails();
      reopenDetailsGate = null;
    });
    await waitFor(() => expect(picked()).toEqual([file]));

    // Keep the exact same review, but exercise all three paths that must
    // retire an unresolved restoration instead of suppressing a live choice.
    async function reopenWithHeldDetails() {
      const doc = useUiStore
        .getState()
        .workDocuments.documents.find((entry) => documentId(entry) === id)!;
      const snapshot = captureReview(doc);
      expect(snapshot.document.selectedPath).toBe(file);
      await act(async () => expect(await relinquishMainReview(id)).toBe(true));
      rerender(<></>);
      await act(async () =>
        receiveReturnedReview({
          label: "mr-review-fixture",
          snapshot,
          dock: false,
        }),
      );
      await act(async () => {
        await new Promise<void>((onApplied) =>
          useUiStore.getState().openPr({
            kind: "remote",
            ref: String(identity.number),
            repoPath,
            repoName: "contract-revision",
            section: "files",
            document: {
              ...identity,
              title: "Contract revision",
              repoPath,
              repoName: "contract-revision",
              url,
            },
            onApplied,
          }),
        );
      });
      reopenDetailsGate = new Promise<void>((resolve) => {
        releaseReopenDetails = resolve;
      });
      await queryClient.invalidateQueries({
        queryKey: ["repo", repoPath, "pr", "origin", identity.number],
        exact: true,
        refetchType: "none",
      });
      rerender(
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <PanelPortalBoundary>
              <Host />
            </PanelPortalBoundary>
          </TooltipProvider>
        </QueryClientProvider>,
      );
      await waitFor(() => expect(reopenDetailsWaiting).toBe(true));
      await waitFor(() =>
        expect(
          screen.getByText("Restoring selected file…"),
        ).toBeInTheDocument(),
      );
      expect(picked()).toEqual([]);
    }
    const releaseHeldDetails = async () => {
      await act(async () => {
        releaseReopenDetails();
        reopenDetailsGate = null;
      });
      await waitFor(() => expect(reopenDetailsWaiting).toBe(false));
    };
    const pickExact = (path: string) =>
      fireEvent.click(container.querySelector(`button[data-path="${path}"]`)!);
    await reopenWithHeldDetails();
    pickExact(decoy);
    await waitFor(() => expect(picked()).toEqual([decoy]));
    await releaseHeldDetails();
    expect(picked()).toEqual([decoy]);
    pickExact(file);
    await waitFor(() => expect(picked()).toEqual([file]));

    // All Files is available while the exact remembered change awaits the
    // real fresh comparison. A newer immutable unchanged-source choice
    // retires the receipt without writing a changed-file selectedPath.
    await reopenWithHeldDetails();
    const expandList = screen.queryByRole("button", {
      name: "Expand file list",
    });
    if (expandList) fireEvent.click(expandList);
    const scopeSwitch = await screen.findByRole("button", {
      name: "File scope: MR changes",
    });
    fireEvent.click(scopeSwitch);
    await screen.findByRole("button", { name: "File scope: All files" });
    const listToggle = screen.queryByRole("button", {
      name: "Switch to flat list",
    });
    if (listToggle) fireEvent.click(listToggle);
    const unchangedRow = await screen.findByRole("treeitem", {
      name: /unchanged.ts/,
    });
    // The first source-only view resolves its actual lazy component here.
    // Await that module under act so runner transform speed cannot race
    // the immutable source query or the real selected-file DOM assertion.
    await act(async () => {
      fireEvent.click(unchangedRow);
      await import("@/features/pulls/PrSourceFile");
    });
    await waitFor(
      () =>
        expect(calls).toContainEqual({
          command: "git_pr_snapshot_file",
          args: expect.objectContaining({
            repoPath,
            lens: "origin",
            headSha: headA,
            filePath: unchanged,
          }),
        }),
      { timeout: 12000 },
    );
    const unchangedMarker = () =>
      container.querySelector(
        `[data-diff-file-path="${unchanged}"][data-diff-head-sha="${headA}"][data-diff-content-side="new"]`,
      );
    await waitFor(() => expect(unchangedMarker()).toBeInTheDocument(), {
      timeout: 12000,
    });
    expect(
      screen.queryByText("Restoring selected file…"),
    ).not.toBeInTheDocument();
    expect(
      useUiStore
        .getState()
        .workDocuments.documents.find((entry) => documentId(entry) === id)
        ?.selectedPath,
    ).toBeNull();
    await releaseHeldDetails();
    await waitFor(() => expect(unchangedMarker()).toBeInTheDocument());
    expect(picked()).toEqual([unchanged]);
    // Ordinary source-only navigation remains unchanged; the user can
    // choose the changed file again after the fresh read.
    pickExact(file);
    await waitFor(() => expect(picked()).toEqual([file]));

    const originalTimeout = window.setTimeout.bind(window);
    let expiryCallback: (() => void) | undefined;
    const expirySpy = vi
      .spyOn(window, "setTimeout")
      .mockImplementation((handler, delay, ...args) => {
        if (delay === 20000 && typeof handler === "function") {
          expiryCallback = () => handler(...args);
        }
        // JSDOM uses the DOM numeric timer ID; the merged Node typings
        // declare the spy's final overload as Timeout.
        return originalTimeout(
          handler,
          delay,
          ...args,
        ) as unknown as ReturnType<typeof window.setTimeout>;
      });
    await reopenWithHeldDetails();
    expect(expiryCallback).toBeTypeOf("function");
    await act(async () => expiryCallback!());
    await waitFor(() => expect(picked()).toEqual([decoy]));
    await releaseHeldDetails();
    expect(picked()).toEqual([decoy]);
    expirySpy.mockRestore();
    pickExact(file);
    await waitFor(() => expect(picked()).toEqual([file]));

    await reopenWithHeldDetails();
    rejectReopenDetails = true;
    await releaseHeldDetails();
    await waitFor(
      () => {
        expect(
          queryClient.getQueryState([
            "repo",
            repoPath,
            "pr",
            "origin",
            identity.number,
          ])?.status,
        ).toBe("error");
        expect(
          screen.queryByText("Restoring selected file…"),
        ).not.toBeInTheDocument();
      },
      { timeout: 5000 },
    );
    rejectReopenDetails = false;
    await act(async () => {
      await queryClient.refetchQueries({
        queryKey: ["repo", repoPath, "pr", "origin", identity.number],
        exact: true,
      });
    });
    await waitFor(() => expect(picked()).toEqual([decoy]));
    pickExact(file);
    await waitFor(() => expect(picked()).toEqual([file]));

    const marker = () =>
      container.querySelector(`[data-diff-file-path="${file}"]`);
    function lineCell(line: number) {
      // JSDOM has no measured panel width, so the actual responsive Diff
      // renderer can select unified. Resolve exact new-side source line in
      // either actual structure, never a row ordinal or old-side number.
      const candidates = marker()?.querySelectorAll(
        `[data-line-new-num="${line}"], td.diff-line-new-num [data-line-num="${line}"]`,
      );
      if (!candidates || candidates.length !== 1) return null;
      return candidates[0].closest("td");
    }
    function codeLine(line: number) {
      return lineCell(line)?.nextElementSibling?.querySelector(
        "[data-template]",
      )?.textContent;
    }
    async function openLine(line: number) {
      await waitFor(() => expect(lineCell(line)).toBeInTheDocument());
      const add = lineCell(line)?.querySelector(
        '[data-add-widget="new"] button',
      );
      expect(add).toBeInTheDocument();
      // The actual multi-select widget opens in mousedown, not click.
      fireEvent.mouseDown(add!, { button: 0 });
      fireEvent.mouseUp(add!, { button: 0 });
      fireEvent.click(add!);
      return await screen.findByRole("textbox", {
        name: `Comment on Line ${line} · ${file}`,
      });
    }
    try {
      await waitFor(
        () => expect(codeLine(3)).toBe("export const result = seed + 5;"),
        { timeout: 12000 },
      );
    } catch (error) {
      console.error(
        "MR005 actual marker",
        marker()?.outerHTML?.slice(0, 10000),
        "flow",
        container
          .querySelector('[data-review-flow-path="src/main.ts"]')
          ?.outerHTML?.slice(0, 10000),
        "calls",
        JSON.stringify(calls),
        "violations",
        violations,
      );
      throw error;
    }
    expect(marker()).toHaveAttribute("data-diff-head-sha", headA);
    const oldDraft = await openLine(3);
    fireEvent.change(oldDraft, { target: { value: "Private old line draft" } });
    expect(oldDraft).toHaveValue("Private old line draft");
    expect(
      screen.getByRole("button", { name: "Add single comment" }),
    ).toBeEnabled();
    const oldScope = () => {
      const matches = Object.entries(exportMrDrafts(id)).filter(
        ([k, v]) =>
          k.includes("|review|src/main.ts|new|3|3|") &&
          k.includes(headA) &&
          v === "Private old line draft",
      );
      expect(matches).toHaveLength(1);
      expect(
        Object.entries(exportMrDrafts(id)).some(
          ([k, v]) => k.includes(headB) && v === "Private old line draft",
        ),
      ).toBe(false);
    };
    oldScope();
    console.log(
      "MR005 contract original",
      JSON.stringify({
        head: marker()?.getAttribute("data-diff-head-sha"),
        selected: picked(),
        line: 3,
        code: codeLine(3),
        draft: (oldDraft as HTMLTextAreaElement).value,
      }),
    );
    // Real platform chord from the active editor, retaining the same app
    // refresh handler and the ordinary singleton's production query policy.
    const user = userEvent.setup();
    const mod = isMac ? "Meta" : "Control";
    await user.click(oldDraft);
    expect(document.activeElement).toBe(oldDraft);
    serverHead = headB;
    await user.keyboard(`{${mod}>}[KeyR]{/${mod}}`);
    await waitFor(() => expect(waiting).toBe(true));
    expect(calls).toContainEqual({
      command: "forge_pr_diff",
      args: expect.objectContaining({
        repoPath,
        number: identity.number,
        lens: "origin",
        expectedComparison: b,
      }),
    });
    expect(picked()).toEqual([file]);
    expect(codeLine(3)).toBe("export const result = seed + 5;");
    expect(codeLine(5)).not.toBe("export const result = seed + incoming;");
    expect(
      screen.queryByRole("button", { name: "Load new changes" }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(oldDraft).toBeDisabled());
    expect(oldDraft).toHaveValue("Private old line draft");
    expect(
      screen.getByRole("button", { name: "Add single comment" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Start a review" }),
    ).toBeDisabled();
    expect(marker()?.querySelectorAll("[data-add-widget]")).toHaveLength(0);
    // Deliberate stale action attempts are refused at the real component
    // boundary; no Forge/native staging mutation can escape this fixture.
    fireEvent.click(screen.getByRole("button", { name: "Add single comment" }));
    fireEvent.click(screen.getByRole("button", { name: "Start a review" }));
    // The normal platform submit chord must not write. user-event correctly
    // skips a disabled control, even when JSDOM retains it as activeElement.
    expect(document.activeElement).toBe(oldDraft);
    const normalChord: KeyboardEvent[] = [];
    const captureChord = (event: KeyboardEvent) => {
      if (eventToBinding(event) === "mod+enter") normalChord.push(event);
    };
    window.addEventListener("keydown", captureChord, true);
    try {
      await user.keyboard(`{${mod}>}{Enter}{/${mod}}`);
    } finally {
      window.removeEventListener("keydown", captureChord, true);
    }
    expect(normalChord).toHaveLength(1);
    // Also preserve the explicit queued/stale event challenge at the old
    // disabled editor's own boundary. Replay the real platform-generated
    // chord in a fresh DOM event; no fabricated platform modifier.
    const delivered = vi.fn((event: KeyboardEvent) => eventToBinding(event));
    oldDraft.addEventListener("keydown", delivered, { once: true });
    fireEvent(oldDraft, new KeyboardEvent("keydown", normalChord[0]));
    expect(delivered).toHaveReturnedWith("mod+enter");
    oldScope();
    console.log(
      "MR005 contract held",
      JSON.stringify({
        selected: picked(),
        line: 3,
        code: codeLine(3),
        draft: (oldDraft as HTMLTextAreaElement).value,
        readOnly: (oldDraft as HTMLTextAreaElement).disabled,
        addWidgets: marker()?.querySelectorAll("[data-add-widget]").length,
        expectedRequest: b,
      }),
    );
    await act(async () => release());
    const load = await screen.findByRole("button", {
      name: "Load new changes",
    });
    expect(codeLine(3)).toBe("export const result = seed + 5;");
    expect(oldDraft).toBeDisabled();
    oldScope();
    fireEvent.click(load);
    await waitFor(
      () => {
        expect(codeLine(5)).toBe("export const result = seed + incoming;");
        expect(marker()).toHaveAttribute("data-diff-head-sha", headB);
      },
      { timeout: 12000 },
    );
    expect(picked()).toEqual([file]);
    expect(oldDraft).not.toBeInTheDocument();
    const newDraft = await openLine(5);
    expect(newDraft).toHaveValue("");
    oldScope();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: /^Conversation/ }));
    await screen.findByText("Incoming revision");
    expect(
      screen.getByRole("textbox", { name: "Leave a comment" }),
    ).toHaveValue("Private conversation draft");
    expect(violations).toEqual([]);
    expect(
      calls.some(({ command }) => command === "forge_pr_auto_merge_state"),
    ).toBe(true);
    const extensionReads = calls.filter(({ command }) =>
      command.startsWith("extension_"),
    );
    expect(extensionReads.length).toBeGreaterThan(0);
    expect(extensionReads).toEqual(
      extensionReads.map(() => ({
        command: "extension_list",
        args: undefined,
      })),
    );
    console.log(
      "MR005 contract adopted",
      JSON.stringify({
        head: headB,
        selected: file,
        line: 5,
        blankNewComposer: (newDraft as HTMLTextAreaElement).value,
        oldDraftScope: Object.keys(exportMrDrafts(id)).filter((k) =>
          k.includes("|review|"),
        ),
        conversation: (
          screen.getByRole("textbox", {
            name: "Leave a comment",
          }) as HTMLTextAreaElement
        ).value,
        writes: calls.filter((x) =>
          /^(forge_pr_(comment|thread_create|review_submit|approve|merge|close)|git_(commit|push|checkout|stage|reset))$/.test(
            x.command,
          ),
        ),
        violations,
      }),
    );
    expect(
      calls.filter((x) =>
        /^(forge_pr_(comment|thread_create|review_submit|approve|merge|close)|git_(commit|push|checkout|stage|reset))$/.test(
          x.command,
        ),
      ),
    ).toEqual([]);

    // Closing revision B then explicitly reopening a different complete
    // revision must never reattach its saved nondefault selection.
    await waitFor(() => {
      expect(
        useUiStore
          .getState()
          .workDocuments.documents.find((entry) => documentId(entry) === id)
          ?.selectedRevisionStamp,
      ).toBe(closedReviewRevisionStamp("origin", b));
    });
    const stale = captureReview(
      useUiStore
        .getState()
        .workDocuments.documents.find((entry) => documentId(entry) === id)!,
    );
    await act(async () => {
      expect(await relinquishMainReview(id)).toBe(true);
    });
    rerender(<></>);
    await act(async () => {
      await receiveReturnedReview({
        label: "mr-review-fixture",
        snapshot: stale,
        dock: false,
      });
    });
    serverHead = headA;
    queryClient.clear();
    queryClient.setQueryData(settingsKeys.settings, settings);
    queryClient.setQueryData(
      branchRulesOptions(repoPath).queryKey,
      EMPTY_BRANCH_RULES,
    );
    queryClient.setQueryData(
      sharedBranchRulesOptions(repoPath).queryKey,
      EMPTY_BRANCH_RULES,
    );
    await act(async () => {
      await new Promise<void>((onApplied) =>
        useUiStore.getState().openPr({
          kind: "remote",
          ref: String(identity.number),
          repoPath,
          repoName: "contract-revision",
          section: "conversation",
          document: {
            ...identity,
            title: "Contract revision",
            repoPath,
            repoName: "contract-revision",
            url,
          },
          onApplied,
        }),
      );
    });
    rerender(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <PanelPortalBoundary>
            <Host />
          </PanelPortalBoundary>
        </TooltipProvider>
      </QueryClientProvider>,
    );
    await screen.findByText("Original revision");
    expect(
      screen.getByRole("textbox", { name: "Leave a comment" }),
    ).toHaveValue("Private conversation draft");
    fireEvent.click(screen.getByRole("button", { name: /^Changes/ }));
    await waitFor(() => expect(picked()).toEqual([decoy]));
    expect(violations).toEqual([]);
  } finally {
    release();
    cleanup();
    importMrDrafts(id, previousDrafts);
    useUiStore.setState(before, true);
    queryClient.clear();
    useDiffLayoutStore.setState(priorLayout, true);
    useMrChatStore.setState(priorChat, true);
    rememberReviewChatSelection(id, previousSelectedChat);
    installTransport(priorTransport);
    if (scrollDescriptor)
      Object.defineProperty(
        HTMLElement.prototype,
        "scrollIntoView",
        scrollDescriptor,
      );
    else Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
}, 30000);
