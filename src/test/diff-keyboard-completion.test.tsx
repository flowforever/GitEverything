import { DiffModeEnum, DiffView } from "@git-diff-view/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { DiffColumns } from "@/components/diff-columns";
import {
  DiffGoToLine,
  findPaintedSourceLine,
} from "@/features/diff/DiffGoToLine";
import { createDiffFile } from "@/features/diff/DiffSurface";
import {
  useWordWrapPreference,
  WORD_WRAP_KEY,
} from "@/features/diff/view-preferences";
import { eventToBinding } from "@/lib/hotkeys/binding";
import { useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { stubCanvas } from "./canvas-stub";

function Rows() {
  const host = useRef<HTMLDivElement>(null);
  useHotkeysListener();
  return (
    <>
      <DiffGoToLine contentRef={host} identity="fixture.ts" />
      <div ref={host} data-gd-diff-row-focus tabIndex={0} aria-label="Source">
        <table>
          <tbody>
            <tr
              className="diff-line"
              data-line="1"
              data-state="diff"
              id="before"
            >
              <td className="diff-line-num">
                <span data-line-old-num="20">20</span>
              </td>
              <td>old</td>
            </tr>
            <tr
              className="diff-line"
              data-line="2"
              data-state="diff"
              id="after"
            >
              <td className="diff-line-new-num">
                <span data-line-num="20">20</span>
              </td>
              <td>new</td>
            </tr>
            <tr
              className="diff-line"
              data-line="3"
              data-state="plain"
              id="context"
            >
              <td className="diff-line-num">
                <span data-line-new-num="22">22</span>
              </td>
              <td>context</td>
            </tr>
            <tr className="diff-line" data-line="4" data-state="diff" hidden>
              <td className="diff-line-num">
                <span data-line-new-num="99">99</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

function wrapped(el: React.ReactNode) {
  return render(
    <QueryClientProvider client={new QueryClient()}>{el}</QueryClientProvider>,
  );
}
describe("diff keyboard completion", () => {
  it("lands only an exact painted side and rejects absent hidden and invalid lines", () => {
    wrapped(<Rows />);
    const host = screen.getByLabelText("Source");
    expect(findPaintedSourceLine(host, "old", 20)?.id).toBe("before");
    expect(findPaintedSourceLine(host, "new", 20)?.id).toBe("after");
    expect(findPaintedSourceLine(host, "new", 22)?.id).toBe("context");
    for (const n of [0, -1, 21, 99, 20.5])
      expect(findPaintedSourceLine(host, "new", n)).toBeNull();
  });
  it("opens from the actual focused source, rejects omitted context and accepts exact line", async () => {
    const scroll = vi.fn();
    HTMLElement.prototype.scrollIntoView = scroll;
    wrapped(<Rows />);
    act(() => screen.getByLabelText("Source").focus());
    fireEvent.keyDown(screen.getByLabelText("Source"), {
      key: "g",
      code: "KeyG",
      ctrlKey: true,
    });
    const field = await screen.findByRole("textbox", { name: "Line number" });
    fireEvent.change(field, { target: { value: "21" } });
    fireEvent.click(screen.getByRole("button", { name: "Go to line" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "not in this displayed diff",
    );
    fireEvent.change(field, { target: { value: "20" } });
    fireEvent.click(screen.getByRole("button", { name: "Go to line" }));
    expect(document.getElementById("after")?.tabIndex).toBe(-1);
    await waitFor(() => expect(scroll).toHaveBeenCalled());
  });
  it("uses real durable wrap preference and preserves the existing wrapped default", () => {
    localStorage.removeItem(WORD_WRAP_KEY);
    function Wrap() {
      const [wrap, set] = useWordWrapPreference();
      return (
        <button type="button" onClick={() => set(!wrap)}>
          {wrap ? "Wrap on" : "Wrap off"}
        </button>
      );
    }
    const first = render(<Wrap />);
    fireEvent.click(screen.getByText("Wrap on"));
    expect(localStorage.getItem(WORD_WRAP_KEY)).toBe("off");
    first.unmount();
    render(<Wrap />);
    fireEvent.click(screen.getByText("Wrap off"));
    expect(localStorage.getItem(WORD_WRAP_KEY)).toBe("on");
  });
  it.each([true, false])(
    "finds exact actual vendor rows in wrapped=%s split mode",
    async (wrap) => {
      stubCanvas();
      const raw =
        "diff --git a/fixture.ts b/fixture.ts\n--- a/fixture.ts\n+++ b/fixture.ts\n@@ -1,2 +1,2 @@\n-old\n+new\n context\n";
      const { container } = wrapped(
        <DiffColumns mode="split" focusIdentity="fixture.ts">
          <DiffView
            diffFile={createDiffFile("fixture.ts", raw) ?? undefined}
            diffViewMode={DiffModeEnum.Split}
            diffViewWrap={wrap}
          />
        </DiffColumns>,
      );
      const host = container.querySelector<HTMLElement>(
        "[data-gd-diff-row-focus]",
      )!;
      await waitFor(() =>
        expect(findPaintedSourceLine(host, "new", 1)?.textContent).toContain(
          "new",
        ),
      );
      expect(findPaintedSourceLine(host, "old", 1)?.textContent).toContain(
        "old",
      );
      expect(findPaintedSourceLine(host, "new", 2)?.textContent).toContain(
        "context",
      );
      expect(findPaintedSourceLine(host, "new", 3)).toBeNull();
    },
  );
  it("distinguishes macOS Control+G from Command+G", () => {
    expect(
      eventToBinding(
        new KeyboardEvent("keydown", { key: "g", ctrlKey: true }),
        true,
      ),
    ).toBe("ctrl+g");
    expect(
      eventToBinding(
        new KeyboardEvent("keydown", { key: "g", metaKey: true }),
        true,
      ),
    ).toBe("mod+g");
  });
});
