import {
  ArrowSquareOutIcon,
  ChatCircleIcon,
  ChecksIcon,
  GitCommitIcon,
  GitDiffIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { type ReactNode, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AppBackgroundShell } from "@/features/appearance/AppBackgroundShell";
import { conversationReads } from "./conversation-fixture-data";
import "@/App.css";
// Match the app entry point: vendor Diff CSS follows App.css.
import "@git-diff-view/react/styles/diff-view.css";
import { CopyIconButton } from "@/components/CopyIconButton";
import { DetailRailRow } from "@/components/detail-rail";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ActivityDock } from "@/features/activity/ActivityDock";
import { DiffContent } from "@/features/diff/DiffSurfaceLazy";
import { HeldMrPairPermitContext } from "@/features/diff/held-mr-pair-qualification";
import {
  setFullFilePreference,
  setWordWrapPreference,
} from "@/features/diff/view-preferences";
import {
  VerticalWorkTitleBar,
  WorkDocumentBar,
} from "@/features/mywork/WorkDocumentBar";
import { useWorkTabLayout } from "@/features/mywork/work-tab-layout";
import { MrChatPane } from "@/features/pulls/mr-chat/MrChatPane";
import { MrChatSidebar } from "@/features/pulls/mr-chat/MrChatSidebar";
import { useMrChatStore } from "@/features/pulls/mr-chat/store";
import {
  PrDiffSearch,
  type PrDiffSearchHandle,
} from "@/features/pulls/PrDiffSearch";
import { PrFilesTree } from "@/features/pulls/PrFilesTree";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import { PrFilesPane } from "@/features/pulls/RemotePrViewParts";
import { ReviewNavMetadata } from "@/features/pulls/ReviewNavMetadata";
import { ReviewOpenLocally } from "@/features/pulls/ReviewOpenLocally";
import { DetachedWindowChrome } from "@/features/review-windows/DetachedWindowChrome";
import { ReviewScrollScope } from "@/features/review-windows/ReviewScrollScope";
import { useAvailableActions, useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { MrDocumentDraftScope } from "@/lib/pulls/mr-document-drafts";
import "@/features/pulls/review-workbench.css";
import {
  branchRulesOptions,
  sharedBranchRulesOptions,
} from "@/lib/branch-rules/queries";
import { EMPTY_BRANCH_RULES } from "@/lib/branch-rules/types";
import { migrateLegacyTheme } from "@/lib/extensions/appearance-theme-resources";
import type { PrSnapshotComparison } from "@/lib/git/api/pr-snapshot";
import type { FileDiff, PrDetails } from "@/lib/git/types";
import { parseReviewFindings } from "@/lib/pulls/review-workbench";
import {
  reviewHistoryKey,
  reviewPartialsKey,
} from "@/lib/pulls/reviews-history";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_DIFF_NAVIGATION } from "@/lib/settings/diff-navigation-profile";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, repositoryDocumentId } from "@/lib/stores/work-documents";
import { commitTheme, THEME_ORDER } from "@/lib/theme";
import { installTransport } from "@/lib/transport";

const query = new URLSearchParams(location.search);
const mode = query.get("mode") ?? "mr";
const layout = query.get("layout") ?? "vertical";
const docked = mode === "docked";
const preferenceDemo = query.has("prefs-demo");
const codeHunkDemo = query.has("code-hunk-demo");
const heldMrRoute =
  query.get("mode") === "held-mr" && query.get("docs") === "1";
const railDemo = query.has("rail-demo") || preferenceDemo || heldMrRoute;
const loadingDemo = query.has("loading");
const loadingGate = loadingDemo
  ? new Promise<void>((resolve) =>
      window.addEventListener("fixture-release-loading", () => resolve(), {
        once: true,
      }),
    )
  : Promise.resolve();
const extraPaths = [
  "src/navigation/workspace.ts",
  "src/navigation/types.ts",
  "AGENTS.md",
];
const documentation = query.get("docs") === "1";
const conversation = documentation && mode === "conversation";
const inlineDiscussion = documentation && mode === "inline-discussion";
const aiReview = documentation && mode === "ai-review";
const reviewCenter = documentation && mode === "review-center";
const reviewScene = aiReview || reviewCenter;
const designChat = documentation && mode === "design-diff-chat";
const designDiff = documentation && (mode === "design-diff" || designChat);
const commits = documentation && mode === "commits";
const commitLong = commits && query.has("commit-long");
const detached = documentation && mode === "detached";
if (detached && query.get("platform") === "mac")
  document.documentElement.dataset.reviewMac = "";
const localChanges = documentation && mode === "local-changes";
const productionReview =
  heldMrRoute ||
  detached ||
  conversation ||
  inlineDiscussion ||
  reviewScene ||
  designDiff ||
  commits ||
  localChanges;
const section =
  detached && loadingDemo
    ? "conversation"
    : reviewScene
      ? "review"
      : conversation
        ? "conversation"
        : commits
          ? "commits"
          : "files";
const source = "feat/workspace-navigation/resolver-and-package-source-mapping";
const identity = {
  host: "git.example.test",
  repoFullName: "team/project",
  number: 42,
};
const repoPath = "/fixture/project";
const mrUrl = "https://git.example.test/team/project/-/merge_requests/42";
const headSha = "a".repeat(40);
// Real MR fixture uses native acquisition budget, not direct DiffContent
// bypass. 4,998-line pairs + one modified physical row fit the 5k row cap.
// Oversized controls deliberately remain on the existing source-only fallback.
const heldBase = "b".repeat(40);
const heldFiles = heldMrRoute
  ? Array.from({ length: 20 }, (_, i) => {
      const path = `src/held/file-${String(i).padStart(2, "0")}.txt`;
      const count =
        i === 18
          ? 10000
          : i === 19
            ? 50000
            : i % 5 === 0
              ? 4998
              : i % 3 === 0
                ? 2500
                : 160;
      const before = Array.from(
        { length: count },
        (_, j) => `file-${i} line-${j + 1} before\n`,
      );
      const after = [...before];
      const at = count > 300 ? 199 : 79;
      after[at] = `file-${i} line-${at + 1} changed\n`;
      const patch =
        `diff --git a/${path} b/${path}\nindex 1111aaa..2222bbb 100644\n--- a/${path}\n+++ b/${path}\n@@ -${at - 2},7 +${at - 2},7 @@\n` +
        before
          .slice(at - 3, at)
          .map((x) => " " + x)
          .join("") +
        "-" +
        before[at] +
        "+" +
        after[at] +
        before
          .slice(at + 1, at + 4)
          .map((x) => " " + x)
          .join("");
      return {
        path,
        count,
        before: before.join(""),
        after: after.join(""),
        patch,
      };
    })
  : [];
const heldByPath = new Map(heldFiles.map((file) => [file.path, file]));
const heldPermit =
  heldMrRoute && query.get("qualification") === "held"
    ? {
        repoPath,
        number: identity.number,
        lens: "origin" as const,
        baseSha: heldBase,
        headSha,
        paths: new Map(heldFiles.map((f) => [f.path, f.path])),
      }
    : null;
const heldReads: { command: string; path?: string; exactRevision?: boolean }[] =
  [];
if (heldMrRoute) {
  Object.assign(window, {
    heldPairProbe: {
      gotoKeys: [] as {
        trusted: boolean;
        consumed: boolean;
        inDiff: boolean;
      }[],
      searchKeys: [] as {
        trusted: boolean;
        consumed: boolean;
        inDiff: boolean;
        inReview: boolean;
      }[],
    },
    heldMrProbe: {
      copies: [] as { trusted: boolean; consumed: boolean; text: string }[],
      reads: heldReads,
      files: heldFiles.map(({ path, count }) => ({ path, count })),
    },
  });
  setFullFilePreference(true);
  setWordWrapPreference(true);
  localStorage.setItem(
    "gitdesktop.review.follow-file-content",
    query.get("flow") === "continuous" ? "true" : "false",
  );
}
const localPath = "/fixture/project/.worktrees/local-review";
const localFile = "src/local-only.ts";
const localStatus = {
  branch: {
    name: source,
    detached: false,
    oid: headSha,
    upstreamRemote: "origin",
    upstreamBranch: source,
  },
  entries: [
    { path: localFile, staged: "modified", unstaged: "modified" },
    { path: "src/example.ts", staged: null, unstaged: "untracked" },
  ],
};

if (docked || productionReview) {
  useDiffLayoutStore.setState({
    mrChatCollapsed: productionReview && !designChat,
  });
  // The synthetic MR has no saved local sessions; never touch a real store.
  useMrChatStore.setState({ hydrated: true });
}
document.documentElement.dataset.appBrand = "giteverything";
if (query.get("theme") === "dark")
  document.documentElement.classList.add("dark");

installTransport({
  async invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
    if (command.includes("diagnostic")) return undefined as T;
    if (heldMrRoute)
      heldReads.push({
        command,
        path: typeof args?.filePath === "string" ? args.filePath : undefined,
      });
    // The real Commits workspace now opens its first available commit. Use
    // separate exact synthetic patches so a stale selection cannot look valid.
    if (commits && command === "forge_pr_commit_diff") {
      const paths = new Map([
        ["b".repeat(40), "src/navigation/first-commit.ts"],
        ["c".repeat(40), "src/navigation/second-commit.ts"],
        [headSha, "src/navigation/third-commit.ts"],
      ]);
      if (commitLong)
        for (let index = 1; index <= 30; index++)
          paths.set(
            index.toString(16).padStart(40, "0"),
            "src/extra/commit-" + index + ".ts",
          );
      const file = paths.get(String(args?.oid));
      if (
        args?.repoPath !== repoPath ||
        args?.number !== identity.number ||
        !file
      )
        throw new Error("Unexpected fixture commit diff identity");
      const patchFor = (path: string) =>
        `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1 @@\n+const fixtureCommit = "${path}";\n`;
      return [
        file,
        ...(commitLong
          ? Array.from({ length: 40 }, (_, i) => "src/extra/file-" + i + ".ts")
          : []),
      ]
        .map(patchFor)
        .join("") as T;
    }
    if (commits && command === "forge_commit_comments") return [] as T;
    if (commits && command === "git_objects_present") return false as T;
    if (loadingDemo && command === "forge_pr_view") await loadingGate;
    if (
      railDemo &&
      (command === "git_pr_snapshot_files" ||
        command === "git_pr_snapshot_file")
    ) {
      if (
        args?.repoPath !== repoPath ||
        args?.headSha !== headSha ||
        args?.lens !== "origin" ||
        (heldMrRoute && args?.number !== identity.number)
      )
        throw Error("Unexpected synthetic file scope");
      if (command === "git_pr_snapshot_files")
        return [
          ...files.map((file) => file.path),
          ...(heldMrRoute ? [] : extraPaths),
        ].map((path) => ({ path, undecodable: false })) as T;
      if (!extraPaths.includes(String(args?.filePath)))
        throw Error("Unknown synthetic source");
      const text =
        "export type WorkspacePath = string;\n" +
        Array.from(
          { length: 48 },
          (_, i) => `export const entry${i + 1} = "workspace-${i + 1}";`,
        ).join("\n");
      return {
        base64: btoa(text),
        mime: null,
        size: text.length,
        tooLarge: false,
      } as T;
    }
    if (
      (heldMrRoute ||
        inlineDiscussion ||
        designDiff ||
        detached ||
        reviewCenter) &&
      command === "git_pr_snapshot_comparison"
    ) {
      const path = args?.filePath;
      if (
        args?.repoPath !== repoPath ||
        args?.number !== identity.number ||
        args?.headSha !== headSha ||
        args?.lens !== "origin" ||
        typeof path !== "string" ||
        !files.some((file) => file.path === path)
      )
        throw new Error("Unexpected fixture snapshot identity");
      if (preferenceDemo) {
        const root = document.documentElement;
        root.dataset.preferenceReads = String(
          Number(root.dataset.preferenceReads ?? 0) + 1,
        );
      }
      return fixtureSnapshotComparison(path) as T;
    }
    if (localChanges) {
      if (
        command === "repo_origin_path" &&
        [repoPath, localPath].includes(String(args?.repoPath))
      )
        return {
          path: identity.repoFullName,
          host: identity.host,
          authority: identity.host,
          provider: "gitlab",
        } as T;
      if (command === "validate_repo" && args?.path === localPath)
        return { root: localPath, name: "local-review" } as T;
      if (
        command === "git_worktree_list_user" &&
        [repoPath, localPath].includes(String(args?.repoPath))
      ) {
        if (args?.prune !== false)
          throw new Error("MR must read worktrees passively");
        return [
          {
            path: localPath,
            branch: source,
            head: headSha,
            isMain: false,
            isDetached: false,
            isLocked: false,
            lockReason: "",
            lastActivityMs: 0,
          },
        ] as T;
      }
      if (command === "git_status" && args?.repoPath === localPath)
        return localStatus as T;
      if (command === "git_diff_file") {
        if (args?.repoPath !== localPath || args?.filePath !== localFile)
          throw new Error("Local diff retargeted to another checkout");
        return {
          filePath: localFile,
          text: `diff --git a/${localFile} b/${localFile}
--- a/${localFile}
+++ b/${localFile}
@@ -1 +1 @@
-export const localValue = 0;
+export const localValue = ${args?.staged ? "1" : "2"};
`,
          isBinary: false,
          isTruncated: false,
        } as T;
      }
    }
    if (heldMrRoute && command === "forge_pr_diff") {
      const revision = args?.expectedComparison as
        | {
            headSha?: string;
            targetBranch?: string;
            refs?: { baseSha?: string; startSha?: string; headSha?: string };
          }
        | undefined;
      const exact =
        args?.repoPath === repoPath &&
        args?.number === identity.number &&
        args?.lens === "origin" &&
        revision?.headSha === headSha &&
        revision?.targetBranch === "master" &&
        revision?.refs?.baseSha === heldBase &&
        revision?.refs?.startSha === "c".repeat(40) &&
        revision?.refs?.headSha === headSha;
      heldReads.push({
        command: "fixture_revision_diff_receipt",
        exactRevision: exact,
      });
      if (!exact)
        throw new Error(
          "Held MR retained route refused non-exact revision patch",
        );
      return conversationData.get(command) as T;
    }
    if (productionReview && conversationData.has(command))
      return conversationData.get(command) as T;
    if (documentation && command === "repo_origin_path")
      return {
        path: identity.repoFullName,
        host: identity.host,
        authority: identity.host,
        provider: "gitlab",
      } as T;
    if (documentation && command === "agent_progress_settings")
      return { scopeRoots: [], autoTrackRegistered: false } as T;
    throw new Error(`Unexpected fixture command: ${command}`);
  },
});
const client = documentation
  ? queryClient
  : new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
if (documentation) client.setDefaultOptions({ queries: { retry: false } });
const fixtureSettings = {
  ...structuredClone(DEFAULT_SETTINGS),
  ...(query.has("legacy-edge")
    ? {
        diffNavigation: {
          ...DEFAULT_DIFF_NAVIGATION,
          preset: "custom" as const,
          distance: 120,
          release: 160,
          minMs: 180,
          ticks: 3,
          noise: 2,
          linePx: 16,
          decelerate: true,
          legacyNotch: true,
          commitRelease: true,
          shortFill: 100,
          shortGuard: false,
          showCue: true,
          slide: false,
        },
      }
    : {}),
  diffFileListCollapsed: query.has("collapsed-file-list"),
  ...(designDiff ? { diffViewMode: "split" as const } : {}),
  ...(reviewScene
    ? {
        reviewAi: {
          ...DEFAULT_SETTINGS.reviewAi,
          provider: reviewCenter ? ("codex-cli" as const) : ("ollama" as const),
          model: reviewCenter ? "gpt-6-luna" : "qwen3-coder:30b",
        },
      }
    : {}),
  autoCheckUpdates: false,
  seenGuideNudge: true,
  theme:
    THEME_ORDER.find((t) => t === migrateLegacyTheme(query.get("palette"))) ??
    (query.get("theme") === "dark" ? ("dark" as const) : ("light" as const)),
  recentRepos: documentation
    ? [
        {
          name: "project",
          repoName: "project",
          path: repoPath,
          owner: "team",
          host: identity.host,
          provider: "gitlab" as const,
          visibility: "private" as const,
          isFork: false,
          lastOpenedAt: "2026-10-01T08:00:00Z",
        },
      ]
    : DEFAULT_SETTINGS.recentRepos,
};
if (railDemo || localChanges) {
  // Persist only a synthetic in-memory settings store: all host writes stay off.
  let stored: unknown = fixtureSettings;
  mockWindows("main");
  mockIPC(
    (command, args) => {
      if (command === "plugin:store|load") return 1;
      if (command === "app_store_lock_acquire") return null;
      if (command === "plugin:store|entries") return [["settings", stored]];
      if (command === "plugin:store|get")
        return (args as { key?: string })?.key === "settings"
          ? [stored, true]
          : [null, false];
      if (command === "plugin:store|reload" || command === "plugin:store|save")
        return undefined;
      if (
        command === "plugin:store|set" &&
        (args as { key?: string })?.key === "settings"
      ) {
        stored = (args as { value?: unknown }).value;
        return undefined;
      }
      throw Error("Unexpected isolated fixture plugin command: " + command);
    },
    { shouldMockEvents: true },
  );
}
client.setQueryData(settingsKeys.settings, fixtureSettings);
if (documentation) {
  commitTheme(fixtureSettings);
  if (query.has("palette"))
    document.documentElement.dataset.appBrand = "giteverything";
  if (productionReview) {
    client.setQueryData(
      branchRulesOptions(repoPath).queryKey,
      EMPTY_BRANCH_RULES,
    );
    client.setQueryData(
      sharedBranchRulesOptions(repoPath).queryKey,
      EMPTY_BRANCH_RULES,
    );
  }
  if (inlineDiscussion || reviewScene) {
    client.setQueryData(
      ["repo", repoPath, "pr", "origin", identity.number, "review-drafts"],
      [],
    );
  }
  if (reviewScene) {
    // The provider is never contacted. Review center uses illustrative separately
    // seeded history/receipts for screenshot coverage; other modes use empty history.
    const ref = String(identity.number);
    const comparisonKey = JSON.stringify({
      headSha,
      targetBranch: "master",
      refs: { baseSha: "b".repeat(40), startSha: "c".repeat(40), headSha },
    });
    const sampleReviewText =
      "### [HIGH] [NEW] src/navigation/resolve.ts:13 — Undefined workspace entry\nGuard missing entries before resolution.\n\n### [MEDIUM] [NEW] src/navigation/snapshot.ts:13 — Stale mapping cache\nCheck the cache key against the selected snapshot.\n\n### [LOW] [NEW] src/components/FileHeader.tsx:15 — Missing regression case\nCover the changed behavior in a focused test.";
    const sampleHistory = reviewCenter
      ? [
          {
            schemaVersion: 1,
            id: "fixture-review",
            kind: "remote",
            ref,
            lens: "origin",
            mode: "general",
            model: "gpt-6-luna",
            title: "Resolve package sources",
            headSha,
            startedAt: Date.now() - 180_000,
            finishedAt: Date.now() - 120_000,
            text: sampleReviewText,
            findingRechecks: [
              {
                id: "fixture-recheck",
                findingId: parseReviewFindings(sampleReviewText)[0].id,
                headSha,
                comparisonKey,
                provider: "codex-cli",
                model: "gpt-6-luna",
                text: "Illustrative recheck: evidence supports adding a guard for an undefined entry; no tests were run.",
                startedAt: Date.now() - 70000,
                finishedAt: Date.now() - 60000,
                coverage: "single-file",
              },
            ],
            workbench: {
              format: "finding-headings-v1",
              provider: "codex-cli",
              comparisonKey,
              focus: { kind: "skill", name: "code-review", scope: "project" },
              suppliedFiles: 4,
              eligiblePaths: [
                "src/navigation/resolve.ts",
                "src/navigation/snapshot.ts",
                "src/components/FileHeader.tsx",
                "README.md",
              ],
              diffTruncated: false,
              filesUnknown: false,
            },
          },
        ]
      : [];
    if (reviewCenter)
      localStorage.setItem(
        "giteverything.review-prompts.v1",
        JSON.stringify([
          {
            id: "fixture-checklist",
            name: "Regression checklist",
            text: "Check impact and test coverage",
          },
        ]),
      );
    const reads = [
      {
        key: reviewHistoryKey(repoPath, "origin", "remote", ref),
        data: sampleHistory,
      },
      { key: reviewPartialsKey(repoPath, "origin", "remote", ref), data: [] },
      {
        key: ["external-reviews", repoPath, ref, "gitlab"],
        data: { items: [], reviewers: [], incomplete: false },
      },
      { key: ["reviewer-notes", repoPath, ref, "gitlab"], data: {} },
      { key: settingsKeys.secret("ollama"), data: null },
      {
        key: ["review-workbench-skills", repoPath, "codex"],
        data: [
          {
            kind: "skill",
            name: "code-review",
            scope: "project",
            description: "Review correctness and regressions",
            prompt: "",
            argumentHint: "",
          },
          {
            kind: "skill",
            name: "security-review",
            scope: "global",
            description: "Check security boundaries",
            prompt: "",
            argumentHint: "",
          },
        ],
      },
      {
        key: ["agent-detect", "codex-cli", ""],
        data: { found: true, authed: "authed" },
      },
    ];
    for (const { key, data } of reads) {
      client.setQueryDefaults(key, { staleTime: Infinity });
      client.setQueryData<unknown>(key, data);
    }
  }
  localStorage.setItem(
    "giteverything.work-tab-layout",
    JSON.stringify({
      vertical: layout !== "horizontal",
      railCollapsed: layout === "compact",
      railWidth: 216,
      queuesCollapsed: false,
    }),
  );
}
const files = heldMrRoute
  ? heldFiles.map((f) => ({ path: f.path, additions: 1, deletions: 1 }))
  : [
      {
        path: "src/navigation/resolve.ts",
        additions: codeHunkDemo ? 2 : 1,
        deletions: codeHunkDemo ? 2 : 1,
      },
      { path: "src/navigation/snapshot.ts", additions: 1, deletions: 1 },
      { path: "src/components/FileHeader.tsx", additions: 1, deletions: 1 },
      { path: "README.md", additions: 1, deletions: 1 },
      ...(preferenceDemo
        ? Array.from({ length: 100 }, (_, i) => ({
            path: `src/large/example-${String(i).padStart(3, "0")}.ts`,
            additions: 1,
            deletions: 1,
          }))
        : []),
    ];
const twoHunkPath = "src/navigation/resolve.ts";
const twoHunkSource = (side: "old" | "new") =>
  Array.from({ length: 64 }, (_, i) =>
    i === 12
      ? `const firstHunk = ${side === "old" ? "baseOne" : "targetOne"};`
      : i === 44
        ? `const secondHunk = ${side === "old" ? "baseTwo" : "targetTwo"};`
        : `const entry${i + 1} = source.get("package-${i + 1}");`,
  );
function patch(path: string) {
  if (heldMrRoute) {
    const file = heldByPath.get(path);
    if (!file) throw new Error("Unknown held fixture path");
    return file.patch;
  }
  if (codeHunkDemo && path === twoHunkPath) {
    const old = twoHunkSource("old");
    const next = twoHunkSource("new");
    const hunks = [12, 44].map((changed) => {
      const start = changed - 3;
      const lines = old.slice(start, changed).map((row) => " " + row);
      lines.push("-" + old[changed], "+" + next[changed]);
      lines.push(
        ...old.slice(changed + 1, changed + 4).map((row) => " " + row),
      );
      return `@@ -${start + 1},7 +${start + 1},7 @@\n${lines.join("\n")}\n`;
    });
    return `diff --git a/${path} b/${path}\nindex 1111aaa..2222bbb 100644\n--- a/${path}\n+++ b/${path}\n${hunks.join("")}`;
  }
  if (preferenceDemo && path === "README.md") {
    return `diff --git a/${path} b/${path}\nindex 1111aaa..2222bbb 100644\n--- a/${path}\n+++ b/${path}\n@@ -1,9 +1,9 @@\n # Overview\n \n-Old first paragraph\n+New first paragraph\n \n Shared paragraph\n \n-Old second paragraph\n+New second paragraph\n \n Final paragraph\n`;
  }
  const rows = Array.from({ length: 64 }, (_, i) =>
    i === 12
      ? "-const workspace = baseSnapshot;\n+const workspace = targetSnapshot;"
      : ` const entry${i + 1} = source.get("package-${i + 1}");`,
  );
  return `diff --git a/${path} b/${path}\nindex 1111aaa..2222bbb 100644\n--- a/${path}\n+++ b/${path}\n@@ -1,64 +1,64 @@\n${rows.join("\n")}\n`;
}
// This full-context fixture uses exactly the displayed hunk, including the
// replacement at line 13. Both versions end in a newline and contain 64 rows.
function fixtureSnapshotComparison(path: string): PrSnapshotComparison {
  if (heldMrRoute) {
    const file = heldByPath.get(path);
    if (!file) throw new Error("Unknown held fixture pair");
    const bytes = (text: string) => ({
      base64: file.count === 50000 ? null : btoa(text),
      size: text.length,
      mime: null,
      tooLarge: file.count === 50000,
    });
    return {
      baseSha: heldBase,
      headSha,
      oldPath: path,
      newPath: path,
      before: bytes(file.before),
      after: bytes(file.after),
      patch: file.patch,
    };
  }
  const displayed = patch(path);
  const rows = displayed.split("\n").slice(5, -1);
  const bytes = (excluded: "+" | "-") => {
    const text =
      (codeHunkDemo && path === twoHunkPath
        ? twoHunkSource(excluded === "+" ? "old" : "new")
        : rows.filter((row) => row[0] !== excluded).map((row) => row.slice(1))
      ).join("\n") + "\n";
    return {
      base64: btoa(text),
      size: new TextEncoder().encode(text).length,
      mime: null,
      tooLarge: false,
    };
  };
  return {
    baseSha: "b".repeat(40),
    headSha,
    oldPath: path,
    newPath: path,
    before: bytes("+"),
    after: bytes("-"),
    patch: displayed,
  };
}

const conversationData = productionReview
  ? conversationReads({
      ...identity,
      source,
      url: mrUrl,
      headSha,
      files,
      diff: files.map(({ path }) => patch(path)).join(""),
      inlineDiscussion,
      hierarchy: conversation && query.has("hierarchy"),
      localChanges,
      reviewCenter,
    })
  : new Map<string, unknown>();
if (heldMrRoute) {
  const current = conversationData.get("forge_pr_view") as PrDetails;
  conversationData.set("forge_pr_view", {
    ...current,
    gitlabDiffRefs: { baseSha: heldBase, startSha: "c".repeat(40), headSha },
  });
}
if (commitLong) {
  const current = conversationData.get("forge_pr_view") as PrDetails;
  conversationData.set("forge_pr_view", {
    ...current,
    commits: [
      ...current.commits,
      ...Array.from({ length: 30 }, (_, i) => ({
        oid: (i + 1).toString(16).padStart(40, "0"),
        headline: "Extra commit " + (i + 1),
        author: "demo",
        date: "2026-12-30T00:00:00Z",
        messageBody: "Synthetic scroll case",
      })),
    ],
  });
}

// Documentation mode mounts the same real desktop shell components as the
// desktop layout fixture. Ordinary geometry cases retain their size-only rail.
function DocumentationFrame({
  children,
  renderContent,
}: {
  children?: ReactNode;
  renderContent?: (
    host: HTMLElement | null,
    reviewChatHost: HTMLElement | null,
  ) => ReactNode;
}) {
  const tabs = useWorkTabLayout();
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [reviewChatHost, setReviewChatHost] = useState<HTMLDivElement | null>(
    null,
  );
  return (
    <TooltipProvider>
      <PanelPortalBoundary>
        <AppBackgroundShell className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
          {tabs.vertical && (
            <VerticalWorkTitleBar
              native={false}
              collapsed={tabs.railCollapsed}
              title={renderContent ? "" : "Resolve package sources"}
              workspaceHeaderKey={renderContent ? "fixture-mr" : null}
              onWorkspaceHeaderHost={setHost}
              bindings={new Map()}
              onSwitchLayout={tabs.cycleLayout}
              dockDragActive={false}
              activityControl={<ActivityDock />}
              reviewChatHeaderKey={renderContent ? "fixture-mr" : null}
              onReviewChatHeaderHost={setReviewChatHost}
            />
          )}
          <div
            className={
              tabs.vertical
                ? "gd-desktop-frame flex min-h-0 flex-1"
                : "contents"
            }
          >
            <WorkDocumentBar
              vertical={tabs.vertical}
              collapsed={tabs.railCollapsed}
              railWidth={tabs.railWidth}
              onResizeRail={tabs.setRailWidth}
              onPreviewRailResize={tabs.previewRailResize}
              railResizeEpoch={tabs.railResizeEpoch}
              onSwitchLayout={tabs.cycleLayout}
              activityControl={!tabs.vertical ? <ActivityDock /> : undefined}
              reviewChatHeaderKey={
                !tabs.vertical && renderContent ? "fixture-mr" : null
              }
              onReviewChatHeaderHost={setReviewChatHost}
            />
            <div className="gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
              {renderContent
                ? renderContent(tabs.vertical ? host : null, reviewChatHost)
                : children}
            </div>
          </div>
        </AppBackgroundShell>
      </PanelPortalBoundary>
    </TooltipProvider>
  );
}

function ReviewFrame({ children }: { children: ReactNode }) {
  if (documentation) return <DocumentationFrame>{children}</DocumentationFrame>;
  return (
    <div className="gd-desktop-shell flex h-dvh min-h-0 gap-2">
      <div
        aria-hidden
        className="shrink-0"
        style={{
          width: layout === "horizontal" ? 0 : layout === "compact" ? 68 : 212,
        }}
      />
      {children}
    </div>
  );
}

function Fixture() {
  const [path, setPath] = useState(files[0].path);
  const search = useRef<PrDiffSearchHandle>(null);
  const codeHost = useRef<HTMLDivElement>(null);
  const [chatExpandHost, setChatExpandHost] = useState<HTMLDivElement | null>(
    null,
  );
  const [searchCount, setSearchCount] = useState(0);
  const data: FileDiff = {
    filePath: path,
    text: patch(path),
    isBinary: false,
    isTruncated: false,
  };
  return (
    <QueryClientProvider client={client}>
      <ReviewFrame>
        <section
          className="review-workbench review-workbench-panes flex min-h-0 min-w-0 flex-1"
          data-fixture
          data-minimized-count={searchCount}
        >
          <div
            ref={codeHost}
            className="relative flex min-h-0 min-w-0 flex-1 flex-col"
          >
            <nav aria-label="Review sections" className="review-workbench-nav">
              <div className="review-workbench-nav-tabs">
                {(
                  [
                    ["conversation", "Conversation", ChatCircleIcon],
                    ["commits", "Commits", GitCommitIcon],
                    ["files", "Changes", GitDiffIcon],
                    ["review", "Review", ChecksIcon],
                  ] as const
                ).map(([section, label, Icon]) => (
                  <Button
                    key={label}
                    variant="ghost"
                    size="xs"
                    data-app-control-shape="segment"
                    className="review-workbench-tab"
                    data-review-section={docked ? section : undefined}
                    aria-label={
                      docked && section === "files"
                        ? `Changes (${files.length})`
                        : label
                    }
                    aria-pressed={label === "Changes"}
                  >
                    {docked && <Icon aria-hidden data-icon="inline-start" />}
                    <span>{label}</span>
                    {docked && section === "files" && (
                      <span aria-hidden className="review-workbench-tab-count">
                        {files.length}
                      </span>
                    )}
                  </Button>
                ))}
              </div>
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label="Search"
                onClick={() => search.current?.show()}
              >
                <MagnifyingGlassIcon />
              </Button>
              {docked && (
                <PrDiffSearch
                  ref={search}
                  showTrigger={false}
                  sections={
                    new Map(files.map(({ path }) => [path, patch(path)]))
                  }
                  enabled
                  pending={false}
                  failed={false}
                  incomplete={false}
                  onRetry={() => undefined}
                  onSelect={() => true}
                  onMinimizedSearchesChange={(searches) =>
                    setSearchCount(searches.length)
                  }
                />
              )}
              <ReviewNavMetadata
                author="@alex.lee"
                source={docked ? source : "feat/workspace-navigation"}
                target="master"
              />
              {docked && (
                <>
                  {/* Same action composition and production controls as RemotePrView. */}
                  <div className="review-workbench-nav-actions">
                    <ReviewOpenLocally
                      identity={identity}
                      url={mrUrl}
                      provider="gitlab"
                      repoPath={repoPath}
                      recents={[]}
                      lens="origin"
                      headRefName={source}
                      headSha={headSha}
                      canCreate={false}
                    />
                    <div className="review-workbench-link-group">
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="review-workbench-mr-link"
                        aria-label="MR Link"
                        title="Open MR in browser"
                      >
                        <ArrowSquareOutIcon aria-hidden />
                      </Button>
                      <CopyIconButton
                        text={mrUrl}
                        label="Copy MR Link"
                        toast="Link copied"
                        className="shrink-0"
                      />
                    </div>
                  </div>
                  <div
                    ref={setChatExpandHost}
                    className="review-workbench-chat-toggle"
                  />
                </>
              )}
            </nav>
            {mode === "mr" || docked ? (
              <PrFilesPane
                files={files}
                {...(railDemo
                  ? {
                      repoPath,
                      number: identity.number,
                      blameRev: headSha,
                      lens: "origin" as const,
                      provider: "gitlab" as const,
                    }
                  : {})}
                effectivePath={path}
                onSelectPath={(next) => next && setPath(next)}
                fileDiff={data}
                fileDiffLookup={patch}
                continuous={{ follow: false, lineWidgetFor: () => undefined }}
                isPending={false}
                isError={false}
                isFetching={false}
              />
            ) : (
              <DetailRailRow>
                <PrFilesTree
                  files={files}
                  effectivePath={path}
                  onSelectPath={setPath}
                />
                <main className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <DiffContent
                    filePath={path}
                    data={data}
                    isPending={false}
                    isError={false}
                  />
                </main>
              </DetailRailRow>
            )}
          </div>
          {docked && (
            <MrChatPane expandHost={chatExpandHost}>
              {({ onCollapse }) => (
                <MrChatSidebar
                  context={{
                    mr: identity,
                    repoPath,
                    url: mrUrl,
                    title: "Resolve package sources",
                    body: "Resolve workspace source files.",
                    baseRefName: "master",
                    headRefName: source,
                    headSha,
                    files,
                    lens: "origin",
                    view: { section: "files" },
                  }}
                  lens="origin"
                  codeHostRef={codeHost}
                  activeFilePath={path}
                  onCollapse={onCollapse}
                  enabled
                />
              )}
            </MrChatPane>
          )}
        </section>
      </ReviewFrame>
    </QueryClientProvider>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture mount");

// View transitions land asynchronously in Chromium. Do not fire the next
// navigation until the production store acknowledges the preceding update.
async function initializeDocumentation(shell: HTMLElement) {
  shell.dataset.fixtureInit = "open-repository";
  await new Promise<void>((onApplied) => {
    useUiStore
      .getState()
      .openRepo({ root: repoPath, name: "project" }, { onApplied });
  });
  for (const [number, title] of [
    [38, "Refine document preview"],
    [42, "Resolve package sources"],
  ] as const) {
    shell.dataset.fixtureInit = `open-mr-${number}`;
    await new Promise<void>((onApplied) => {
      useUiStore.getState().openPr({
        kind: "remote",
        ref: String(number),
        repoPath,
        repoName: "project",
        section,
        document: {
          ...identity,
          number,
          title,
          ...(inlineDiscussion || reviewScene || loadingDemo
            ? { section }
            : {}),
          repoPath,
          repoName: "project",
          url: `https://git.example.test/team/project/-/merge_requests/${number}`,
        },
        onApplied,
      });
    });
  }
  const state = useUiStore.getState();
  const selected = state.workDocuments.activeId === documentId(identity);
  const hasRepository = state.workDocuments.repositories?.some(
    (repo) => repositoryDocumentId(repo) === repositoryDocumentId({ repoPath }),
  );
  const mrCount = state.workDocuments.documents.length;
  shell.dataset.fixtureActiveMr = selected ? "42" : "unexpected";
  shell.dataset.fixtureRepository = String(!!hasRepository);
  shell.dataset.fixtureMrCount = String(mrCount);
  if (
    !selected ||
    !hasRepository ||
    mrCount !== 2 ||
    state.selectedPr?.kind !== "remote" ||
    state.selectedPr.id !== String(identity.number)
  ) {
    throw new Error("Documentation navigation did not select the intended MR");
  }
  shell.dataset.fixtureInit = "ready";
}

function DetachedReviewFixture() {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const [reviewChatHost, setReviewChatHost] = useState<HTMLDivElement | null>(
    null,
  );
  return (
    <TooltipProvider>
      <PanelPortalBoundary>
        <div
          className="flex h-dvh min-w-0 flex-col overflow-hidden"
          data-detached-fixture
        >
          <DetachedWindowChrome
            onToolbarHost={setHost}
            onReviewChatHost={setReviewChatHost}
            disabled={false}
            onDock={() => {
              document.documentElement.dataset.fixtureDocked = "true";
            }}
          />
          <RemotePrView
            repoPath={repoPath}
            number={identity.number}
            titlebarHost={host}
            reviewChatHost={reviewChatHost}
          />
        </div>
      </PanelPortalBoundary>
    </TooltipProvider>
  );
}
function HeldRouteHotkeys() {
  useHotkeysListener();
  const ready = useAvailableActions();
  return (
    <span
      hidden
      data-goto-ready={String(ready.has("diff-go-to-line"))}
      data-search-mr-ready={String(ready.has("search-pr-changes"))}
    />
  );
}
if (heldMrRoute)
  document.addEventListener(
    "keydown",
    (event) => {
      const key = event.key.toLowerCase();
      const isGoto = event.ctrlKey && !event.shiftKey && key === "g";
      const isSearch = event.ctrlKey && event.shiftKey && key === "f";
      if (!isGoto && !isSearch) return;
      const probe = (
        window as unknown as {
          heldPairProbe: {
            gotoKeys: {
              trusted: boolean;
              consumed: boolean;
              inDiff: boolean;
            }[];
            searchKeys: {
              trusted: boolean;
              consumed: boolean;
              inDiff: boolean;
              inReview: boolean;
            }[];
          };
        }
      ).heldPairProbe;
      const receipt = {
        trusted: event.isTrusted,
        consumed: false,
        inDiff: !!document.activeElement?.closest("[data-gd-diff-row-focus]"),
        inReview: !!document.activeElement?.closest("[data-review-keyboard]"),
      };
      if (isGoto) probe.gotoKeys.push(receipt);
      else probe.searchKeys.push(receipt);
      setTimeout(() => {
        receipt.consumed = event.defaultPrevented;
      }, 0);
    },
    true,
  );
if (heldMrRoute)
  window.addEventListener("copy", (event) => {
    const probe = (
      window as unknown as {
        heldMrProbe: {
          copies: { trusted: boolean; consumed: boolean; text: string }[];
        };
      }
    ).heldMrProbe;
    // Real copy event reaches window after the shared React owner; synthetic
    // fixture file only, no system clipboard reads.
    probe.copies.push({
      trusted: event.isTrusted,
      consumed: event.defaultPrevented,
      text: (event.clipboardData?.getData("text/plain") ?? "").slice(0, 1000),
    });
  });
function mountFixture(shell: HTMLElement) {
  createRoot(shell).render(
    productionReview ? (
      <QueryClientProvider client={client}>
        {heldMrRoute && <HeldRouteHotkeys />}
        <HeldMrPairPermitContext.Provider value={heldPermit}>
          {detached ? (
            <DetachedReviewFixture />
          ) : (
            <DocumentationFrame
              renderContent={(host, reviewChatHost) => {
                const ownerId = documentId(identity);
                const view = (
                  <RemotePrView
                    repoPath={repoPath}
                    number={identity.number}
                    titlebarHost={host}
                    reviewChatHost={reviewChatHost}
                    retainedDocument={reviewCenter || heldMrRoute}
                    retainedAttachmentHost={
                      heldMrRoute
                        ? JSON.stringify([ownerId, repoPath])
                        : undefined
                    }
                  />
                );
                // Match the actual ReviewDocumentPanels retained review owner.
                return heldMrRoute ? (
                  <ReviewScrollScope id={ownerId}>
                    <MrDocumentDraftScope id={ownerId}>
                      {view}
                    </MrDocumentDraftScope>
                  </ReviewScrollScope>
                ) : (
                  view
                );
              }}
            />
          )}
        </HeldMrPairPermitContext.Provider>
      </QueryClientProvider>
    ) : (
      <Fixture />
    ),
  );
}

if (documentation) {
  void initializeDocumentation(root)
    .then(() => mountFixture(root))
    .catch(() => {
      root.dataset.fixtureInit = "failed";
      console.error("Documentation navigation failed");
    });
} else {
  mountFixture(root);
}
