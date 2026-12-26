import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MarkdownViewToggle } from "@/features/diff/MarkdownPreview";
import { requestMarkdownSourceForLine } from "@/features/diff/markdown-preview";
import {
  effectiveMarkdownView,
  FILE_VIEW_KEY,
  MARKDOWN_VIEW_KEY,
  useFullFilePreference,
  useMarkdownFileView,
} from "@/features/diff/view-preferences";

const pair = { oldRev: "base", newRev: "head" };
function Pane({
  name,
  revs = pair,
}: {
  name: string;
  revs?: { oldRev?: string; newRev?: string };
}) {
  const [full, setFull] = useFullFilePreference();
  const [markdown, setMarkdown, requestRaw] = useMarkdownFileView(name, revs);
  return (
    <section aria-label={name}>
      <button type="button" onClick={() => setFull(!full)}>
        {full ? "Full" : "Hunks"}
      </button>
      <MarkdownViewToggle view={markdown} onChange={setMarkdown} revs={revs} />
      {markdown !== "raw" && (
        <div
          ref={requestRaw}
          data-markdown-source-mode="preview"
          data-testid={name}
        >
          Rendered
        </div>
      )}
    </section>
  );
}
describe("durable review view preferences", () => {
  it("restores independent modes across mounted viewers and a fresh mount", () => {
    const ui = render(
      <>
        <Pane name="Repo" />
        <Pane name="MR" />
      </>,
    );
    expect(
      screen.getAllByRole("button", { name: "Markdown Diff" }),
    ).toHaveLength(2);
    expect(
      screen.getAllByRole("button", { name: "Markdown Diff" })[0],
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getAllByRole("button", { name: "Hunks" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Old" })[1]);
    expect(screen.getAllByRole("button", { name: "Full" })).toHaveLength(2);
    expect(window.localStorage.getItem(FILE_VIEW_KEY)).toBe("full");
    expect(window.localStorage.getItem(MARKDOWN_VIEW_KEY)).toBe("old");
    ui.unmount();
    render(<Pane name="Commit" />);
    expect(screen.getByRole("button", { name: "Full" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Old" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
  it("persists every Markdown mode across viewers and fresh mounts", () => {
    const modes = [
      ["Raw", "raw"],
      ["New", "preview"],
      ["Old", "old"],
      ["Markdown Diff", "diff"],
    ] as const;
    expect(window.localStorage.getItem(MARKDOWN_VIEW_KEY)).toBeNull();
    const initial = render(<Pane name="Initial" />);
    expect(
      screen.getByRole("button", { name: "Markdown Diff" }),
    ).toHaveAttribute("aria-pressed", "true");
    initial.unmount();
    for (const [name, stored] of modes) {
      const active = render(<Pane name="MR" />);
      fireEvent.click(screen.getByRole("button", { name }));
      expect(window.localStorage.getItem(MARKDOWN_VIEW_KEY)).toBe(stored);
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      active.unmount();
      const restored = render(<Pane name="Commit" />);
      expect(screen.getByRole("button", { name })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      restored.unmount();
    }
  });
  it("uses only available exact versions, without overwriting remembered mode", () => {
    expect(effectiveMarkdownView("diff", { newRev: "head" })).toBe("preview");
    expect(effectiveMarkdownView("diff", { oldRev: "base" })).toBe("old");
    expect(effectiveMarkdownView("old", { newRev: "head" })).toBe("preview");
    expect(effectiveMarkdownView("diff", undefined)).toBe("raw");
    const ui = render(<Pane name="Added" revs={{ newRev: "head" }} />);
    expect(screen.getByRole("button", { name: "New" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(window.localStorage.getItem(MARKDOWN_VIEW_KEY)).toBeNull();
    ui.rerender(<Pane name="Next" />);
    expect(
      screen.getByRole("button", { name: "Markdown Diff" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
  it("explicit line navigation only forces the target to Raw and doesn't save Raw", () => {
    const ui = render(
      <>
        <Pane name="A" />
        <Pane name="B" />
      </>,
    );
    act(() => {
      expect(requestMarkdownSourceForLine(screen.getByTestId("A"))).toBe(true);
    });
    expect(screen.getAllByRole("button", { name: "Raw" })[0]).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.getAllByRole("button", { name: "Markdown Diff" })[1],
    ).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem(MARKDOWN_VIEW_KEY)).toBeNull();
    ui.rerender(<Pane name="C" />);
    expect(
      screen.getByRole("button", { name: "Markdown Diff" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});
