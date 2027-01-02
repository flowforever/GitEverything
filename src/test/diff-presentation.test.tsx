import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { DiffColumns } from "@/components/diff-columns";
import { DiffPresentationToolbar } from "@/features/diff/DiffPresentationControls";
import { diffChangeIndex } from "@/features/diff/diff-presentation-model";
import {
  type DiffSources,
  readDiffBlame,
} from "@/features/diff/diff-presentation-source";
import {
  DiffPresentationOwner,
  useDiffPresentation,
} from "@/features/diff/diff-presentation-state";

const mocked = vi.hoisted(() => ({ invoke: vi.fn(), history: vi.fn() }));
vi.mock("@/lib/tauri/invoke", () => ({ invoke: mocked.invoke }));
vi.mock("@/features/history/diff-history-request", () => ({
  openDiffHistory: mocked.history,
}));
vi.mock("@/features/history/CommitAssociationLinks", () => ({
  CommitAssociationLinks: () => null,
}));
vi.mock("@/features/diff/DiffGoToLine", () => ({ DiffGoToLine: () => null }));
vi.mock("@/features/diff/DiffTextSearch", () => ({
  DiffTextSearch: () => null,
}));
vi.mock("@/features/diff/row-focus", () => ({
  useDiffRowFocus: () => undefined,
}));
vi.mock("@/features/diff/rendered-text-caret", () => ({
  useRenderedTextCaret: () => undefined,
}));
vi.mock("@/features/diff/split-text-selection", () => ({
  useSplitTextSelection: () => undefined,
}));
vi.mock("@/components/resize-separator", () => ({
  ResizeSeparator: () => null,
}));
vi.mock("@/lib/use-container-width", () => ({
  useContainerWidth: () => [() => undefined, 900],
}));
vi.mock("@/lib/stores/diff-layout", () => ({
  useDiffLayoutStore: (select: (x: unknown) => unknown) =>
    select({ oldPanePercent: 50, setOldPanePercent: () => undefined }),
}));
const before = "a".repeat(40),
  after = "b".repeat(40),
  authorCommit = "c".repeat(40);
const replacement = "@@ -12,3 +12,3 @@\n x\n-old\n+new\n z\n";
const deletion = "@@ -12,3 +12,2 @@\n x\n-old\n z\n";
const sources: DiffSources = {
  old: {
    repoPath: "/fixture",
    path: "src/file.ts",
    revision: before,
    source: "commit",
  },
  new: {
    repoPath: "/fixture",
    path: "src/file.ts",
    revision: after,
    source: "commit",
  },
};
function Side({
  side,
  line,
  text,
}: {
  side: "old" | "new";
  line?: number;
  text?: string;
}) {
  if (line === undefined)
    return (
      <td
        data-side={side}
        className={`diff-line-${side}-placeholder`}
        colSpan={2}
      />
    );
  return (
    <>
      <td className={`diff-line-${side}-num`} data-side={side}>
        <span data-line-num={line}>{line}</span>
      </td>
      <td className={`diff-line-${side}-content`} data-side={side}>
        <span className="diff-line-syntax-raw">
          <span data-template>{text}</span>
        </span>
      </td>
    </>
  );
}
function Fixture({
  scope,
  file = "src/file.ts",
  pureDeletion = false,
  available = true,
  oldExists = true,
  inline = false,
}: {
  scope: string;
  file?: string;
  pureDeletion?: boolean;
  available?: boolean;
  oldExists?: boolean;
  inline?: boolean;
}) {
  const control = useDiffPresentation(scope),
    patch = pureDeletion ? deletion : replacement,
    model = diffChangeIndex(patch);
  const props = {
    control,
    model,
    sources,
    patch,
    filePath: file,
    available,
    oldExists,
    newExists: true,
    active: true,
  };
  return (
    <>
      <DiffPresentationToolbar control={control} sources={sources} />
      <DiffColumns
        mode={inline && control.value.side === "split" ? "unified" : "split"}
        presentation={props}
      >
        {inline && control.value.side === "split" ? (
          <div className="unified-diff-view">
            <table>
              <tbody>
                <tr className="diff-line" data-state="diff">
                  <td className="diff-line-num">
                    <span data-line-old-num="13">13</span>
                  </td>
                  <td className="diff-line-content">
                    <span className="diff-line-syntax-raw">old</span>
                  </td>
                </tr>
                <tr className="diff-line" data-state="diff">
                  <td className="diff-line-num">
                    <span data-line-new-num="13">13</span>
                  </td>
                  <td className="diff-line-content">
                    <span className="diff-line-syntax-raw">new</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="split-diff-view-wrap">
            <table>
              <tbody>
                <tr className="diff-line" data-state="diff">
                  <Side side="old" line={12} text="x" />
                  <Side side="new" line={12} text="x" />
                </tr>
                <tr className="diff-line" data-state="diff">
                  <Side side="old" line={13} text="old" />
                  <Side
                    side="new"
                    line={pureDeletion ? undefined : 13}
                    text="new"
                  />
                </tr>
                <tr className="diff-line" data-state="plain">
                  <Side side="old" line={14} text="z" />
                  <Side side="new" line={pureDeletion ? 13 : 14} text="z" />
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </DiffColumns>
    </>
  );
}
function wrap(element: React.ReactNode) {
  return (
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { queries: { retry: false, gcTime: 0 } },
        })
      }
    >
      {element}
    </QueryClientProvider>
  );
}
beforeEach(() => {
  mocked.invoke.mockReset();
  mocked.history.mockReset();
  mocked.invoke.mockImplementation(async (cmd, args) => {
    if (cmd === "git_diff_blame")
      return {
        repoPath: args.repoPath,
        path: args.path,
        revision: args.revision,
        source: args.source,
        lines: args.lines.map(
          (x: { lineNo: number; expectedContent: string }) => ({
            lineNo: x.lineNo,
            content: x.expectedContent,
            hash: authorCommit,
            author: args.revision === before ? "Old author" : "New author",
            time: 0,
            summary: "Exact commit",
            originalLine: x.lineNo,
            status: "committed",
          }),
        ),
      };
    if (cmd === "git_diff_commit_details")
      return {
        repoPath: args.repoPath,
        hash: args.hash,
        subject: "Exact commit",
        body: "Verified detail",
      };
    throw Error(cmd);
  });
});
it("expands per side without a heading, remembers the owning scope and restores unavailable sides", () => {
  const q = render(wrap(<Fixture scope="same-mr" />));
  expect(q.container.querySelector(".ge-diff-sides")).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: "Expand before version" }),
  );
  expect(q.container.querySelector(".gd-diff-columns")).toHaveAttribute(
    "data-ge-expanded",
    "old",
  );
  expect(q.container.querySelector(".diff-line-new-content")).toHaveAttribute(
    "inert",
  );
  q.rerender(
    wrap(<Fixture scope="same-mr" file="src/next.ts" oldExists={false} />),
  );
  expect(
    screen.getByText("This file has no version on this side."),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Restore split view" }));
  expect(q.container.querySelector(".gd-diff-columns")).not.toHaveAttribute(
    "data-ge-expanded",
  );
  q.rerender(wrap(<Fixture scope="other-mr" />));
  expect(
    screen.getByRole("button", { name: "Expand after version" }),
  ).toBeVisible();
});
it("shows exact opposite removed text at the surviving boundary without inventing an After row", async () => {
  const q = render(wrap(<Fixture scope="boundary" pureDeletion />));
  fireEvent.click(screen.getByRole("button", { name: "Gutter only" }));
  fireEvent.click(screen.getByRole("button", { name: "Expand after version" }));
  expect(q.container.querySelector(".gd-diff-columns")).toHaveAttribute(
    "data-ge-gutter-only",
    "true",
  );
  const marker = await screen.findByRole("button", {
    name: "Opposite-side boundary change",
  });
  const row = marker.closest("tr");
  expect(row).toHaveAttribute("data-ge-boundary-line", "13");
  expect(row?.querySelector(".diff-line-new-content")).toHaveTextContent("z");
  fireEvent.mouseEnter(marker);
  const tooltip = await screen.findByRole("tooltip");
  expect(within(tooltip).getByText("old")).toBeVisible();
  expect(
    within(tooltip).getByText(/No corresponding line on the displayed side/),
  ).toBeVisible();
});
it("batches exact old and new blame and opens file history for the clicked full commit", async () => {
  render(wrap(<Fixture scope="blame-split" />));
  fireEvent.click(screen.getByRole("button", { name: "Blame" }));
  const oldButton = (
    await screen.findAllByRole("button", { name: /Old author/ })
  )[0];
  await screen.findAllByRole("button", { name: /New author/ });
  const calls = mocked.invoke.mock.calls.filter(
    ([cmd]) => cmd === "git_diff_blame",
  );
  expect(calls).toHaveLength(2);
  expect(
    calls.find(([, x]) => x.revision === before)?.[1].lines,
  ).toContainEqual({ lineNo: 13, expectedContent: "old" });
  expect(calls.find(([, x]) => x.revision === after)?.[1].lines).toContainEqual(
    { lineNo: 13, expectedContent: "new" },
  );
  fireEvent.mouseEnter(oldButton);
  expect(await screen.findByText("Verified detail")).toBeVisible();
  fireEvent.click(oldButton);
  expect(mocked.history).toHaveBeenCalledWith(
    expect.objectContaining({
      path: "src/file.ts",
      revision: before,
      commit: authorCommit,
      line: 12,
      kind: "file",
    }),
  );
});
it("inline blame retains accurate removed and added line identities", async () => {
  render(wrap(<Fixture scope="blame-inline" inline />));
  fireEvent.click(screen.getByRole("button", { name: "Blame" }));
  await screen.findByRole("button", { name: /Old author/ });
  await screen.findByRole("button", { name: /New author/ });
  await waitFor(() =>
    expect(mocked.invoke).toHaveBeenCalledWith(
      "git_diff_blame",
      expect.objectContaining({
        revision: before,
        lines: [{ lineNo: 13, expectedContent: "old" }],
      }),
    ),
  );
  expect(mocked.invoke).toHaveBeenCalledWith(
    "git_diff_blame",
    expect.objectContaining({
      revision: after,
      lines: [{ lineNo: 13, expectedContent: "new" }],
    }),
  );
});
it("rejects native blame response from a different immutable source", async () => {
  mocked.invoke.mockResolvedValue({
    repoPath: "/wrong",
    path: "src/file.ts",
    revision: before,
    source: "commit",
    lines: [],
  });
  await expect(
    readDiffBlame(sources.old!, [{ lineNo: 13, expectedContent: "old" }]),
  ).rejects.toThrow("Blame scope changed");
});

it("isolates exact MR owners sharing the same local checkout and number", () => {
  const scope = JSON.stringify(["mr", "/fixture", "origin", 42]);
  const fixture = (identity: string) =>
    wrap(
      <DiffPresentationOwner identity={identity}>
        <Fixture scope={scope} />
      </DiffPresentationOwner>,
    );
  const q = render(fixture("github.example/team/project#42"));
  fireEvent.click(screen.getByRole("button", { name: "Expand after version" }));
  expect(q.container.querySelector(".gd-diff-columns")).toHaveAttribute(
    "data-ge-expanded",
    "new",
  );
  q.rerender(fixture("gitlab.example/other/project!42"));
  expect(q.container.querySelector(".gd-diff-columns")).not.toHaveAttribute(
    "data-ge-expanded",
  );
  q.rerender(fixture("github.example/team/project#42"));
  expect(q.container.querySelector(".gd-diff-columns")).toHaveAttribute(
    "data-ge-expanded",
    "new",
  );
});
