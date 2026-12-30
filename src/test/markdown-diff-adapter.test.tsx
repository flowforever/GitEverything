import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DiffContentRevs } from "@/features/diff/DiffSurface";
import { DiffPaneHold } from "@/features/diff/diff-pane-hold";
import {
  canPreviewMarkdown,
  MarkdownDocPreview,
  MarkdownViewToggle,
} from "@/features/diff/MarkdownPreview";
import { MARKDOWN_SOURCE_REQUEST } from "@/features/diff/markdown-preview";
import {
  effectiveMarkdownView,
  MARKDOWN_VIEW_KEY,
  useMarkdownFileView,
} from "@/features/diff/view-preferences";
import {
  hostMarkdownDiff,
  MARKDOWN_DIFF_CONTRIBUTION,
  MARKDOWN_DIFF_ID,
  type MarkdownDiffView,
  type MarkdownViewAction,
} from "@/lib/extensions/markdown-diff-adapter";
import { gitFileBase64 } from "@/lib/git/api";

vi.mock("@/lib/git/api", async (original) => ({
  ...(await original<typeof import("@/lib/git/api")>()),
  gitFileBase64: vi.fn(),
}));

const pair = { oldRev: "base", newRev: "head" };
const scope = { filePath: "README.md", repoPath: "/fixture", revs: pair };
const adapter = hostMarkdownDiff.resolve(MARKDOWN_DIFF_ID);
const modes = ["raw", "preview", "old", "diff"] as const;

describe("host Markdown Diff contribution", () => {
  it("preserves per-side legacy eligibility, mode ordering, default fallback and explicit checkout null", () => {
    expect(MARKDOWN_DIFF_CONTRIBUTION).toEqual({
      id: MARKDOWN_DIFF_ID,
      contributes: ["diff.markdown.view", "diff.markdown.toolbar"],
      authority: "host-read-only-selected-diff-revisions",
    });
    expect(Object.isFrozen(MARKDOWN_DIFF_CONTRIBUTION.contributes)).toBe(true);
    expect(() => hostMarkdownDiff.resolve("third-party.renderer")).toThrow();
    const cases: readonly [
      DiffContentRevs | undefined,
      readonly MarkdownDiffView[],
    ][] = [
      [undefined, ["raw"]],
      [{}, ["raw"]],
      [{ newRev: null }, ["raw", "preview"]],
      [{ oldRev: "base" }, ["raw", "old"]],
      [pair, modes],
    ];
    for (const [revs, available] of cases) {
      const supported =
        revs?.oldRev !== undefined || revs?.newRev !== undefined;
      expect(adapter.eligible({ ...scope, revs })).toBe(supported);
      expect(canPreviewMarkdown(scope.filePath, scope.repoPath, revs)).toBe(
        supported,
      );
      expect(adapter.availableModes(revs)).toEqual(available);
      for (const preferred of modes) {
        const legacy =
          preferred === "raw"
            ? "raw"
            : preferred === "diff" &&
                revs?.oldRev !== undefined &&
                revs?.newRev !== undefined
              ? "diff"
              : preferred === "old" && revs?.oldRev !== undefined
                ? "old"
                : revs?.newRev !== undefined
                  ? "preview"
                  : revs?.oldRev !== undefined
                    ? "old"
                    : "raw";
        expect(adapter.effectiveView(preferred, revs)).toBe(legacy);
        expect(effectiveMarkdownView(preferred, revs)).toBe(legacy);
      }
    }
    expect(adapter.displayedMode("preview", { oldRev: "base" })).toBe("old");
    expect(adapter.renderPlan(scope, "diff")).toEqual({ kind: "compare" });
    expect(
      adapter.renderPlan({ ...scope, revs: { oldRev: "base" } }, "preview"),
    ).toEqual({
      kind: "single",
      view: "preview",
    });
    expect(
      adapter.renderPlan({ ...scope, revs: { newRev: null } }, "diff"),
    ).toEqual({
      kind: "single",
      view: "preview",
    });
  });

  it("refuses raw, unsupported or missing scope without mounting a file read", () => {
    vi.mocked(gitFileBase64).mockClear();
    for (const props of [
      { ...scope, oldPath: scope.filePath, view: "raw" as const },
      {
        ...scope,
        oldPath: "code.ts",
        filePath: "code.ts",
        view: "preview" as const,
      },
      {
        ...scope,
        oldPath: scope.filePath,
        repoPath: "",
        view: "preview" as const,
      },
      { ...scope, oldPath: scope.filePath, revs: {}, view: "diff" as const },
    ]) {
      const ui = render(
        <QueryClientProvider client={new QueryClient()}>
          <MarkdownDocPreview {...props} />
        </QueryClientProvider>,
      );
      expect(ui.container).toBeEmptyDOMElement();
      ui.unmount();
    }
    expect(gitFileBase64).not.toHaveBeenCalled();
  });

  it("uses only the declared side of supplied verified snapshot text; no implicit checkout read", () => {
    vi.mocked(gitFileBase64).mockClear();
    const ui = render(
      <QueryClientProvider client={new QueryClient()}>
        <MarkdownDocPreview
          {...scope}
          oldPath="old.md"
          revs={{ newRev: "head" }}
          // A retained other-side snapshot does not grant a missing revision.
          snapshot={{ old: "# Refused stale text", new: null }}
          view="preview"
        />
      </QueryClientProvider>,
    );
    expect(screen.queryByText("Refused stale text")).toBeNull();
    expect(screen.getByText("Nothing to preview")).toBeVisible();
    ui.unmount();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MarkdownDocPreview
          {...scope}
          oldPath="old.md"
          revs={{ oldRev: "base" }}
          snapshot={{ old: "# Exact old", new: "# Refused undeclared new" }}
          view="preview"
        />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "Exact old" })).toBeVisible();
    expect(screen.queryByText("Refused undeclared new")).toBeNull();
    expect(gitFileBase64).not.toHaveBeenCalled();
  });

  it("denies held, disabled, stale file/revision and invalid mode actions", () => {
    const action: MarkdownViewAction = {
      identity: "repo:A",
      revs: pair,
      enabled: true,
      interactive: true,
    };
    expect(adapter.currentAction(action, action)).toBe(true);
    for (const change of [
      { identity: "repo:B" },
      { revs: { oldRev: "base", newRev: null } },
      { revs: { oldRev: "base" } },
      { revs: undefined },
      { enabled: false },
      { interactive: false },
    ]) {
      expect(adapter.currentAction(action, { ...action, ...change })).toBe(
        false,
      );
    }
    const onChange = vi.fn();
    expect(adapter.choose("external" as MarkdownDiffView, onChange)).toBe(
      false,
    );
    expect(onChange).not.toHaveBeenCalled();
    const widget = document.createElement("div");
    widget.setAttribute("data-diff-line-widget", "");
    document.body.append(widget);
    try {
      expect(adapter.choose("preview", onChange)).toBe(false);
      expect(onChange).not.toHaveBeenCalled();
    } finally {
      widget.remove();
    }
  });

  it("rejects previous user callbacks after file/revision retarget or disable; preserves global mode and temporary source reveal", () => {
    const props = { identity: "fixture:A", revs: pair, enabled: true };
    const { result, rerender } = renderHook(
      (p) => useMarkdownFileView(p.identity, p.revs, p.enabled),
      { initialProps: props },
    );
    expect(result.current[0]).toBe("diff");
    const old = result.current[1];
    rerender({ ...props, identity: "fixture:B" });
    act(() => {
      expect(old("raw")).toBe(false);
    });
    expect(localStorage.getItem(MARKDOWN_VIEW_KEY)).toBeNull();
    const previousRev = result.current[1];
    rerender({
      ...props,
      identity: "fixture:B",
      revs: { oldRev: "base", newRev: "new-head" },
    });
    act(() => {
      expect(previousRev("old")).toBe(false);
    });
    expect(localStorage.getItem(MARKDOWN_VIEW_KEY)).toBeNull();
    const beforeDisable = result.current[1];
    rerender({ ...props, identity: "fixture:B", enabled: false });
    act(() => {
      expect(beforeDisable("preview")).toBe(false);
    });
    expect(localStorage.getItem(MARKDOWN_VIEW_KEY)).toBeNull();
    rerender(props);
    act(() => {
      expect(result.current[1]("old")).toBe(true);
    });
    expect(localStorage.getItem(MARKDOWN_VIEW_KEY)).toBe("old");
  });

  it("temporary Raw landing expires on the same file's revised comparison and does not persist", () => {
    const { result, rerender } = renderHook(
      (revs) => useMarkdownFileView("same-file", revs),
      { initialProps: pair },
    );
    const oldNode = document.createElement("div");
    let dispose: (() => void) | undefined;
    act(() => {
      dispose = result.current[2](oldNode);
      oldNode.dispatchEvent(new Event(MARKDOWN_SOURCE_REQUEST));
    });
    expect(result.current[0]).toBe("raw");
    expect(localStorage.getItem(MARKDOWN_VIEW_KEY)).toBeNull();
    rerender({ oldRev: "base", newRev: "new-head" });
    expect(result.current[0]).toBe("diff");
    act(() => oldNode.dispatchEvent(new Event(MARKDOWN_SOURCE_REQUEST)));
    expect(result.current[0]).toBe("diff");
    expect(localStorage.getItem(MARKDOWN_VIEW_KEY)).toBeNull();
    dispose?.();
  });

  it("held controls are disabled while the existing read-only preview can settle", () => {
    const choose = vi.fn();
    const reportSettled = vi.fn(() => () => undefined);
    render(
      <DiffPaneHold.Provider
        value={{
          interactive: false,
          phase: "held",
          reportSettled,
        }}
      >
        <MarkdownViewToggle view="diff" revs={pair} onChange={choose} />
        <QueryClientProvider client={new QueryClient()}>
          <MarkdownDocPreview
            {...scope}
            oldPath="README.md"
            view="preview"
            snapshot={{ old: "# Old", new: "# Held exact content" }}
          />
        </QueryClientProvider>
      </DiffPaneHold.Provider>,
    );
    for (const button of screen.getAllByRole("button"))
      expect(button).toBeDisabled();
    expect(choose).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Held exact content" }),
    ).toBeVisible();
    expect(reportSettled).toHaveBeenCalledWith(true);
  });
});
