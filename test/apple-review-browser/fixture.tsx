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
import { conversationReads } from "./conversation-fixture-data";
import "@/App.css";
import { CopyIconButton } from "@/components/CopyIconButton";
import { DetailRailRow } from "@/components/detail-rail";
import { PanelPortalBoundary } from "@/components/panel-portal";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DiffContent } from "@/features/diff/DiffSurfaceLazy";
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
import "@/features/pulls/review-workbench.css";
import {
  branchRulesOptions,
  sharedBranchRulesOptions,
} from "@/lib/branch-rules/queries";
import { EMPTY_BRANCH_RULES } from "@/lib/branch-rules/types";
import type { PrSnapshotComparison } from "@/lib/git/api/pr-snapshot";
import type { FileDiff } from "@/lib/git/types";
import {
  reviewHistoryKey,
  reviewPartialsKey,
} from "@/lib/pulls/reviews-history";
import { queryClient } from "@/lib/query-client";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useUiStore } from "@/lib/stores/ui";
import { documentId, repositoryDocumentId } from "@/lib/stores/work-documents";
import { commitTheme } from "@/lib/theme";
import { installTransport } from "@/lib/transport";

const query = new URLSearchParams(location.search);
const mode = query.get("mode") ?? "mr";
const layout = query.get("layout") ?? "vertical";
const docked = mode === "docked";
const railDemo = query.has("rail-demo");
const extraPaths = [
  "src/navigation/workspace.ts",
  "src/navigation/types.ts",
  "AGENTS.md",
];
const documentation = query.get("docs") === "1";
const conversation = documentation && mode === "conversation";
const inlineDiscussion = documentation && mode === "inline-discussion";
const aiReview = documentation && mode === "ai-review";
const designChat = documentation && mode === "design-diff-chat";
const designDiff = documentation && (mode === "design-diff" || designChat);
const commits = documentation && mode === "commits";
const localChanges = documentation && mode === "local-changes";
const productionReview =
  conversation ||
  inlineDiscussion ||
  aiReview ||
  designDiff ||
  commits ||
  localChanges;
const section = aiReview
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
    if (
      railDemo &&
      (command === "git_pr_snapshot_files" ||
        command === "git_pr_snapshot_file")
    ) {
      if (
        args?.repoPath !== repoPath ||
        args?.headSha !== headSha ||
        args?.lens !== "origin"
      )
        throw Error("Unexpected synthetic file scope");
      if (command === "git_pr_snapshot_files")
        return [...files.map((file) => file.path), ...extraPaths].map(
          (path) => ({ path, undecodable: false }),
        ) as T;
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
      (inlineDiscussion || designDiff) &&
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
  diffFileListCollapsed: false,
  ...(designDiff ? { diffViewMode: "split" as const } : {}),
  ...(aiReview
    ? {
        reviewAi: {
          ...DEFAULT_SETTINGS.reviewAi,
          provider: "ollama" as const,
          model: "qwen3-coder:30b",
        },
      }
    : {}),
  autoCheckUpdates: false,
  seenGuideNudge: true,
  theme: query.get("theme") === "dark" ? ("dark" as const) : ("light" as const),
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
  if (inlineDiscussion || aiReview) {
    client.setQueryData(
      ["repo", repoPath, "pr", "origin", identity.number, "review-drafts"],
      [],
    );
  }
  if (aiReview) {
    // The model catalog is deliberately left unopened. These are empty local
    // history/note reads, not fabricated AI results or credentials.
    const ref = String(identity.number);
    const reads = [
      { key: reviewHistoryKey(repoPath, "origin", "remote", ref), data: [] },
      { key: reviewPartialsKey(repoPath, "origin", "remote", ref), data: [] },
      {
        key: ["external-reviews", repoPath, ref, "gitlab"],
        data: { items: [], reviewers: [], incomplete: false },
      },
      { key: ["reviewer-notes", repoPath, ref, "gitlab"], data: {} },
      { key: settingsKeys.secret("ollama"), data: null },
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
const files = [
  { path: "src/navigation/resolve.ts", additions: 1, deletions: 1 },
  { path: "src/navigation/snapshot.ts", additions: 1, deletions: 1 },
  { path: "src/components/FileHeader.tsx", additions: 1, deletions: 1 },
  { path: "README.md", additions: 1, deletions: 1 },
];
function patch(path: string) {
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
  const displayed = patch(path);
  const rows = displayed.split("\n").slice(5, -1);
  const bytes = (excluded: "+" | "-") => {
    const text =
      rows
        .filter((row) => row[0] !== excluded)
        .map((row) => row.slice(1))
        .join("\n") + "\n";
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
      localChanges,
    })
  : new Map<string, unknown>();

// Documentation mode mounts the same real desktop shell components as the
// desktop layout fixture. Ordinary geometry cases retain their size-only rail.
function DocumentationFrame({
  children,
  renderContent,
}: {
  children?: ReactNode;
  renderContent?: (host: HTMLElement | null) => ReactNode;
}) {
  const tabs = useWorkTabLayout();
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  return (
    <TooltipProvider>
      <PanelPortalBoundary>
        <div className="gd-desktop-shell fixed inset-0 flex min-w-0 flex-col overflow-clip">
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
              onSwitchLayout={tabs.cycleLayout}
              showWorkQueues={false}
              queuesCollapsed={tabs.queuesCollapsed}
              onToggleQueues={tabs.toggleQueues}
            />
            <div className="gd-desktop-content flex min-h-0 min-w-0 flex-1 flex-col overflow-clip">
              {renderContent
                ? renderContent(tabs.vertical ? host : null)
                : children}
            </div>
          </div>
        </div>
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
          ...(inlineDiscussion || aiReview ? { section } : {}),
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

function mountFixture(shell: HTMLElement) {
  createRoot(shell).render(
    productionReview ? (
      <QueryClientProvider client={client}>
        <DocumentationFrame
          renderContent={(host) => (
            <RemotePrView
              repoPath={repoPath}
              number={identity.number}
              titlebarHost={host}
            />
          )}
        />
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
