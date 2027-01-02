import { DiffFile } from "@git-diff-view/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { DiffGoToLine } from "@/features/diff/DiffGoToLine";
import { captureLineAnchor } from "@/features/diff/diff-rows";
import { QualifiedPairViewport } from "@/features/diff/QualifiedPairViewport";
import { findDiffText } from "@/features/diff/text-search";
import {
  setFullFilePreference,
  setWordWrapPreference,
} from "@/features/diff/view-preferences";
import { ViewportQualificationContext } from "@/features/diff/viewport-qualification";
import { createViewportRowAccess } from "@/features/diff/viewport-row-access";
import { findSharedViewport } from "@/features/diff/viewport-shared-bridge";
import { dispatchAction } from "@/lib/hotkeys/handler-registry";
import { useAvailableActions, useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { stubCanvas } from "./canvas-stub";

const { copyText } = vi.hoisted(() => ({
  copyText: vi.fn(async () => undefined),
}));
vi.mock("@/lib/clipboard", async (original) => ({
  ...(await original<typeof import("@/lib/clipboard")>()),
  copyText,
}));
let DiffContent: typeof import("@/features/diff/DiffSurface").DiffContent;
vi.mock("@/lib/use-container-width", () => ({
  useContainerWidth: () => [() => undefined, 1200],
}));
vi.mock("@/lib/tauri/invoke", () => ({
  invoke: vi
    .fn()
    .mockRejectedValue(new Error("native read not available in fixture")),
}));
const oldRev = "a".repeat(40),
  newRev = "b".repeat(40),
  repoPath = "/fixture",
  path = "src/file.txt";
const n = 1000,
  before = Array.from({ length: n }, (_, i) => `line-${i + 1} before\n`);
const after = [...before];
after[199] = "line-200 needle\n";
after[799] = "line-800 second\n";
function hunk(i: number) {
  return (
    `@@ -${i - 2},7 +${i - 2},7 @@\n` +
    before
      .slice(i - 3, i)
      .map((x) => " " + x)
      .join("") +
    "-" +
    before[i] +
    "+" +
    after[i] +
    before
      .slice(i + 1, i + 4)
      .map((x) => " " + x)
      .join("")
  );
}
const text =
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n` +
  hunk(199) +
  hunk(799);
const versions = {
  before: { path, revision: oldRev },
  after: { path, revision: newRev },
};
const fileContent = { old: before.join(""), new: after.join(""), versions };
const smallText = `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,3 +1,3 @@\n same\n-old\n+new\n end\n`;
const smallContent = {
  old: "same\nold\nend\n",
  new: "same\nnew\nend\n",
  versions,
};
const unequalText =
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -197,7 +197,8 @@\n` +
  before
    .slice(196, 200)
    .map((x) => " " + x)
    .join("") +
  "+inserted line\n" +
  before
    .slice(200, 203)
    .map((x) => " " + x)
    .join("");
const unequalContent = {
  old: before.join(""),
  new:
    before.slice(0, 200).join("") +
    "inserted line\n" +
    before.slice(200).join(""),
  versions,
};
const largeTail = Array.from(
  { length: 4000 },
  (_, i) => `line-${i + 1001} before\n`,
).join("");
const largeContent = {
  old: fileContent.old + largeTail,
  new: fileContent.new + largeTail,
  versions,
};
function HotkeyProbe() {
  useHotkeysListener();
  const active = useAvailableActions();
  return (
    <span hidden data-goto-ready={String(active.has("diff-go-to-line"))} />
  );
}
const qualification = {
  repoPath,
  path,
  oldPath: path,
  oldRevision: oldRev,
  newRevision: newRev,
  generation: 1,
};
let query: QueryClient;
function Fixture({
  qualify = true,
  foreign = false,
  comments = false,
  deleted = false,
  unequal = false,
  small = false,
  large = false,
  realHotkeys = false,
}: {
  qualify?: boolean;
  foreign?: boolean;
  comments?: boolean;
  deleted?: boolean;
  unequal?: boolean;
  small?: boolean;
  large?: boolean;
  realHotkeys?: boolean;
}) {
  return (
    <QueryClientProvider client={query}>
      {realHotkeys && <HotkeyProbe />}
      <ViewportQualificationContext.Provider
        value={
          qualify
            ? foreign
              ? { ...qualification, newRevision: "c".repeat(40) }
              : qualification
            : null
        }
      >
        <div style={{ height: 500, display: "flex", flexDirection: "column" }}>
          <DiffContent
            filePath={path}
            data={{
              filePath: path,
              text: deleted
                ? `diff --git a/${path} b/${path}\ndeleted file mode 100644\n--- a/${path}\n+++ /dev/null\n@@ -1 +0,0 @@\n-only removed\n`
                : unequal
                  ? unequalText
                  : small
                    ? smallText
                    : text,
              isBinary: false,
              isTruncated: false,
            }}
            isPending={false}
            isError={false}
            repoPath={repoPath}
            anchorCommit={newRev}
            contentRevs={{ oldRev, newRev }}
            fileContent={
              deleted
                ? {
                    old: "only removed\n",
                    new: null,
                    versions: { before: versions.before, after: null },
                  }
                : unequal
                  ? unequalContent
                  : small
                    ? smallContent
                    : large
                      ? largeContent
                      : fileContent
            }
            lineAnchors={
              comments
                ? [
                    {
                      side: "new",
                      line: small ? 2 : 200,
                      render: () => <div>existing discussion</div>,
                    },
                  ]
                : undefined
            }
          />
          <button type="button">After viewer</button>
        </div>
      </ViewportQualificationContext.Provider>
    </QueryClientProvider>
  );
}
beforeAll(async () => {
  stubCanvas();
  ({ DiffContent } = await import("@/features/diff/DiffSurface"));
}, 30000);
beforeEach(() => {
  stubCanvas();
  query = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  query.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    diffViewMode: "unified",
  });
  setFullFilePreference(true);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      const height = this.matches("tr") ? 20 : 500;
      const scroll = this.closest("[data-mr-review-scroller]");
      const top = this.matches("tr")
        ? Number(
            this.style.transform.match(/translateY\(([-\d.]+)px\)/)?.[1] ?? 0,
          ) - (scroll?.scrollTop ?? 0)
        : this.matches(".ge-qualified-pair")
          ? -(scroll?.scrollTop ?? 0)
          : 0;
      return {
        x: 0,
        y: top,
        top,
        left: 0,
        right: 1200,
        bottom: top + height,
        width: 1200,
        height,
        toJSON: () => ({}),
      };
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.matches("tr") ? 20 : 500;
    },
  );
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(500);
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      return this.matches("[data-mr-review-scroller]")
        ? Number.parseFloat(
            this.querySelector<HTMLElement>(".ge-qualified-pair table")?.style
              .height ?? "20000",
          )
        : 500;
    },
  );
  HTMLElement.prototype.scrollTo = function (options) {
    if (typeof options === "object" && options.top !== undefined) {
      this.scrollTop = options.top;
      this.dispatchEvent(new Event("scroll"));
    }
  };
});
afterEach(() => {
  query.clear();
  vi.restoreAllMocks();
  stubCanvas();
  setFullFilePreference(false);
  setWordWrapPreference(false);
});
it("uses actual shared DiffContent, Find, change and Goto commands only inside exact qualification", async () => {
  const ui = render(<Fixture />);
  const host = await waitFor(() => {
    const e = ui.container.querySelector<HTMLElement>(
      "[data-qualified-pair-viewport]",
    );
    expect(e?.querySelector("tr[data-line]")).toBeTruthy();
    return e!;
  });
  const viewport = findSharedViewport(host)!;
  expect(viewport.model.rows.length).toBe(1002);
  expect(host.querySelectorAll("tr[data-line]").length).toBeLessThan(100);
  const columns = ui.container.querySelector<HTMLElement>(
    "[data-gd-diff-row-focus]",
  )!;
  const matches = findDiffText(columns, "line-800 second", true);
  expect(matches.matches).toHaveLength(1);
  expect(host.textContent).not.toContain("line-800 second");
  await act(async () => {
    columns.focus();
  });
  await act(async () => {
    expect(dispatchAction("find-in-diff")).toBe(true);
  });
  fireEvent.change(
    await screen.findByRole("searchbox", { name: "Find in diff" }),
    { target: { value: "line-800 second" } },
  );
  await waitFor(() =>
    expect(host.querySelector("[data-find-current]")?.textContent).toBeTruthy(),
  );
  expect(
    Array.from(host.querySelectorAll("[data-find-current]"))
      .map((x) => x.textContent)
      .join(""),
  ).toBe("line-800 second");
  expect(screen.getByText("1 of 1")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Close diff search" }));
  expect(screen.getByRole("button", { name: "Next change" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Next change" }));
  await waitFor(() => expect(viewport.marked()?.line.line).toBe(200));
  fireEvent.click(screen.getByRole("button", { name: "Next change" }));
  await waitFor(() => expect(viewport.marked()?.line.line).toBe(800));
  fireEvent.click(screen.getByRole("button", { name: "Previous change" }));
  await waitFor(() => expect(viewport.marked()?.line.line).toBe(200));
  columns.focus();
  await act(async () => {
    expect(dispatchAction("diff-go-to-line")).toBe(true);
  });
  const input = await screen.findByRole("textbox", { name: "Line number" });
  fireEvent.change(input, { target: { value: "1000" } });
  fireEvent.click(screen.getByRole("button", { name: "Go to line" }));
  await waitFor(() => expect(viewport.marked()?.line.line).toBe(1000));
  expect(viewport.marked()?.line.side).toBe("new");
  expect(
    screen.queryByRole("toolbar", { name: "Viewport navigation" }),
  ).toBeNull();
});
it("keeps vendor renderer in default, foreign identity, comments and one-sided cases", async () => {
  const ui = render(<Fixture qualify={false} small />);
  await waitFor(() =>
    expect(ui.container.querySelector("tr.diff-line")).toBeTruthy(),
  );
  expect(
    ui.container.querySelector("[data-qualified-pair-viewport]"),
  ).toBeNull();
  ui.rerender(<Fixture foreign small />);
  await waitFor(() =>
    expect(ui.container.querySelector("tr.diff-line")).toBeTruthy(),
  );
  expect(
    ui.container.querySelector("[data-qualified-pair-viewport]"),
  ).toBeNull();
  ui.rerender(<Fixture comments small />);
  await waitFor(() =>
    expect(screen.getByText("existing discussion")).toBeTruthy(),
  );
  expect(
    ui.container.querySelector("[data-qualified-pair-viewport]"),
  ).toBeNull();
  ui.rerender(<Fixture deleted small />);
  await waitFor(() =>
    expect(ui.container.textContent).toContain("only removed"),
  );
  expect(
    ui.container.querySelector("[data-qualified-pair-viewport]"),
  ).toBeNull();
});

it("qualifies unequal wrapped split with exact before/after Goto focus and existing single-side fallback", async () => {
  query.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    diffViewMode: "split",
  });
  setWordWrapPreference(true);
  const ui = render(<Fixture unequal />);
  const host = await waitFor(() => {
    const h = ui.container.querySelector<HTMLElement>(
      "[data-qualified-pair-viewport]",
    );
    expect(h?.querySelector("tr[data-line]")).toBeTruthy();
    return h!;
  });
  const access = findSharedViewport(host)!;
  expect(access.model.layout).toBe("split");
  expect(access.model.resolve("old", 1000)?.line.raw).toBe(
    "line-1000 before\n",
  );
  expect(access.model.resolve("new", 1001)?.line.raw).toBe(
    "line-1000 before\n",
  );
  const columns = ui.container.querySelector<HTMLElement>(
    "[data-gd-diff-row-focus]",
  )!;
  async function go(side: "Before" | "After", line: number) {
    await act(async () => {
      columns.focus();
    });
    await act(async () => {
      expect(dispatchAction("diff-go-to-line")).toBe(true);
    });
    fireEvent.click(await screen.findByRole("radio", { name: side }));
    fireEvent.change(screen.getByRole("textbox", { name: "Line number" }), {
      target: { value: String(line) },
    });
    fireEvent.click(screen.getByRole("button", { name: "Go to line" }));
    await waitFor(() =>
      expect(document.activeElement).toHaveAttribute(
        "aria-label",
        expect.stringContaining(`${side} line ${line}, comparison row `),
      ),
    );
  }
  await go("Before", 900);
  expect(access.marked()?.line.side).toBe("old");
  expect(access.marked()?.line.row).toBe(900);
  await go("After", 1001);
  expect(access.marked()?.line.side).toBe("new");
  expect(access.marked()?.line.row).toBe(1000);
  const focus = document.activeElement;
  const scroller = host.closest<HTMLElement>("[data-mr-review-scroller]")!;
  scroller.scrollTop = 0;
  fireEvent.scroll(scroller);
  await waitFor(() =>
    expect(host.querySelector("tr[aria-rowindex='1']")).toBeTruthy(),
  );
  expect(document.activeElement).toBe(focus);
  expect(host.contains(focus)).toBe(true);
  const indices = Array.from(host.querySelectorAll("tr[aria-rowindex]")).map(
    (r) => Number(r.getAttribute("aria-rowindex")),
  );
  expect(indices).toEqual([...new Set(indices)].sort((a, b) => a - b));
  expect(indices.at(-1)).toBe(1001);
  const user = userEvent.setup();
  await user.tab();
  expect(document.activeElement).not.toBe(focus);
  expect(document.activeElement?.closest("tr[data-viewport-row]")).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: "Expand before version" }),
  );
  await waitFor(() =>
    expect(
      ui.container.querySelector("[data-qualified-pair-viewport]"),
    ).toBeNull(),
  );
  expect(ui.container.querySelector(".gd-diff-columns")).toHaveAttribute(
    "data-ge-expanded",
    "old",
  );
  fireEvent.click(screen.getByRole("button", { name: "Restore split view" }));
  await waitFor(() =>
    expect(
      ui.container.querySelector(
        "[data-qualified-pair-viewport] tr[data-line]",
      ),
    ).toBeTruthy(),
  );
  const liveScroller = ui.container.querySelector<HTMLElement>(
    "[data-mr-review-scroller]",
  )!;
  liveScroller.scrollTop = 10000;
  fireEvent.scroll(liveScroller);
  await act(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(undefined)),
      ),
    );
  });
  const anchor = captureLineAnchor(liveScroller);
  expect(anchor?.new).toBeGreaterThan(100);
  await act(async () => {
    query.setQueryData(settingsKeys.settings, {
      ...DEFAULT_SETTINGS,
      diffViewMode: "unified",
    });
  });
  await waitFor(() =>
    expect(findSharedViewport(liveScroller)?.model.layout).toBe("unified"),
  );
  await waitFor(() =>
    expect(captureLineAnchor(liveScroller)?.new).toBe(anchor?.new),
  );
});

it("retains existing non-wrapped split horizontal wrappers under held qualification", async () => {
  query.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    diffViewMode: "split",
  });
  setWordWrapPreference(true);
  const ui = render(<Fixture qualify small />);
  await waitFor(() =>
    expect(
      ui.container.querySelector("[data-qualified-pair-viewport]"),
    ).toBeTruthy(),
  );
  await act(async () => setWordWrapPreference(false));
  await waitFor(() =>
    expect(ui.container.querySelector(".old-diff-table-wrapper")).toBeTruthy(),
  );
  expect(
    ui.container.querySelector("[data-qualified-pair-viewport]"),
  ).toBeNull();
  const old = ui.container.querySelector<HTMLElement>(
    ".old-diff-table-wrapper",
  )!;
  const next = ui.container.querySelector<HTMLElement>(
    ".new-diff-table-wrapper",
  )!;
  expect(old).not.toBe(next);
  expect(next).toBeTruthy();
  old.scrollLeft = 123;
  fireEvent.scroll(old);
  expect(next.scrollLeft).toBe(123);
  // Real vendor-produced text nodes, and the unchanged shared split copy owner.
  const tokens = [...old.querySelectorAll("[data-template]")].flatMap(
    (template) => {
      const walker = document.createTreeWalker(template, NodeFilter.SHOW_TEXT);
      const found: Node[] = [];
      while (walker.nextNode())
        if (walker.currentNode.textContent?.length)
          found.push(walker.currentNode);
      return found;
    },
  );
  const first = tokens.find((node) => node.textContent === "same")!;
  const last = tokens.find((node) => node.textContent === "end")!;
  expect(first).toBeTruthy();
  expect(last).toBeTruthy();
  copyText.mockClear();
  document
    .getSelection()
    ?.setBaseAndExtent(first, 0, last, last.textContent!.length);
  document.dispatchEvent(new Event("selectionchange"));
  const event = new Event("copy", { bubbles: true, cancelable: true });
  old.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(copyText).toHaveBeenCalledWith("same\nold\nend");
  document.getSelection()?.removeAllRanges();
});

it("lands and retains exact second split Goto focus at physical 5000 through the real keyboard listener", async () => {
  query.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    diffViewMode: "split",
  });
  setWordWrapPreference(true);
  const ui = render(<Fixture large realHotkeys />);
  const host = await waitFor(() => {
    const h = ui.container.querySelector<HTMLElement>(
      "[data-qualified-pair-viewport]",
    );
    expect(h?.querySelector("tr[data-line]")).toBeTruthy();
    return h!;
  });
  const access = findSharedViewport(host)!;
  expect(access.model.rows).toHaveLength(5000);
  const columns = ui.container.querySelector<HTMLElement>(
    "[data-gd-diff-row-focus]",
  )!;
  async function go(side: "Before" | "After", line: number) {
    await act(async () => columns.focus());
    await waitFor(() =>
      expect(ui.container.querySelector("[data-goto-ready]")).toHaveAttribute(
        "data-goto-ready",
        "true",
      ),
    );
    fireEvent.keyDown(columns, { key: "g", code: "KeyG", ctrlKey: true });
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("radio", { name: side }));
    fireEvent.change(
      within(dialog).getByRole("textbox", { name: "Line number" }),
      { target: { value: String(line) } },
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Go to line" }));
    const expectedLabel = `${side} line ${line}, comparison row ${line} of 5000`;
    const row = await waitFor(() => {
      const active = document.activeElement;
      expect(active).toHaveAttribute("aria-label", expectedLabel);
      expect(active).toHaveAttribute("aria-rowindex", String(line));
      expect(active).toHaveAttribute("data-viewport-row", String(line - 1));
      expect(
        active?.querySelector(
          `td[data-side="${side === "Before" ? "old" : "new"}"] span[data-line-num="${line}"]`,
        ),
      ).toBeTruthy();
      return active;
    });
    await act(async () => {
      await new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve(undefined)),
        ),
      );
    });
    expect(document.activeElement).toBe(row);
    expect(access.marked()?.line.line).toBe(line);
    expect(access.marked()?.line.side).toBe(side === "Before" ? "old" : "new");
  }
  await go("Before", 4900);
  await go("After", 5000);
  expect(
    document.activeElement?.querySelector(".diff-line-new-content")
      ?.textContent,
  ).toBe("line-5000 before");
});

function delayRealGotoClose() {
  // jsdom has no actual CSS animations. Use the same Web Animations API
  // consumed by the installed Base UI modal; release explicitly rather than
  // simulating or manually overriding its focus restoration.
  let finish!: () => void;
  const animation = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const delayed = {
    finished: animation,
    effect: { getTiming: () => ({ duration: 160, iterations: 1 }) },
  } as unknown as Animation;
  vi.spyOn(Element.prototype, "getAnimations").mockImplementation(function (
    this: Element,
  ) {
    return this.getAttribute("role") === "dialog" &&
      this.hasAttribute("data-closed")
      ? [delayed]
      : [];
  });
  return finish;
}

it("retains an exact held continuous outer offset when a second real viewport attaches", async () => {
  const neighborPath = "src/neighbor.txt";
  function modelFor(filePath: string, source: typeof largeContent) {
    const patch = text.replaceAll(path, filePath);
    const file = DiffFile.createInstance({
      oldFile: { fileName: filePath, fileLang: "text", content: source.old },
      newFile: { fileName: filePath, fileLang: "text", content: source.new },
      hunks: [patch],
    });
    file.initRaw();
    file.initSyntax();
    file.buildSplitDiffLines();
    file.buildUnifiedDiffLines();
    file.onAllExpand("split");
    file.onAllExpand("unified");
    return createViewportRowAccess({
      file,
      patch,
      oldSource: source.old,
      newSource: source.new,
      scope: {
        comparison: repoPath,
        path: filePath,
        generation: 1,
        oldRevision: oldRev,
        newRevision: newRev,
      },
      layout: "unified",
      wrap: true,
      full: true,
    });
  }
  const first = modelFor(path, largeContent);
  const second = modelFor(neighborPath, fileContent);
  function Flow({ neighbor }: { neighbor: boolean }) {
    const outer = useRef<HTMLDivElement>(null);
    const active = useRef<HTMLDivElement>(null);
    return (
      <div
        ref={outer}
        data-mr-review-flow
        data-mr-review-scroller
        style={{ height: 500, overflow: "auto" }}
      >
        <HotkeyProbe />
        <section data-review-flow-path={path} data-flow-current="true">
          <div ref={active} data-gd-diff-row-focus tabIndex={0}>
            <DiffGoToLine contentRef={active} identity={path} />
            <QualifiedPairViewport
              model={first}
              scrollerRef={outer}
              dark={false}
            />
          </div>
        </section>
        <section data-review-flow-path={neighborPath} data-flow-current="false">
          {neighbor && (
            <QualifiedPairViewport
              model={second}
              scrollerRef={outer}
              dark={false}
            />
          )}
        </section>
      </div>
    );
  }
  const ui = render(
    <QueryClientProvider client={query}>
      <Flow neighbor={false} />
    </QueryClientProvider>,
  );
  const flow = ui.container.querySelector<HTMLElement>(
    "[data-mr-review-flow]",
  )!;
  const card = flow.querySelector<HTMLElement>('[data-flow-current="true"]')!;
  const host = await waitFor(() => {
    const el = card.querySelector<HTMLElement>(
      "[data-qualified-pair-viewport]",
    );
    expect(el?.querySelector("tr[data-line]")).toBeTruthy();
    return el!;
  });
  const access = findSharedViewport(host)!;
  const columns = card.querySelector<HTMLElement>("[data-gd-diff-row-focus]")!;
  const finish = delayRealGotoClose();
  await act(async () => columns.focus());
  await waitFor(() =>
    expect(ui.container.querySelector("[data-goto-ready]")).toHaveAttribute(
      "data-goto-ready",
      "true",
    ),
  );
  fireEvent.keyDown(columns, { key: "g", code: "KeyG", ctrlKey: true });
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(
    within(dialog).getByRole("textbox", { name: "Line number" }),
    { target: { value: "5000" } },
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "Go to line" }));
  await act(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(undefined)),
      ),
    );
  });
  expect(dialog.isConnected).toBe(true);
  await act(async () => finish());
  await waitFor(() => expect(dialog.isConnected).toBe(false));
  await waitFor(() => {
    expect(flow.scrollTop).toBeGreaterThan(98000);
    expect(access.marked()?.line.line).toBe(5000);
    const marked = host.querySelector("tr[data-source-focus-side]");
    expect(marked).toBeTruthy();
    expect(document.activeElement).toBe(marked);
  });
  const offset = flow.scrollTop;
  const writes: number[] = [];
  let actual = offset;
  Object.defineProperty(flow, "scrollTop", {
    configurable: true,
    get: () => actual,
    set: (next: number) => {
      writes.push(next);
      actual = next;
    },
  });
  ui.rerender(
    <QueryClientProvider client={query}>
      <Flow neighbor />
    </QueryClientProvider>,
  );
  await waitFor(() => {
    expect(
      flow.querySelector(
        '[data-flow-current="false"] [data-qualified-pair-viewport]',
      ),
    ).toBeTruthy();
  });
  await act(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(undefined)),
      ),
    );
  });
  expect(flow.scrollTop).toBe(offset);
  expect(writes).not.toContain(0);
  expect(findSharedViewport(card)?.model === access.model).toBe(true);
  expect(access.marked()?.line.line).toBe(5000);
  expect(document.activeElement).toBe(
    host.querySelector("tr[data-source-focus-side]"),
  );
  expect(findSharedViewport(flow)?.model === access.model).toBe(true);
});

it("retains the exact Goto row focus after the real modal closing animation and final focus restore", async () => {
  const ui = render(<Fixture large realHotkeys />);
  const host = await waitFor(() => {
    const h = ui.container.querySelector<HTMLElement>(
      "[data-qualified-pair-viewport]",
    );
    expect(h?.querySelector("tr[data-line]")).toBeTruthy();
    return h!;
  });
  const access = findSharedViewport(host)!;
  const columns = ui.container.querySelector<HTMLElement>(
    "[data-gd-diff-row-focus]",
  )!;
  const finish = delayRealGotoClose();
  await act(async () => columns.focus());
  await waitFor(() =>
    expect(ui.container.querySelector("[data-goto-ready]")).toHaveAttribute(
      "data-goto-ready",
      "true",
    ),
  );
  fireEvent.keyDown(columns, { key: "g", code: "KeyG", ctrlKey: true });
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(
    within(dialog).getByRole("textbox", { name: "Line number" }),
    { target: { value: "4900" } },
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "Go to line" }));
  await act(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve(undefined)),
        ),
      ),
    );
  });
  expect(dialog.isConnected).toBe(true);
  await act(async () => finish());
  await waitFor(() => expect(dialog.isConnected).toBe(false));
  await waitFor(() => {
    expect(document.activeElement).toHaveAttribute(
      "aria-label",
      expect.stringContaining("After line 4900, comparison row "),
    );
    expect(access.marked()?.line.line).toBe(4900);
  });
  const focus = document.activeElement;
  await act(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(undefined)),
      ),
    );
  });
  expect(document.activeElement).toBe(focus);
});

it("does not land a delayed Goto receipt after the current comparison loses qualification", async () => {
  const ui = render(<Fixture large realHotkeys />);
  const host = await waitFor(() => {
    const h = ui.container.querySelector<HTMLElement>(
      "[data-qualified-pair-viewport]",
    );
    expect(h?.querySelector("tr[data-line]")).toBeTruthy();
    return h!;
  });
  const access = findSharedViewport(host)!;
  const columns = ui.container.querySelector<HTMLElement>(
    "[data-gd-diff-row-focus]",
  )!;
  const finish = delayRealGotoClose();
  await act(async () => columns.focus());
  await waitFor(() =>
    expect(ui.container.querySelector("[data-goto-ready]")).toHaveAttribute(
      "data-goto-ready",
      "true",
    ),
  );
  fireEvent.keyDown(columns, { key: "g", code: "KeyG", ctrlKey: true });
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(
    within(dialog).getByRole("textbox", { name: "Line number" }),
    { target: { value: "4900" } },
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "Go to line" }));
  await act(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(undefined)),
      ),
    );
  });
  expect(dialog.isConnected).toBe(true);
  ui.rerender(<Fixture large realHotkeys foreign />);
  await waitFor(() => expect(host.isConnected).toBe(false));
  await act(async () => finish());
  await waitFor(() => expect(dialog.isConnected).toBe(false));
  const outside = screen.getByRole("button", { name: "After viewer" });
  await userEvent.click(outside);
  await act(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(undefined)),
      ),
    );
  });
  expect(access.marked()).toBeNull();
  expect(findSharedViewport(ui.container)).toBeUndefined();
  expect(document.activeElement).toBe(outside);
});

it("does not override a newer user interaction while an exact Goto popup is still closing", async () => {
  const ui = render(<Fixture large realHotkeys />);
  const host = await waitFor(() => {
    const h = ui.container.querySelector<HTMLElement>(
      "[data-qualified-pair-viewport]",
    );
    expect(h?.querySelector("tr[data-line]")).toBeTruthy();
    return h!;
  });
  const access = findSharedViewport(host)!;
  const columns = ui.container.querySelector<HTMLElement>(
    "[data-gd-diff-row-focus]",
  )!;
  const finish = delayRealGotoClose();
  await act(async () => columns.focus());
  await waitFor(() =>
    expect(ui.container.querySelector("[data-goto-ready]")).toHaveAttribute(
      "data-goto-ready",
      "true",
    ),
  );
  fireEvent.keyDown(columns, { key: "g", code: "KeyG", ctrlKey: true });
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(
    within(dialog).getByRole("textbox", { name: "Line number" }),
    { target: { value: "4900" } },
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "Go to line" }));
  await act(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(undefined)),
      ),
    );
  });
  expect(dialog.isConnected).toBe(true);
  // The application's shared intent epoch is what an explicit newer
  // navigation increments. Retain the same exact model to isolate that fence.
  useUiStore.getState().noteUserInteraction();
  await act(async () => finish());
  await waitFor(() => expect(dialog.isConnected).toBe(false));
  const outside = screen.getByRole("button", { name: "After viewer" });
  await userEvent.click(outside);
  await act(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => resolve(undefined)),
      ),
    );
  });
  expect(findSharedViewport(host)?.model === access.model).toBe(true);
  expect(access.marked()).toBeNull();
  expect(document.activeElement).toBe(outside);
});
