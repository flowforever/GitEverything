import {
  ArrowSquareOutIcon,
  ChatCircleIcon,
  ChecksIcon,
  GitCommitIcon,
  GitDiffIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { CopyIconButton } from "@/components/CopyIconButton";
import { DetailRailRow } from "@/components/detail-rail";
import { Button } from "@/components/ui/button";
import { DiffContent } from "@/features/diff/DiffSurfaceLazy";
import { MrChatPane } from "@/features/pulls/mr-chat/MrChatPane";
import { MrChatSidebar } from "@/features/pulls/mr-chat/MrChatSidebar";
import { useMrChatStore } from "@/features/pulls/mr-chat/store";
import {
  PrDiffSearch,
  type PrDiffSearchHandle,
} from "@/features/pulls/PrDiffSearch";
import { PrFilesTree } from "@/features/pulls/PrFilesTree";
import { PrFilesPane } from "@/features/pulls/RemotePrViewParts";
import { ReviewNavMetadata } from "@/features/pulls/ReviewNavMetadata";
import { ReviewOpenLocally } from "@/features/pulls/ReviewOpenLocally";
import "@/features/pulls/review-workbench.css";
import type { FileDiff } from "@/lib/git/types";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { installTransport } from "@/lib/transport";

const query = new URLSearchParams(location.search);
const mode = query.get("mode") ?? "mr";
const layout = query.get("layout") ?? "vertical";
const docked = mode === "docked";
const source = "feat/workspace-navigation/resolver-and-package-source-mapping";
const identity = {
  host: "git.example.test",
  repoFullName: "team/project",
  number: 42,
};
const repoPath = "/fixture/project";
const mrUrl = "https://git.example.test/team/project/-/merge_requests/42";
const headSha = "a".repeat(40);
if (docked) {
  useDiffLayoutStore.setState({ mrChatCollapsed: false });
  // The synthetic MR has no saved local sessions; never touch a real store.
  useMrChatStore.setState({ hydrated: true });
}
document.documentElement.dataset.appBrand = "giteverything";
if (query.get("theme") === "dark")
  document.documentElement.classList.add("dark");

installTransport({
  async invoke<T>(command: string): Promise<T> {
    if (command.includes("diagnostic")) return undefined as T;
    throw new Error(`Unexpected fixture command: ${command}`);
  },
});
const client = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
client.setQueryData(settingsKeys.settings, {
  ...DEFAULT_SETTINGS,
  diffFileListCollapsed: false,
});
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
      <div className="gd-desktop-shell flex h-dvh min-h-0 gap-2">
        {/* Size-only rail reservation: the shell fixture checks the real app rail.
            All pane/tree/file controls below are production components. */}
        <div
          aria-hidden
          className="shrink-0"
          style={{ width: layout === "compact" ? 68 : 212 }}
        />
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
      </div>
    </QueryClientProvider>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture mount");
createRoot(root).render(<Fixture />);
