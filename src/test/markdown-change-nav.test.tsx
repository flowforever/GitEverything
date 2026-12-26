import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { expect, it, vi } from "vitest";
import { MarkdownDocPreview } from "@/features/diff/MarkdownPreview";
import { PrChangesNav } from "@/features/pulls/PrChangesNav";

function Fixture() {
  const host = useRef<HTMLDivElement>(null);
  return (
    <QueryClientProvider client={new QueryClient()}>
      <PrChangesNav contentRef={host} disabled={false} standalone />
      <div ref={host} tabIndex={0} data-testid="preview">
        <MarkdownDocPreview
          filePath="README.md"
          oldPath="README.md"
          repoPath="/fixture"
          revs={{ oldRev: "base", newRev: "head" }}
          view="diff"
          snapshot={{
            old: "# Overview\n\nOld start\n\nShared\n\nOld finish",
            new: "# Overview\n\nNew start\n\nShared\n\nNew finish",
          }}
        />
        <input aria-label="Review comment" />
      </div>
    </QueryClientProvider>
  );
}
it("navigates actual rendered Markdown diff regions and stops at boundary", () => {
  const orig = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = vi.fn();
  try {
    render(<Fixture />);
    const host = screen.getByTestId("preview");
    host.focus();
    const press = (shiftKey = false) =>
      fireEvent.keyDown(host, { key: " ", shiftKey });
    const marked = () =>
      host.querySelector("[data-markdown-nav-current]")?.textContent;
    press();
    expect(marked()).toContain("New start");
    press();
    expect(marked()).toContain("New finish");
    press();
    expect(marked()).toContain("New finish");
    press(true);
    expect(marked()).toContain("New start");
    expect(fireEvent.keyDown(screen.getByRole("textbox"), { key: " " })).toBe(
      true,
    );
  } finally {
    Element.prototype.scrollIntoView = orig;
  }
});
