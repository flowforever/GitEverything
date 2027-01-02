import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  HeldMrPairPermitContext,
  heldMrPairReceipt,
} from "@/features/diff/held-mr-pair-qualification";
import {
  setFullFilePreference,
  setWordWrapPreference,
} from "@/features/diff/view-preferences";
import { findSharedViewport } from "@/features/diff/viewport-shared-bridge";
import { PrFullFileDiff } from "@/features/pulls/PrFullFileDiff";
import { PrFilesPane } from "@/features/pulls/RemotePrViewParts";
import { ReviewComparisonContext } from "@/features/pulls/review-comparison-context";
import { gitObjectsPresent } from "@/lib/git/api";
import {
  gitPrSnapshotComparison,
  gitPrSnapshotFiles,
} from "@/lib/git/api/pr-snapshot";
import { prSnapshotFilesOptions } from "@/lib/git/queries/pr-snapshot";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { stubCanvas } from "./canvas-stub";

vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  gitObjectsPresent: vi.fn(),
}));
vi.mock("@/lib/git/api/pr-snapshot", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api/pr-snapshot")>()),
  gitPrSnapshotFiles: vi.fn(),
  gitPrSnapshotComparison: vi.fn(),
}));

const REPO = "/repo";
const HEAD = "abcdef0123".repeat(4);
const BASE = "fedcba9876".repeat(4);
const PATH = "src/app/lang/directoryIntegration/index-en_US.ts";
const comparison = vi.mocked(gitPrSnapshotComparison);
const snapshot = vi.mocked(gitPrSnapshotFiles);
const clients: QueryClient[] = [];
// jsdom has no layout; the virtual source editor measures rendered text.
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList;
Range.prototype.getBoundingClientRect ??= () => new DOMRect();
beforeAll(stubCanvas);
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(gitObjectsPresent).mockResolvedValue(false);
  snapshot.mockResolvedValue([{ path: PATH, undecodable: false }]);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    bottom: 800,
    right: 1200,
    width: 1200,
    height: 800,
    toJSON: () => ({}),
  });
});
afterEach(() => {
  for (const client of clients.splice(0)) client.clear();
  vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockRestore();
});

function pair(text: string) {
  const data = {
    base64: btoa(text),
    mime: null,
    tooLarge: false,
    size: text.length,
  };
  return {
    baseSha: BASE,
    headSha: HEAD,
    oldPath: PATH,
    newPath: PATH,
    before: data,
    after: data,
    patch: "",
  };
}

function client(mode: "split" | "unified" = "unified") {
  const value = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(value);
  value.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    diffViewMode: mode,
  });
  return value;
}

function mountComparison(mode: "split" | "unified" = "unified") {
  const reportRead = vi.fn();
  render(
    <QueryClientProvider client={client(mode)}>
      <PrFullFileDiff
        repoPath={REPO}
        number={7}
        headSha={HEAD}
        path={PATH}
        lens="origin"
        reportRead={reportRead}
      />
    </QueryClientProvider>,
  );
  return reportRead;
}

describe("full file comparison loading and identical versions", () => {
  it.each(["added", "deleted"] as const)(
    "renders a highlighted TypeScript %s file with an absent opposite side",
    async (change) => {
      const text =
        'export const localeTitle = "Directory integration";\nexport const enabled = true;\n';
      const data = pair(text);
      comparison.mockResolvedValueOnce({
        ...data,
        oldPath: change === "added" ? null : PATH,
        newPath: change === "deleted" ? null : PATH,
        before: change === "added" ? null : data.before,
        after: change === "deleted" ? null : data.after,
        patch: null,
      });
      mountComparison("split");
      // A fresh worker loads the lazy renderer before this group can mount.
      const rendered = await screen.findByRole(
        "group",
        { name: `Diff of ${PATH}` },
        { timeout: 5_000 },
      );

      await waitFor(() =>
        expect(rendered).toHaveTextContent("Directory integration"),
      );

      expect(rendered).toHaveTextContent("enabled");
      const operator = change === "added" ? "+" : "-";
      const opposite = change === "added" ? "-" : "+";
      expect(
        rendered.querySelectorAll(`[data-operator="${operator}"]`),
      ).toHaveLength(2);
      expect(
        rendered.querySelector(`[data-operator="${opposite}"]`),
      ).toBeNull();
      expect(comparison).toHaveBeenCalledExactlyOnceWith(
        REPO,
        7,
        HEAD,
        PATH,
        "origin",
      );
    },
  );

  it.each(["unified", "split"] as const)(
    "renders both complete identical nonempty versions with an empty native patch in %s",
    async (mode) => {
      comparison.mockResolvedValueOnce(
        pair('export default {\n  title: "Directory integration",\n};\n'),
      );
      mountComparison(mode);
      const rendered = await screen.findByRole("group", {
        name: `Diff of ${PATH}`,
      });

      await waitFor(() =>
        expect(rendered).toHaveTextContent("Directory integration"),
      );

      expect(rendered.querySelectorAll("tr[data-line]").length).toBeGreaterThan(
        0,
      );
      expect(
        rendered.querySelector('[data-operator="+"], [data-operator="-"]'),
      ).toBeNull();
      expect(rendered.querySelector("td.diff-line-old-content") !== null).toBe(
        mode === "split",
      );
      expect(rendered.querySelector("[data-unchanged-split]") !== null).toBe(
        mode === "split",
      );
      expect(
        screen.queryByRole("separator", {
          name: "Resize old and new diff panes",
        }),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("No changes to show")).toBeNull();
    },
  );

  it("keeps the resize divider for files with real changes in Split Full file", async () => {
    comparison.mockResolvedValueOnce({
      ...pair("export const value = 1;\n"),
      after: pair("export const value = 2;\n").after,
      patch: [
        `diff --git a/${PATH} b/${PATH}`,
        `--- a/${PATH}`,
        `+++ b/${PATH}`,
        "@@ -1 +1 @@",
        "-export const value = 1;",
        "+export const value = 2;",
        "",
      ].join("\n"),
    });
    mountComparison("split");
    const rendered = await screen.findByRole("group", {
      name: `Diff of ${PATH}`,
    });
    expect(rendered.querySelector("[data-unchanged-split]")).toBeNull();
    expect(
      screen.getByRole("separator", { name: "Resize old and new diff panes" }),
    ).toBeInTheDocument();
  });

  it("renders the last line of a locale-sized identical file beyond the preview cap", async () => {
    const text = `export default {\n${Array.from({ length: 450 }, (_, index) => `  "entry-${index}": "Directory integration ${index}",`).join("\n")}\n};\n`;
    comparison.mockResolvedValueOnce(pair(text));
    mountComparison("split");
    const rendered = await screen.findByRole("group", {
      name: `Diff of ${PATH}`,
    });

    await waitFor(() =>
      expect(rendered).toHaveTextContent("Directory integration 449"),
    );

    expect(rendered).toHaveTextContent("Directory integration 0");
    expect(screen.queryByRole("button", { name: "Show full diff" })).toBeNull();
  });

  it("opens either pinned source for a +1/-1 patch over the full comparison row budget", async () => {
    const rest = Array.from(
      { length: 5_100 },
      (_, index) => `label-${index}`,
    ).join("\n");
    const old = pair(`before-marker\n${rest}`);
    const next = pair(`after-marker\n${rest}`);
    comparison.mockResolvedValueOnce({
      ...next,
      before: old.before,
      patch: `diff --git a/${PATH} b/${PATH}\n--- a/${PATH}\n+++ b/${PATH}\n@@ -1 +1 @@\n-before-marker\n+after-marker\n`,
    });
    mountComparison();

    expect(
      await screen.findByText(
        "Full comparison is too large. Showing one version at a time.",
      ),
    ).toBeVisible();
    const source = await screen.findByRole("textbox", {
      name: `Source of ${PATH}`,
    });
    expect(source).toHaveTextContent("after-marker");
    expect(screen.queryByRole("group", { name: `Diff of ${PATH}` })).toBeNull();

    await userEvent.click(
      screen.getByRole("button", { name: "Before source" }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole("textbox", { name: `Source of ${PATH}` }),
      ).toHaveTextContent("before-marker"),
    );
    expect(
      screen.getByRole("button", { name: "Before source" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(comparison).toHaveBeenCalledOnce();
  });

  it("shows native pair loading explicitly with one filename until both versions arrive", async () => {
    let resolvePair!: (value: ReturnType<typeof pair>) => void;
    comparison.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePair = resolve;
        }),
    );
    const reportRead = mountComparison();
    const region = screen.getByRole("region", {
      name: `Full comparison of ${PATH}`,
    });

    expect(
      await within(region).findByText("Loading both file versions…"),
    ).toBeVisible();
    expect(within(region).getAllByText(/index-en_US\.ts$/)).toHaveLength(1);
    expect(reportRead).toHaveBeenLastCalledWith({
      placeholder: false,
      loading: true,
    });
    await act(async () => resolvePair(pair("ready text\n")));
    await waitFor(() => expect(region).toHaveTextContent("ready text"));
    expect(
      within(region).queryByText("Loading both file versions…"),
    ).toBeNull();
    expect(reportRead).toHaveBeenLastCalledWith({
      placeholder: false,
      loading: false,
    });
  });

  it("shows MR head preparation explicitly before requesting the native pair", async () => {
    let resolveHead!: (
      value: Awaited<ReturnType<typeof gitPrSnapshotFiles>>,
    ) => void;
    // Every observation of this immutable head must stay pending until the
    // test releases it, including a canceled/restarted query. A one-shot
    // mock can fall through to beforeEach's immediately ready snapshot.
    const headPreparation = new Promise<
      Awaited<ReturnType<typeof gitPrSnapshotFiles>>
    >((resolve) => {
      resolveHead = resolve;
    });
    snapshot.mockImplementation(() => headPreparation);
    let resolvePair!: (value: ReturnType<typeof pair>) => void;
    const nativePair = new Promise<ReturnType<typeof pair>>((resolve) => {
      resolvePair = resolve;
    });
    comparison.mockImplementation(() => nativePair);
    const value = client();
    render(
      <QueryClientProvider client={value}>
        <PrFilesPane
          files={[{ path: PATH, additions: 0, deletions: 0 }]}
          effectivePath={PATH}
          onSelectPath={vi.fn()}
          fileDiff={{
            filePath: PATH,
            // A complete header-only mode change has no text hunk to
            // recover and no nearby-code comparison to prefetch. Starting
            // from an empty/missing patch would race its automatic native
            // recovery against the Full file preparation we are testing.
            text: [
              `diff --git a/${PATH} b/${PATH}`,
              "old mode 100644",
              "new mode 100755",
              "",
            ].join("\n"),
            isBinary: false,
            isTruncated: false,
          }}
          isPending={false}
          isError={false}
          isFetching={false}
          repoPath={REPO}
          lens="origin"
          number={7}
          blameRev={HEAD}
          provider="gitlab"
        />
      </QueryClientProvider>,
    );
    // Prove the actual Diff mounted before activating Full file. This also
    // rules out a legitimate pair read from another Diff rendering route.
    expect(await screen.findByText("File is now executable")).toBeVisible();
    expect(snapshot).not.toHaveBeenCalled();
    expect(comparison).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Full file" }));

    expect(await screen.findByText("Preparing the MR head…")).toBeVisible();
    expect(snapshot).toHaveBeenCalledWith(REPO, 7, HEAD, "origin");
    expect(comparison).not.toHaveBeenCalled();
    const { queryKey } = prSnapshotFilesOptions(REPO, 7, HEAD, "origin");
    const attempts = snapshot.mock.calls.length;
    await act(async () => {
      await value.cancelQueries({ queryKey, exact: true });
      void value.refetchQueries({ queryKey, exact: true });
    });
    await waitFor(() =>
      expect(snapshot.mock.calls.length).toBeGreaterThan(attempts),
    );
    expect(snapshot).toHaveBeenLastCalledWith(REPO, 7, HEAD, "origin");
    expect(value.getQueryData(queryKey)).toBeUndefined();
    expect(screen.getByText("Preparing the MR head…")).toBeVisible();
    expect(comparison).not.toHaveBeenCalled();
    await act(async () => resolveHead([{ path: PATH, undecodable: false }]));
    const full = await screen.findByRole("region", {
      name: `Full comparison of ${PATH}`,
    });
    expect(
      await within(full).findByText("Loading both file versions…"),
    ).toBeVisible();
    expect(comparison).toHaveBeenCalledExactlyOnceWith(
      REPO,
      7,
      HEAD,
      PATH,
      "origin",
    );
    await act(async () => resolvePair(pair("prepared text\n")));
    await waitFor(() => expect(full).toHaveTextContent("prepared text"));
    expect(comparison).toHaveBeenCalledOnce();
  });
});

describe("held actual MR native pair qualification", () => {
  beforeAll(async () => {
    await import("@/features/diff/DiffSurface");
  }, 30000);
  const first = "src/held/first.txt",
    second = "src/held/second.txt";
  const permit = {
    repoPath: REPO,
    number: 7,
    lens: "origin" as const,
    baseSha: BASE,
    headSha: HEAD,
    paths: new Map([
      [first, first],
      [second, second],
    ]),
  };
  const refs = {
    headSha: HEAD,
    targetBranch: "main",
    refs: { baseSha: BASE, startSha: "c".repeat(40), headSha: HEAD },
  };
  function nativePair(path: string, count = 160) {
    const before = Array.from(
      { length: count },
      (_, i) => `${path} line-${i + 1} before\n`,
    );
    const after = [...before],
      at = 79;
    after[at] = `${path} line-80 changed\n`;
    const patch =
      `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -77,7 +77,7 @@\n` +
      before
        .slice(76, 79)
        .map((x) => " " + x)
        .join("") +
      "-" +
      before[at] +
      "+" +
      after[at] +
      before
        .slice(80, 83)
        .map((x) => " " + x)
        .join("");
    const bytes = (text: string) => ({
      base64: btoa(text),
      mime: null,
      tooLarge: false,
      size: text.length,
    });
    return {
      baseSha: BASE,
      headSha: HEAD,
      oldPath: path,
      newPath: path,
      before: bytes(before.join("")),
      after: bytes(after.join("")),
      patch,
    };
  }
  it("rejects missing permit, stale comparison, wrong owner/lens/repo/path, OID and absent side even when same filename exists", () => {
    const data = nativePair(first);
    const actual = {
      repoPath: REPO,
      number: 7,
      lens: "origin" as const,
      path: first,
      headSha: HEAD,
      data,
      ready: true,
      held: false,
      comparisonBase: BASE,
      comparisonHead: HEAD,
    };
    expect(heldMrPairReceipt(permit, actual)).toMatchObject({
      repoPath: REPO,
      path: first,
      oldPath: first,
      oldRevision: BASE,
      newRevision: HEAD,
    });
    expect(heldMrPairReceipt(null, actual)).toBeNull();
    for (const patch of [
      { repoPath: "/foreign" },
      { number: 8 },
      { lens: "upstream" as const },
      { path: second },
      { ready: false },
      { held: true },
      { comparisonBase: "b".repeat(40) },
      { comparisonHead: "c".repeat(40) },
      { data: { ...data, oldPath: null } },
      { data: { ...data, baseSha: "c".repeat(40) } },
    ]) {
      expect(heldMrPairReceipt(permit, { ...actual, ...patch })).toBeNull();
    }
  });
  it.each([false, true])(
    "qualifies actual PrFilesPane native Full-file selection and oversized fallback (continuous=%s)",
    async (follow) => {
      setFullFilePreference(true);
      setWordWrapPreference(true);
      snapshot.mockResolvedValue(
        [first, second].map((path) => ({ path, undecodable: false })),
      );
      comparison.mockImplementation(async (_repo, _number, _head, path) =>
        nativePair(path, path === first ? 160 : 10000),
      );
      // Same real renderer and data query as RemotePrView; no mocked viewer.
      const query = client("unified");
      function Pane() {
        const [path, setPath] = useState(first);
        return (
          <QueryClientProvider client={query}>
            <ReviewComparisonContext.Provider
              value={{ comparison: refs, held: false }}
            >
              <HeldMrPairPermitContext.Provider value={permit}>
                <div
                  style={{
                    height: 800,
                    display: "flex",
                    flexDirection: "column",
                  }}
                >
                  <PrFilesPane
                    files={[first, second].map((path) => ({
                      path,
                      additions: 1,
                      deletions: 1,
                    }))}
                    effectivePath={path}
                    onSelectPath={setPath}
                    fileDiffLookup={(path) => nativePair(path).patch}
                    fileDiff={{
                      filePath: path,
                      text: nativePair(path).patch,
                      isBinary: false,
                      isTruncated: false,
                    }}
                    isPending={false}
                    isError={false}
                    isFetching={false}
                    repoPath={REPO}
                    lens="origin"
                    number={7}
                    blameRev={HEAD}
                    provider="gitlab"
                    continuous={{ follow, lineWidgetFor: () => undefined }}
                  />
                </div>
              </HeldMrPairPermitContext.Provider>
            </ReviewComparisonContext.Provider>
          </QueryClientProvider>
        );
      }
      const ui = render(<Pane />);
      try {
        const host = await waitFor(
          () => {
            const node = ui.container.querySelector<HTMLElement>(
              '[data-flow-current="true"] [data-qualified-pair-viewport]',
            );
            expect(node).toBeTruthy();
            return node!;
          },
          { timeout: 10000 },
        );
        const access = findSharedViewport(host)!;
        expect(access.model.scope).toMatchObject({
          path: first,
          oldRevision: BASE,
          newRevision: HEAD,
        });
        expect(access.model.resolve("new", 160)?.line.raw).toBe(
          `${first} line-160 before\n`,
        );
        expect(comparison).toHaveBeenCalledWith(REPO, 7, HEAD, first, "origin");
        await userEvent.click(
          ui.container.querySelector(
            `[role="treeitem"][data-path="${second}"]`,
          )!,
        );
        expect(
          await screen.findByText(
            "Full comparison is too large. Showing one version at a time.",
          ),
        ).toBeVisible();
        expect(
          ui.container.querySelector(
            '[data-flow-current="true"] [data-qualified-pair-viewport]',
          ),
        ).toBeNull();
        expect(comparison).toHaveBeenCalledWith(
          REPO,
          7,
          HEAD,
          second,
          "origin",
        );
      } finally {
        setFullFilePreference(false);
        setWordWrapPreference(false);
      }
    },
    20000,
  );
});
