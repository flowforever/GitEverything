import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import "@/App.css";
import "@git-diff-view/react/styles/diff-view.css";
import { DiffContent } from "@/features/diff/DiffSurface";
import {
  setFullFilePreference,
  setWordWrapPreference,
} from "@/features/diff/view-preferences";
import { ViewportQualificationContext } from "@/features/diff/viewport-qualification";
import { createReviewLineWidget } from "@/features/pulls/ReviewComposer";
import { useAvailableActions, useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { MrDocumentDraftScope } from "@/lib/pulls/mr-document-drafts";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { installTransport } from "@/lib/transport";

const parameters = new URLSearchParams(location.search);
const qualify = parameters.get("mode") === "qualified";
const layout = parameters.get("layout") === "split" ? "split" : "unified";
const repoPath = "/held-browser-synthetic";
const oldRev = "a".repeat(40),
  newRev = "b".repeat(40);
const comparisonKey = JSON.stringify({ baseSha: oldRev, headSha: newRev });
const client = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
});
client.setQueryData(settingsKeys.settings, {
  ...DEFAULT_SETTINGS,
  diffViewMode: layout,
});
const nativeCalls: string[] = [];
installTransport({
  async invoke<T>(command: string): Promise<T> {
    nativeCalls.push(command);
    if (command.includes("diagnostic")) return undefined as T;
    throw new Error(
      "Held synthetic qualification: no native or provider transport",
    );
  },
});
setFullFilePreference(true);
setWordWrapPreference(true);
const files = Array.from({ length: 20 }, (_, index) => {
  const path = "src/synthetic-" + index + ".txt";
  const count = index % 5 === 0 ? 5000 : index % 3 === 0 ? 2500 : 160;
  const before = Array.from(
    { length: count },
    (_, i) => `file-${index} line-${i + 1} before\n`,
  );
  if (index === 9)
    before[79] = before[79].trimEnd() + " " + "long".repeat(350) + "\n";
  const after = [...before];
  const at = count > 250 ? 199 : 79;
  after[at] = `file-${index} line-${at + 1} changed\n`;
  let text =
    `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -${at - 2},7 +${at - 2},7 @@\n` +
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
  if (index === 7 || index === 3) {
    for (let i = 1; i < count - 1; i++)
      after[i] = `file-${index} line-${i + 1} dense change\n`;
    text =
      `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,${count} +1,${count} @@\n` +
      " " +
      before[0] +
      before
        .slice(1, -1)
        .map((x) => "-" + x)
        .join("") +
      after
        .slice(1, -1)
        .map((x) => "+" + x)
        .join("") +
      " " +
      before[count - 1];
  }
  return { path, count, at, text, old: before.join(""), next: after.join("") };
});
type Probe = {
  clicks: { id: string; trusted: boolean; time: number; raf?: number }[];
  longTasks: { start: number; duration: number }[];
  nativeCalls: string[];
  reviewPointer: {
    type: string;
    trusted: boolean;
    target: string;
    button: string | null;
    inComposer: boolean;
    x: number;
    y: number;
    scrollTop: number | null;
    time: number;
  }[];
  gotoKeys: {
    trusted: boolean;
    consumed: boolean;
    inDiff: boolean;
    time: number;
  }[];
};
const probe: Probe = {
  clicks: [],
  longTasks: [],
  nativeCalls,
  gotoKeys: [],
  reviewPointer: [],
};
document.addEventListener(
  "keydown",
  (event) => {
    if (!event.ctrlKey || event.key.toLowerCase() !== "g") return;
    const record = {
      trusted: event.isTrusted,
      consumed: false,
      inDiff: !!document.activeElement?.closest("[data-gd-diff-row-focus]"),
      time: performance.now(),
    };
    probe.gotoKeys.push(record);
    setTimeout(() => {
      record.consumed = event.defaultPrevented;
    }, 0);
  },
  true,
);
Object.assign(window, { heldPairProbe: probe });
new PerformanceObserver((list) => {
  for (const entry of list.getEntries())
    probe.longTasks.push({ start: entry.startTime, duration: entry.duration });
}).observe({ type: "longtask", buffered: true });
// Bounded trusted event receipt for the review widget only. Records exact
// hit targets and scroll position, never textarea contents.
for (const type of ["pointerdown", "pointerup", "click"] as const) {
  document.addEventListener(
    type,
    (event) => {
      if (!document.querySelector("[data-diff-line-widget]")) return;
      const target = event.target instanceof Element ? event.target : null;
      const button = target?.closest("button");
      probe.reviewPointer.push({
        type,
        trusted: event.isTrusted,
        target: target?.tagName ?? "",
        button: button?.textContent?.trim() ?? null,
        inComposer: !!target?.closest("[data-diff-line-widget]"),
        x: event.clientX,
        y: event.clientY,
        scrollTop:
          document.querySelector("[data-mr-review-scroller]")?.scrollTop ??
          null,
        time: performance.now(),
      });
      if (probe.reviewPointer.length > 60) probe.reviewPointer.shift();
    },
    true,
  );
}
document.addEventListener(
  "click",
  (event) => {
    const el =
      event.target instanceof Element ? event.target.closest("button") : null;
    if (!el) return;
    const item: { id: string; trusted: boolean; time: number; raf?: number } = {
      id: el.id || el.getAttribute("aria-label") || el.textContent || "",
      trusted: event.isTrusted,
      time: performance.now(),
    };
    probe.clicks.push(item);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        item.raf = performance.now() - item.time;
      }),
    );
  },
  true,
);
document.documentElement.dataset.appBrand = "giteverything";
document.documentElement.dataset.heldMode = qualify ? "qualified" : "vendor";
document.documentElement.dataset.heldLayout = layout;
// Install the same actual application listener under its QueryClient. A
// test-only status marker observes real handler registration; it cannot dispatch.
function HotkeyStatus() {
  useHotkeysListener();
  const available = useAvailableActions();
  return (
    <span hidden data-goto-ready={String(available.has("diff-go-to-line"))} />
  );
}
function Fixture() {
  const [index, setIndex] = useState(0),
    [hits, setHits] = useState(0),
    [held, setHeld] = useState(false);
  const f = files[index];
  const owner = {
    repoPath,
    path: f.path,
    lens: "origin" as const,
    number: 42,
    comparisonKey,
  };
  const widget = createReviewLineWidget(
    {
      ...owner,
      provider: "github",
      fileSection: f.text,
      draftCount: 0,
      canCreateThread: true,
      comparisonHeld: held,
    },
    false,
  );
  return (
    <QueryClientProvider client={client}>
      <HotkeyStatus />
      <MrDocumentDraftScope id="held-browser-document">
        <div
          style={{ height: "100dvh", display: "flex", flexDirection: "column" }}
        >
          <header
            style={{ display: "flex", gap: 8, flexWrap: "wrap", flexShrink: 0 }}
          >
            {files.map((file, i) => (
              <button
                type="button"
                key={file.path}
                id={"file-" + i}
                onClick={() => setIndex(i)}
              >
                {i + 1}
              </button>
            ))}
            <button
              type="button"
              id="toolbar-probe"
              onClick={() => setHits((x) => x + 1)}
            >
              Unrelated action {hits}
            </button>
            <button type="button" id="held" onClick={() => setHeld((x) => !x)}>
              Hold comparison {String(held)}
            </button>
            <span id="active-file" data-count={f.count}>
              {f.path}
            </span>
          </header>
          <ViewportQualificationContext.Provider
            value={
              qualify
                ? {
                    repoPath,
                    path: f.path,
                    oldPath: f.path,
                    oldRevision: oldRev,
                    newRevision: newRev,
                    generation: index + 1,
                    reviewOwner: owner,
                  }
                : null
            }
          >
            <div
              key={f.path}
              style={{
                display: "flex",
                flexDirection: "column",
                flex: 1,
                minHeight: 0,
              }}
            >
              <DiffContent
                filePath={f.path}
                data={{
                  filePath: f.path,
                  text: f.text,
                  isBinary: false,
                  isTruncated: false,
                }}
                isPending={false}
                isError={false}
                repoPath={repoPath}
                anchorCommit={newRev}
                contentRevs={{ oldRev, newRev }}
                fileContent={{
                  old: f.old,
                  new: f.next,
                  versions: {
                    before: { path: f.path, revision: oldRev },
                    after: { path: f.path, revision: newRev },
                  },
                }}
                lineWidget={widget}
              />
            </div>
          </ViewportQualificationContext.Provider>
        </div>
      </MrDocumentDraftScope>
    </QueryClientProvider>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
