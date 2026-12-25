import { MagnifyingGlassIcon } from "@phosphor-icons/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import "@/App.css";
import { DetailRailRow } from "@/components/detail-rail";
import { Button } from "@/components/ui/button";
import { DiffContent } from "@/features/diff/DiffSurfaceLazy";
import { PrFilesTree } from "@/features/pulls/PrFilesTree";
import { PrFilesPane } from "@/features/pulls/RemotePrViewParts";
import { ReviewNavMetadata } from "@/features/pulls/ReviewNavMetadata";
import "@/features/pulls/review-workbench.css";
import type { FileDiff } from "@/lib/git/types";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { installTransport } from "@/lib/transport";

const query = new URLSearchParams(location.search);
const mode = query.get("mode") ?? "mr";
const layout = query.get("layout") ?? "vertical";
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
          className="review-workbench review-workbench-panes flex min-h-0 min-w-0 flex-1 flex-col"
          data-fixture
        >
          <nav aria-label="Review sections" className="review-workbench-nav">
            <div className="review-workbench-nav-tabs">
              {["Conversation", "Commits", "Changes", "Review"].map((label) => (
                <Button
                  key={label}
                  variant="ghost"
                  size="xs"
                  data-app-control-shape="segment"
                  className="review-workbench-tab"
                  aria-pressed={label === "Changes"}
                >
                  {label}
                </Button>
              ))}
            </div>
            <Button variant="ghost" size="icon-xs" aria-label="Search">
              <MagnifyingGlassIcon />
            </Button>
            <ReviewNavMetadata
              author="@alex.lee"
              source="feat/workspace-navigation"
              target="master"
            />
          </nav>
          {mode === "mr" ? (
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
        </section>
      </div>
    </QueryClientProvider>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture mount");
createRoot(root).render(<Fixture />);
