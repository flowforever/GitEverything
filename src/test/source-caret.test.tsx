import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { HighlightedCode } from "@/features/diff/HighlightedCode";
import { sourceCaretMove } from "@/features/diff/source-caret";
import { isMac } from "@/lib/hotkeys/binding";

function offset(pre: HTMLElement) {
  const s = document.getSelection();
  if (!s?.focusNode || !pre.contains(s.focusNode))
    throw new Error("Selection not in source");
  const range = document.createRange();
  range.selectNodeContents(pre);
  range.setEnd(s.focusNode, s.focusOffset);
  return range.toString().length;
}

describe("source caret", () => {
  it("retains a preferred column across shorter lines and respects Unicode pairs", () => {
    const text = "abcdef\nx\nlonger";
    expect(sourceCaretMove(text, 4, "down", 4)).toBe(8);
    expect(sourceCaretMove(text, 8, "down", 4)).toBe(13);
    expect(sourceCaretMove(text, 13, "up", 4)).toBe(8);
    expect(sourceCaretMove("a😀b", 1, "right")).toBe(3);
    expect(sourceCaretMove("a😀b", 3, "left")).toBe(1);
    const vertical = "ab\n😀x\nab";
    const down = sourceCaretMove(vertical, 1, "down", 1);
    expect(down).toBe(3);
    expect(sourceCaretMove(vertical, down, "right")).toBe(5);
    expect(sourceCaretMove(vertical, down, "down", 1)).toBe(8);
    expect(sourceCaretMove(vertical, 8, "up", 1)).toBe(3);
    expect(sourceCaretMove(vertical, 3, "up", 1)).toBe(1);
  });

  it("selects a complete non-BMP character after vertical movement", () => {
    const code = "ab\n😀x\nab";
    const { container } = render(
      <HighlightedCode path="sample.txt" content={code} lineNumbers />,
    );
    const pre = container.querySelector("pre") as HTMLPreElement;
    pre.focus();
    fireEvent.keyDown(pre, { key: "ArrowRight" });
    expect(offset(pre)).toBe(1);
    fireEvent.keyDown(pre, { key: "ArrowDown" });
    expect(offset(pre)).toBe(3);
    fireEvent.keyDown(pre, { key: "ArrowRight", shiftKey: true });
    expect(document.getSelection()?.toString()).toBe("😀");
    fireEvent.keyDown(pre, { key: "ArrowDown" });
    fireEvent.keyDown(pre, { key: "ArrowLeft" });
    fireEvent.keyDown(pre, { key: "ArrowUp" });
    expect(offset(pre)).toBe(3);
    document.getSelection()?.removeAllRanges();
  });

  it("places the caret at a glyph hit, moves and selects inside the immutable highlighted source", async () => {
    const code = "const name = 1;\nconst other = 2;";
    const { container } = render(
      <HighlightedCode
        path="sample.ts"
        content={code}
        lineNumbers
        findSource
      />,
    );
    const pre = container.querySelector("pre") as HTMLPreElement;
    pre.focus();
    const token = Array.from(pre.querySelectorAll("span")).find(
      (el) => el.textContent === "const",
    );
    expect(token?.firstChild).toBeTruthy();
    const range = document.createRange();
    range.setStart(token?.firstChild as Node, 3);
    range.collapse(true);
    const original = Object.getOwnPropertyDescriptor(
      document,
      "caretRangeFromPoint",
    );
    Object.defineProperty(document, "caretRangeFromPoint", {
      configurable: true,
      value: vi.fn(() => range),
    });
    try {
      fireEvent.mouseDown(pre, { button: 0, clientX: 14, clientY: 5 });
      fireEvent.mouseUp(pre, { button: 0, clientX: 14, clientY: 5, detail: 1 });
      expect(offset(pre)).toBe(3);
      fireEvent.keyDown(pre, { key: "ArrowRight" });
      expect(offset(pre)).toBe(4);
      // Composition must remain unconsumed.
      expect(
        fireEvent.keyDown(pre, { key: "ArrowRight", isComposing: true }),
      ).toBe(true);
      expect(offset(pre)).toBe(4);
      fireEvent.keyDown(pre, { key: "ArrowDown" });
      expect(offset(pre)).toBe(code.indexOf("\n") + 1 + 4);
      fireEvent.keyDown(pre, { key: "ArrowLeft", shiftKey: true });
      expect(document.getSelection()?.toString()).toBe("s");
      expect(container.querySelector("[data-source-caret]")).toHaveAttribute(
        "hidden",
      );
      // Never enable contenteditable or provide mutating commands.
      expect(pre).not.toHaveAttribute("contenteditable");
      fireEvent.keyDown(pre, { key: "Delete" });
      fireEvent.keyDown(pre, { key: "a" });
      fireEvent.paste(pre, { clipboardData: { getData: () => "new text" } });
      expect(pre.textContent).toBe(code);
      await userEvent.keyboard(
        isMac ? "{Meta>}a{/Meta}" : "{Control>}a{/Control}",
      );
      expect(document.getSelection()?.toString()).toBe(code);
      expect(screen.queryByText("Read only")).toBeNull();
      // Chorded navigation reaches the document listener rather than being
      // swallowed by the source. Native selection movement can still occur.
      const chord = vi.fn((event: globalThis.KeyboardEvent) => {
        if (event.key === "ArrowRight")
          expect(event.defaultPrevented).toBe(false);
      });
      document.addEventListener("keydown", chord);
      try {
        await userEvent.keyboard(
          isMac
            ? "{Meta>}{ArrowRight}{/Meta}"
            : "{Control>}{ArrowRight}{/Control}",
        );
        expect(
          chord.mock.calls.some(([event]) => event.key === "ArrowRight"),
        ).toBe(true);
      } finally {
        document.removeEventListener("keydown", chord);
      }
    } finally {
      if (original)
        Object.defineProperty(document, "caretRangeFromPoint", original);
      else Reflect.deleteProperty(document, "caretRangeFromPoint");
      document.getSelection()?.removeAllRanges();
    }
  });
});

it("preserves CRLF ordinary source and selects Unicode without edit or copy interception", async () => {
  const code = "abc\r\n😀尾\r\nend\r\n";
  const { container } = render(
    <HighlightedCode path="source.txt" content={code} lineNumbers />,
  );
  const pre = container.querySelector("pre")!;
  expect(pre.textContent).toBe(code);
  pre.focus();
  fireEvent.keyDown(pre, { key: "ArrowRight" });
  fireEvent.keyDown(pre, { key: "ArrowDown" });
  expect(offset(pre)).toBe(code.indexOf("😀"));
  fireEvent.keyDown(pre, { key: "ArrowRight", shiftKey: true });
  expect(document.getSelection()?.toString()).toBe("😀");
  const copy = new Event("copy", { bubbles: true, cancelable: true });
  pre.dispatchEvent(copy);
  expect(copy.defaultPrevented).toBe(false);
  fireEvent.keyDown(pre, { key: "Backspace" });
  fireEvent.keyDown(pre, { key: "Delete" });
  fireEvent.keyDown(pre, { key: "x" });
  fireEvent.paste(pre, { clipboardData: { getData: () => "mutated" } });
  expect(pre.textContent).toBe(code);
  expect(pre).not.toHaveAttribute("contenteditable");
  await userEvent.keyboard(isMac ? "{Meta>}a{/Meta}" : "{Control>}a{/Control}");
  expect(document.getSelection()?.toString()).toBe(code);
  document.getSelection()?.removeAllRanges();
});
