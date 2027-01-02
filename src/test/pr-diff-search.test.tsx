import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrDiffSearch } from "@/features/pulls/PrDiffSearch";
import {
  gitPrSnapshotFile,
  gitPrSnapshotFiles,
} from "@/lib/git/api/pr-snapshot";
import { isMac } from "@/lib/hotkeys/binding";
import { useHotkeyAction, useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";

vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
}));
vi.mock("@/lib/git/api/pr-snapshot", () => ({
  gitPrSnapshotFile: vi.fn(),
  gitPrSnapshotFiles: vi.fn(),
}));
const scope = {
  repoPath: "/demo",
  number: 7,
  headSha: "1".repeat(40),
  lens: "origin" as const,
  excluded: new Set(sectionsPaths()),
};
function sectionsPaths() {
  return ["src/first.ts", "src/other.ts", "src/old.ts"];
}
const onTerms = vi.fn();
const onSelect = vi.fn();
const finder = vi.fn();
const globalSearch = vi.fn();
const sections = new Map([
  [
    "src/first.ts",
    "diff --git a/src/first.ts b/src/first.ts\n--- a/src/first.ts\n+++ b/src/first.ts\n@@ -10,2 +20,2 @@\n-old needle\n+new needle\n same needle\n",
  ],
  [
    "src/other.ts",
    "diff --git a/src/other.ts b/src/other.ts\n--- a/src/other.ts\n+++ b/src/other.ts\n@@ -1 +1 @@\n-old\n+needle .*+\n",
  ],
]);
let client: QueryClient;

function Host({
  enabled = true,
  showTrigger = true,
  pending = false,
  failed = false,
  incomplete = false,
  revision = scope.headSha,
} = {}) {
  const host = useRef<HTMLDivElement>(null);
  useHotkeysListener();
  useHotkeyAction("show-in-explorer", finder);
  useHotkeyAction("global-search", globalSearch);
  return (
    <>
      <div ref={host}>new needle</div>
      <div>other pane text</div>
      <PrDiffSearch
        showTrigger={showTrigger}
        selectionHostRef={host}
        key={revision}
        unchangedScope={{ ...scope, headSha: revision }}
        onMinimizedSearchesChange={onTerms}
        sections={sections}
        enabled={enabled}
        pending={pending}
        failed={failed}
        incomplete={incomplete}
        onSelect={onSelect}
        onRetry={() => undefined}
      />
    </>
  );
}
function show(props = {}) {
  return render(
    <QueryClientProvider client={client}>
      <Host {...props} />
    </QueryClientProvider>,
  );
}
async function open() {
  await userEvent
    .setup()
    .keyboard(
      isMac
        ? "{Meta>}{Shift>}f{/Shift}{/Meta}"
        : "{Control>}{Shift>}f{/Shift}{/Control}",
    );
}
beforeEach(() => {
  vi.mocked(loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
  onSelect.mockClear();
  onTerms.mockClear();
  vi.mocked(gitPrSnapshotFiles)
    .mockReset()
    .mockResolvedValue(
      [...sectionsPaths(), "src/unchanged.ts"].map((path) => ({
        path,
        undecodable: false,
      })),
    );
  vi.mocked(gitPrSnapshotFile)
    .mockReset()
    .mockResolvedValue({
      base64: btoa("first\nneedle in source"),
      mime: null,
      tooLarge: false,
      size: 22,
    });
  finder.mockClear();
  globalSearch.mockClear();
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("CSS", { ...globalThis.CSS, escape: (value: string) => value });
});
afterEach(() => {
  client.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("search all MR changes", () => {
  it.each([
    ["new needle", "new needle"],
    ["other pane text", ""],
  ])("seeds only a selection inside Review (%s)", async (text, expected) => {
    show();
    const selected = screen.getByText(text);
    const range = document.createRange();
    range.selectNodeContents(selected);
    document.getSelection()?.addRange(range);
    try {
      await open();
      expect(await screen.findByRole("searchbox")).toHaveValue(expected);
    } finally {
      document.getSelection()?.removeAllRanges();
    }
  });
  it("stays closed until requested", () => {
    show();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("uses the MR shortcut and searches removed, added and context lines across files", async () => {
    show();
    await open();
    const dialog = await screen.findByRole("dialog", {
      name: "Search MR changes",
    });
    const input = within(dialog).getByRole("searchbox", {
      name: "Search MR changes",
    });
    fireEvent.change(input, { target: { value: "NEEDLE" } });
    await screen.findByText("4 matching lines in 2 files");
    expect(finder).not.toHaveBeenCalled();
    expect(globalSearch).not.toHaveBeenCalled();
    fireEvent.click(
      within(dialog).getByRole("button", { name: /src\/first.ts.*Before.*10/ }),
    );
    await waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          path: "src/first.ts",
          side: "old",
          line: 10,
        }),
      ),
    );
  });

  it("retained MR's hidden standalone trigger still opens exact MR results through the real registered keyboard shortcut", async () => {
    show({ showTrigger: false });
    expect(
      screen.queryByRole("button", { name: "Search MR changes" }),
    ).toBeNull();
    await open();
    const dialog = await screen.findByRole("dialog", {
      name: "Search MR changes",
    });
    const input = within(dialog).getByRole("searchbox", {
      name: "Search MR changes",
    });
    await userEvent.type(input, "new needle");
    const result = await within(dialog).findByRole("button", {
      name: /src\/first.ts.*After line 20: new needle/,
    });
    await userEvent.click(result);
    await waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          path: "src/first.ts",
          side: "new",
          line: 20,
        }),
      ),
    );
    expect(finder).not.toHaveBeenCalled();
    expect(globalSearch).not.toHaveBeenCalled();
  });

  it("matches punctuation literally and supports result navigation with the keyboard", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Search MR changes" }));
    const input = screen.getByRole("searchbox", { name: "Search MR changes" });
    fireEvent.change(input, { target: { value: ".*+" } });
    await screen.findByText("1 matching line in 1 file");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    await userEvent.setup().keyboard("{Enter}");
    await waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith(
        expect.objectContaining({ path: "src/other.ts", side: "new", line: 1 }),
      ),
    );
  });

  it("discloses an incomplete diff instead of claiming complete MR coverage", async () => {
    show({ incomplete: true });
    await open();
    expect(await screen.findByText(/Results may be incomplete/)).toBeVisible();
  });

  it("shows loading and failures without claiming no matches", async () => {
    const view = show({ pending: true });
    await open();
    expect(await screen.findByText("Loading MR diffs…")).toBeVisible();
    view.rerender(
      <QueryClientProvider client={client}>
        <Host failed />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("Could not load MR diffs.")).toBeVisible();
  });

  it("does not intercept the shortcut when this MR is inactive", async () => {
    show({ enabled: false });
    await open();
    expect(globalSearch).toHaveBeenCalledOnce();
    expect(finder).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("honors an explicit Explorer binding when this MR is inactive", async () => {
    const custom = {
      ...DEFAULT_SETTINGS,
      hotkeys: {
        ...DEFAULT_SETTINGS.hotkeys,
        "show-in-explorer": "mod+shift+f",
      },
    };
    vi.mocked(loadSettings).mockResolvedValue(custom);
    client.setQueryData(settingsKeys.settings, custom);
    show({ enabled: false });
    await open();
    expect(finder).toHaveBeenCalledOnce();
    expect(globalSearch).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("MR search sessions and exact snapshots", () => {
  it("does not read unchanged files until opted in, then navigates the exact head line", async () => {
    show();
    await open();
    fireEvent.change(await screen.findByRole("searchbox"), {
      target: { value: "needle" },
    });
    await screen.findByText("4 matching lines in 2 files");
    const checkbox = screen.getByRole("checkbox", {
      name: /Include unchanged files/,
    });
    expect(checkbox).not.toBeChecked();
    expect(gitPrSnapshotFiles).not.toHaveBeenCalled();
    fireEvent.click(checkbox);
    await screen.findByText("5 matching lines in 3 files");
    expect(gitPrSnapshotFiles).toHaveBeenCalledWith(
      "/demo",
      7,
      scope.headSha,
      "origin",
    );
    expect(gitPrSnapshotFile).toHaveBeenCalledExactlyOnceWith(
      "/demo",
      scope.headSha,
      "src/unchanged.ts",
      "origin",
    );
    fireEvent.click(
      screen.getByRole("button", { name: /src\/unchanged.ts.*Head line 2/ }),
    );
    await waitFor(() =>
      expect(onSelect).toHaveBeenCalledWith(
        expect.objectContaining({
          path: "src/unchanged.ts",
          source: "unchanged",
          line: 2,
          column: 1,
        }),
      ),
    );
  });
  it("retains multiple minimized terms and scan results, restores independently, and closes only one", async () => {
    vi.stubGlobal("innerWidth", 1300);
    show();
    await open();
    fireEvent.change(await screen.findByRole("searchbox"), {
      target: { value: "needle" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Include unchanged files/ }),
    );
    await screen.findByText("5 matching lines in 3 files");
    fireEvent.scroll(screen.getByLabelText("MR search results"), {
      target: { scrollTop: 42 },
    });
    fireEvent.click(screen.getByRole("button", { name: "Minimize search" }));
    await waitFor(() =>
      expect(onTerms).toHaveBeenLastCalledWith([
        { id: 1, query: "needle", matchCase: false },
      ]),
    );
    await open();
    const fresh = await screen.findByRole("searchbox");
    expect(fresh).toHaveValue("");
    fireEvent.change(fresh, { target: { value: "NEEDLE" } });
    fireEvent.click(screen.getByRole("button", { name: "Match case" }));
    fireEvent.click(screen.getByRole("button", { name: "Minimize search" }));
    await waitFor(() =>
      expect(onTerms).toHaveBeenLastCalledWith([
        { id: 1, query: "needle", matchCase: false },
        { id: 2, query: "NEEDLE", matchCase: true },
      ]),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Restore search: needle" }),
    );
    expect(await screen.findByRole("searchbox")).toHaveValue("needle");
    expect(
      screen.getByRole("checkbox", { name: /Include unchanged files/ }),
    ).toBeChecked();
    await screen.findByText("5 matching lines in 3 files");
    expect(screen.getByLabelText("MR search results").scrollTop).toBe(42);
    expect(gitPrSnapshotFiles).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Minimize search" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Close search: needle" }),
    );
    await waitFor(() =>
      expect(onTerms).toHaveBeenLastCalledWith([
        { id: 2, query: "NEEDLE", matchCase: true },
      ]),
    );
  });
  it("keeps overflowed minimized searches in a height-capped scrollable popup", async () => {
    vi.stubGlobal("innerWidth", 700);
    show();
    for (const query of ["needle", "other", "old"]) {
      await open();
      fireEvent.change(await screen.findByRole("searchbox"), {
        target: { value: query },
      });
      fireEvent.click(screen.getByRole("button", { name: "Minimize search" }));
      await waitFor(() =>
        expect(
          screen.queryByRole("dialog", { name: "Search MR changes" }),
        ).toBeNull(),
      );
    }
    const overflow = screen.getByRole("button", {
      name: "More minimized searches",
    });
    expect(overflow).toHaveTextContent("+3");
    await userEvent.click(overflow);
    const restore = await screen.findByRole("button", {
      name: "Restore search: needle",
    });
    const popup = restore.closest('[data-slot="popover-content"]');
    expect(popup).toHaveClass(
      "max-h-[min(16rem,var(--available-height))]",
      "overflow-y-auto",
      "[&>*]:shrink-0",
    );
    await userEvent.click(restore);
    expect(await screen.findByRole("searchbox")).toHaveValue("needle");
  });
  it("discards a canceled scan when the query changes", async () => {
    let resolve: (blob: Awaited<ReturnType<typeof gitPrSnapshotFile>>) => void =
      () => undefined;
    vi.mocked(gitPrSnapshotFile).mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    show();
    await open();
    const input = await screen.findByRole("searchbox");
    fireEvent.change(input, { target: { value: "needle" } });
    fireEvent.click(
      screen.getByRole("checkbox", { name: /Include unchanged files/ }),
    );
    await waitFor(() => expect(gitPrSnapshotFile).toHaveBeenCalledOnce());
    fireEvent.change(input, { target: { value: "other" } });
    await waitFor(() => expect(gitPrSnapshotFile).toHaveBeenCalledTimes(2));
    resolve({ base64: btoa("needle"), mime: null, size: 6, tooLarge: false });
    await screen.findByText("No matches");
    expect(
      screen.queryByRole("button", { name: /src\/unchanged.ts.*Head line/ }),
    ).toBeNull();
  });
});

it("retiring the exact head cancels old selection and clears minimized results", async () => {
  vi.stubGlobal("innerWidth", 1300);
  const view = show();
  await open();
  fireEvent.change(await screen.findByRole("searchbox"), {
    target: { value: "needle" },
  });
  fireEvent.click(
    screen.getByRole("checkbox", { name: /Include unchanged files/ }),
  );
  await screen.findByText("5 matching lines in 3 files");
  fireEvent.click(
    screen.getByRole("button", { name: /src\/unchanged.ts.*Head line 2/ }),
  );
  const head = "9".repeat(40);
  view.rerender(
    <QueryClientProvider client={client}>
      <Host revision={head} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(onTerms).toHaveBeenLastCalledWith([]));
  expect(
    screen.queryByRole("button", { name: "Restore search: needle" }),
  ).toBeNull();
  await open();
  const input = await screen.findByRole("searchbox");
  expect(input).toHaveValue("");
  expect(
    screen.getByRole("checkbox", { name: /Include unchanged files/ }),
  ).not.toBeChecked();
  fireEvent.change(input, { target: { value: "needle" } });
  fireEvent.click(
    screen.getByRole("checkbox", { name: /Include unchanged files/ }),
  );
  await screen.findByText("5 matching lines in 3 files");
  expect(gitPrSnapshotFile).toHaveBeenLastCalledWith(
    "/demo",
    head,
    "src/unchanged.ts",
    "origin",
  );
  expect(onSelect).not.toHaveBeenCalled();
});
