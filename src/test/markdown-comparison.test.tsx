import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  type MarkdownDiffView,
  MarkdownDocPreview,
  MarkdownViewToggle,
} from "@/features/diff/MarkdownPreview";
import { alignMarkdown } from "@/features/diff/markdown-comparison";
import { gitFileBase64 } from "@/lib/git/api";

vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  gitFileBase64: vi.fn(),
}));
const old =
  "# Overview\n\nSame text.\n\n- Same item\n- Previous item\n\n| Field | Value |\n| --- | --- |\n| mode | previous |";
const next =
  "# Overview\n\nSame text.\n\n- Same item\n- Updated item\n- Added item\n\n| Field | Value |\n| --- | --- |\n| mode | new |";
const revs = { oldRev: "a".repeat(40), newRev: "b".repeat(40) };
const common = {
  repoPath: "/repo",
  oldPath: "old/README.md",
  filePath: "new/README.md",
  revs,
};
function Harness({ single = false }: { single?: boolean }) {
  const [view, setView] = useState<MarkdownDiffView>("raw");
  const versions = single ? { newRev: revs.newRev } : revs;
  return (
    <>
      <MarkdownViewToggle view={view} revs={versions} onChange={setView} />
      {view !== "raw" && (
        <MarkdownDocPreview
          {...common}
          revs={versions}
          snapshot={{ old, new: next }}
          view={view}
        />
      )}
    </>
  );
}
const wrapped = (node: React.ReactNode) => (
  <QueryClientProvider
    client={
      new QueryClient({
        // fileAtRevOptions owns its retry policy. Keep the real retry but
        // remove the one-second delay at the test boundary.
        defaultOptions: { queries: { retry: false, retryDelay: 0 } },
      })
    }
  >
    {node}
  </QueryClientProvider>
);
describe("rendered Markdown comparison", () => {
  it("anchors unchanged blocks and aligns list additions and table rows", () => {
    const rows = alignMarkdown(old, next);
    expect(rows[0]).toMatchObject({ changed: false, old: { kind: "heading" } });
    expect(
      rows.some((row) => !row.changed && row.old?.source.includes("Same item")),
    ).toBe(true);
    expect(
      rows.some(
        (row) => row.old === null && row.next?.source.includes("Added item"),
      ),
    ).toBe(true);
    expect(
      rows.some(
        (row) =>
          row.changed &&
          row.old?.kind === "table-row" &&
          row.next?.kind === "table-row",
      ),
    ).toBe(true);
  });
  it("defaults to New and switches Old, Diff, and Raw, with keyboard resizing", () => {
    const ui = render(wrapped(<Harness />));
    const group = screen.getByRole("group", { name: "Markdown view" });
    expect(
      within(group)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ).toEqual(["Raw", "New", "Old", "Diff"]);
    expect(within(group).getByRole("button", { name: "Raw" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.queryByRole("button", { name: "Preview" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(screen.getByRole("button", { name: "New" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("Updated item")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Old" }));
    expect(screen.getByText("Previous item")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Markdown Diff" }));
    const removed = ui.container.querySelector(
      '[data-markdown-change="removed"]',
    );
    expect(removed).toBeTruthy();
    expect(
      within(removed as HTMLElement).getByText("Previous item"),
    ).toBeVisible();
    expect(screen.getAllByRole("heading", { name: "Overview" })).toHaveLength(
      2,
    );
    const divider = screen.getByRole("separator");
    fireEvent.keyDown(divider, { key: "ArrowLeft" });
    expect(divider).toHaveAttribute("aria-valuenow", "48");
    fireEvent.keyDown(divider, { key: "ArrowRight", altKey: true });
    expect(divider).toHaveAttribute("aria-valuenow", "48");
    fireEvent.click(screen.getByRole("button", { name: "Raw" }));
    expect(screen.queryByRole("separator")).toBeNull();
  });
  it("only advertises an available single snapshot", () => {
    render(wrapped(<Harness single />));
    fireEvent.click(screen.getByRole("button", { name: "New" }));
    expect(screen.queryByRole("button", { name: "Old" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Markdown Diff" })).toBeNull();
  });
  it("reads exact renamed paths and never paints failed reads as additions", async () => {
    vi.mocked(gitFileBase64).mockClear();
    vi.mocked(gitFileBase64).mockImplementation(async (_repo, rev) => {
      if (rev === revs.oldRev) throw new Error("snapshot unavailable");
      return {
        base64: btoa("# Current"),
        mime: null,
        tooLarge: false,
        size: 9,
      };
    });
    const ui = render(wrapped(<MarkdownDocPreview {...common} view="diff" />));
    expect(
      await screen.findByText(
        "Could not load both versions to compare",
        {},
        {
          timeout: 5000,
        },
      ),
    ).toBeVisible();
    expect(screen.getByRole("heading", { name: "Current" })).toBeVisible();
    expect(ui.container.querySelector("[data-markdown-change]")).toBeNull();
    expect(
      vi
        .mocked(gitFileBase64)
        .mock.calls.filter((call) => call[1] === revs.oldRev),
    ).toHaveLength(2);
    expect(gitFileBase64).toHaveBeenCalledWith(
      "/repo",
      revs.oldRev,
      "old/README.md",
      false,
    );
    expect(gitFileBase64).toHaveBeenCalledWith(
      "/repo",
      revs.newRev,
      "new/README.md",
      false,
    );

    // The failed side stays failed while its explicit Retry is pending:
    // don't blank the other side's valid content or compare against absence.
    let completeRetry!: () => void;
    const gatedRetry = new Promise<void>((resolve) => {
      completeRetry = resolve;
    });
    vi.mocked(gitFileBase64).mockImplementation(async () => {
      await gatedRetry;
      return {
        base64: btoa("# Previous"),
        mime: null,
        tooLarge: false,
        size: 10,
      };
    });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Retry" })).toBeDisabled();
      expect(
        screen.getByText("Could not load both versions to compare"),
      ).toBeVisible();
      expect(screen.getByRole("heading", { name: "Current" })).toBeVisible();
      expect(ui.container.querySelector("[data-markdown-change]")).toBeNull();
    });
    completeRetry();
    expect(
      await screen.findByRole("heading", { name: "Previous" }),
    ).toBeVisible();
    expect(
      ui.container.querySelector('[data-markdown-change="removed"]'),
    ).toBeTruthy();
    expect(
      ui.container.querySelector('[data-markdown-change="added"]'),
    ).toBeTruthy();
  });
  it("holds rendered comparison until both exact asynchronous snapshots arrive", async () => {
    type File = Awaited<ReturnType<typeof gitFileBase64>>;
    let resolveOld!: (file: File) => void;
    let resolveNew!: (file: File) => void;
    const pendingOld = new Promise<File>((resolve) => {
      resolveOld = resolve;
    });
    const pendingNew = new Promise<File>((resolve) => {
      resolveNew = resolve;
    });
    vi.mocked(gitFileBase64).mockClear();
    vi.mocked(gitFileBase64).mockImplementation(async (_repo, rev) => {
      if (rev === revs.oldRev) return pendingOld;
      if (rev === revs.newRev) return pendingNew;
      throw new Error("unexpected revision");
    });
    const ui = render(wrapped(<MarkdownDocPreview {...common} view="diff" />));
    await waitFor(() => {
      expect(gitFileBase64).toHaveBeenCalledWith(
        "/repo",
        revs.oldRev,
        "old/README.md",
        false,
      );
      expect(gitFileBase64).toHaveBeenCalledWith(
        "/repo",
        revs.newRev,
        "new/README.md",
        false,
      );
    });
    expect(ui.container.querySelector("[data-markdown-change]")).toBeNull();
    await act(async () => {
      resolveNew({
        base64: btoa("# New snapshot"),
        mime: null,
        tooLarge: false,
        size: 14,
      });
      await pendingNew;
    });
    expect(ui.container.querySelector("[data-markdown-change]")).toBeNull();
    expect(screen.queryByRole("heading", { name: "New snapshot" })).toBeNull();
    await act(async () => {
      resolveOld({
        base64: btoa("# Old snapshot"),
        mime: null,
        tooLarge: false,
        size: 14,
      });
      await pendingOld;
    });
    expect(
      await screen.findByRole("heading", { name: "Old snapshot" }),
    ).toBeVisible();
    expect(screen.getByRole("heading", { name: "New snapshot" })).toBeVisible();
    expect(
      ui.container.querySelector('[data-markdown-change="removed"]'),
    ).toBeTruthy();
    expect(
      ui.container.querySelector('[data-markdown-change="added"]'),
    ).toBeTruthy();
  });
  it("marks only known absent sides as additions or deletions", () => {
    const ui = render(
      wrapped(
        <MarkdownDocPreview
          {...common}
          snapshot={{ old: null, new: "# Added" }}
          view="diff"
        />,
      ),
    );
    expect(screen.getByRole("heading", { name: "Added" })).toBeVisible();
    expect(
      ui.container.querySelector('[data-markdown-change="added"]'),
    ).toBeTruthy();
    expect(
      ui.container.querySelector('[data-markdown-change="removed"]'),
    ).toBeNull();
    ui.rerender(
      wrapped(
        <MarkdownDocPreview
          {...common}
          snapshot={{ old: "# Removed", new: null }}
          view="diff"
        />,
      ),
    );
    expect(screen.getByRole("heading", { name: "Removed" })).toBeVisible();
    expect(
      ui.container.querySelector('[data-markdown-change="removed"]'),
    ).toBeTruthy();
  });
  it("renders a complex document whole with reference links and Mermaid, sanitizing script", () => {
    const diagram =
      "# Build\n\n[docs][repo]\n\n[repo]: https://example.com/docs\n\n```mermaid\nflowchart LR\nA[Start] --> B[End]\n```\n\n<script>alert(1)</script>\n\n`inline code`";
    const ui = render(
      wrapped(
        <MarkdownDocPreview
          {...common}
          snapshot={{ old: diagram, new: diagram + "\n\nUpdated." }}
          view="diff"
        />,
      ),
    );
    expect(
      screen.getAllByRole("img", { name: "Mermaid flowchart" }),
    ).toHaveLength(2);
    expect(screen.getAllByText("docs")).toHaveLength(2);
    expect(screen.getAllByText("inline code")).toHaveLength(2);
    expect(ui.container.querySelector("script")).toBeNull();
  });
  it("loads the same relative image using each exact revision and renamed directory", async () => {
    const png =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2nwAAAAASUVORK5CYII=";
    vi.mocked(gitFileBase64).mockClear();
    const nextPng =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
    vi.mocked(gitFileBase64).mockImplementation(async (_repo, rev) => ({
      base64: rev === revs.oldRev ? png : nextPng,
      mime: "image/png",
      tooLarge: false,
      size: 68,
    }));
    const source = "# Diagram\n\n![Diagram](./diagram.png)";
    render(
      wrapped(
        <MarkdownDocPreview
          {...common}
          snapshot={{ old: source, new: source }}
          view="diff"
        />,
      ),
    );
    await waitFor(() => {
      expect(gitFileBase64).toHaveBeenCalledWith(
        "/repo",
        revs.oldRev,
        "old/diagram.png",
        true,
      );
      expect(gitFileBase64).toHaveBeenCalledWith(
        "/repo",
        revs.newRev,
        "new/diagram.png",
        true,
      );
    });
    expect(
      vi.mocked(gitFileBase64).mock.calls.every((call) => call[1] !== null),
    ).toBe(true);
  });
});
