import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import {
  installRenderedTextCaret,
  MarkdownTextCaret,
} from "@/features/diff/rendered-text-caret";

import { copyText } from "@/lib/clipboard";
import { isMac } from "@/lib/hotkeys/binding";

vi.mock("@/lib/clipboard", () => ({ copyText: vi.fn() }));
afterEach(() => {
  document.getSelection()?.removeAllRanges();
  vi.clearAllMocks();
});

it("places an immutable rendered caret on each split code side and keeps vertical movement on that side", async () => {
  const ui = render(
    <div data-testid="host" tabIndex={0}>
      <div className="diff-line-old-content">
        <span className="diff-line-content-raw">old line</span>
      </div>
      <div className="diff-line-new-content">
        <span className="diff-line-content-raw">new line</span>
      </div>
      <div className="diff-line-old-content">
        <span className="diff-line-content-raw">old next</span>
      </div>
      <div className="diff-line-new-content">
        <span className="diff-line-content-raw">new next</span>
      </div>
      <button type="button">Control</button>
      <input aria-label="Filter" defaultValue="keep text" />
    </div>,
  );
  const host = screen.getByTestId("host");
  const detach = installRenderedTextCaret(host, false);
  const original = Object.getOwnPropertyDescriptor(
    document,
    "caretRangeFromPoint",
  );
  try {
    for (const side of ["old", "new"]) {
      const first = screen.getByText(`${side} line`);
      Object.defineProperty(document, "caretRangeFromPoint", {
        configurable: true,
        value: () => {
          const range = document.createRange();
          range.setStart(first.firstChild!, 2);
          range.collapse(true);
          return range;
        },
      });
      fireEvent.mouseDown(first, { button: 0, clientX: 10, clientY: 10 });
      fireEvent.mouseUp(first, { button: 0, clientX: 10, clientY: 10 });
      expect(document.getSelection()?.focusNode?.textContent).toBe(
        `${side} line`,
      );
      expect(document.getSelection()?.focusOffset).toBe(2);
      fireEvent.keyDown(host, { key: "ArrowDown" });
      expect(document.getSelection()?.focusNode?.textContent).toBe(
        `${side} next`,
      );
      expect(document.getSelection()?.focusOffset).toBe(2);
      fireEvent.keyDown(host, { key: "ArrowRight", shiftKey: true });
      expect(document.getSelection()?.toString()).toBe(
        `${side} next`.charAt(2),
      );
    }
    const button = screen.getByRole("button", { name: "Control" });
    expect(fireEvent.keyDown(button, { key: " " })).toBe(true);
    const input = screen.getByRole("textbox", { name: "Filter" });
    const nativeInput = input as HTMLInputElement;
    nativeInput.focus();
    nativeInput.setSelectionRange(0, 0);
    await userEvent
      .setup()
      .keyboard(isMac ? "{Meta>}a{/Meta}" : "{Control>}a{/Control}");
    expect(input).toHaveValue("keep text");
    expect(nativeInput.selectionStart).toBe(0);
    expect(nativeInput.selectionEnd).toBe(nativeInput.value.length);
    expect(host).not.toHaveAttribute("contenteditable");
  } finally {
    detach();
    ui.unmount();
    if (original)
      Object.defineProperty(document, "caretRangeFromPoint", original);
    else Reflect.deleteProperty(document, "caretRangeFromPoint");
  }
});

it("uses real rendered text nodes and never makes Markdown editable", () => {
  render(
    <MarkdownTextCaret>
      <p>
        Hello <strong>world</strong>
      </p>
      <a href="#other">Link</a>
      <img alt="Picture" src="x" />
    </MarkdownTextCaret>,
  );
  const world = screen.getByText("world");
  const host = world.closest<HTMLElement>("[data-markdown-text-region]")!;
  const original = Object.getOwnPropertyDescriptor(
    document,
    "caretRangeFromPoint",
  );
  try {
    Object.defineProperty(document, "caretRangeFromPoint", {
      configurable: true,
      value: () => {
        const range = document.createRange();
        range.setStart(world.firstChild!, 1);
        range.collapse(true);
        return range;
      },
    });
    fireEvent.mouseDown(world, { button: 0, clientX: 5, clientY: 5 });
    fireEvent.mouseUp(world, { button: 0, clientX: 5, clientY: 5 });
    expect(document.getSelection()?.focusNode?.textContent).toBe("world");
    fireEvent.keyDown(host, { key: "ArrowRight", shiftKey: true });
    expect(document.getSelection()?.toString()).toBe("o");
    expect(host).not.toHaveAttribute("contenteditable");
    fireEvent.mouseDown(screen.getByRole("link"), { button: 0 });
    fireEvent.mouseUp(screen.getByRole("link"), { button: 0 });
    expect(screen.getByRole("link")).toHaveAttribute("href", "#other");
  } finally {
    if (original)
      Object.defineProperty(document, "caretRangeFromPoint", original);
    else Reflect.deleteProperty(document, "caretRangeFromPoint");
  }
});

it("copies only the chosen Markdown column across interleaved rows", () => {
  render(
    <div data-testid="grid" tabIndex={0}>
      <div data-markdown-text-region="old">Old A</div>
      <div data-markdown-text-region="new">New A</div>
      <div data-markdown-text-region="old">Old B</div>
      <div data-markdown-text-region="new">New B</div>
    </div>,
  );
  const grid = screen.getByTestId("grid");
  const detach = installRenderedTextCaret(grid, true);
  try {
    grid.focus();
    const first = screen.getByText("Old A").firstChild!,
      last = screen.getByText("Old B").firstChild!;
    document.getSelection()?.setBaseAndExtent(first, 0, last, 5);
    document.dispatchEvent(new Event("copy", { cancelable: true }));
    expect(copyText).toHaveBeenCalledExactlyOnceWith("Old A\nOld B");
  } finally {
    detach();
  }
});

it("keeps Unicode selections and normalized Markdown copy isolated to both immutable columns", () => {
  const before = ["Old😀一", "旧終🧪"];
  const after = ["New🦊二", "新終🚀"];
  render(
    <div data-testid="unicode-md" tabIndex={0}>
      {before.map((old, i) => (
        <div key={old}>
          <div data-markdown-text-region="old">{old}</div>
          <div data-markdown-text-region="new">{after[i]}</div>
        </div>
      ))}
    </div>,
  );
  const host = screen.getByTestId("unicode-md");
  const detach = installRenderedTextCaret(host, true);
  const original = Object.getOwnPropertyDescriptor(
    document,
    "caretRangeFromPoint",
  );
  try {
    for (const [side, text, emoji] of [
      ["old", before, "😀"],
      ["new", after, "🦊"],
    ] as const) {
      const first = screen.getByText(text[0]!);
      const last = screen.getByText(text[1]!);
      Object.defineProperty(document, "caretRangeFromPoint", {
        configurable: true,
        value: () => {
          const range = document.createRange();
          range.setStart(first.firstChild!, 3);
          range.collapse(true);
          return range;
        },
      });
      fireEvent.mouseDown(first, { button: 0, clientX: 5, clientY: 5 });
      fireEvent.mouseUp(first, { button: 0, clientX: 5, clientY: 5 });
      fireEvent.keyDown(host, { key: "ArrowRight", shiftKey: true });
      expect(document.getSelection()?.toString()).toBe(emoji);
      const scalarCopy = new Event("copy", { cancelable: true });
      document.dispatchEvent(scalarCopy);
      expect(scalarCopy.defaultPrevented).toBe(true);
      expect(copyText).toHaveBeenLastCalledWith(emoji);
      document
        .getSelection()
        ?.setBaseAndExtent(
          first.firstChild!,
          0,
          last.firstChild!,
          text[1]!.length,
        );
      const columnCopy = new Event("copy", { cancelable: true });
      document.dispatchEvent(columnCopy);
      expect(columnCopy.defaultPrevented).toBe(true);
      expect(copyText).toHaveBeenLastCalledWith(text.join("\n"));
      fireEvent.keyDown(host, { key: "Backspace" });
      fireEvent.keyDown(host, { key: "Delete" });
      fireEvent.paste(host, { clipboardData: { getData: () => "mutated" } });
      expect(host.querySelectorAll("[contenteditable]")).toHaveLength(0);
      expect(
        Array.from(
          host.querySelectorAll(`[data-markdown-text-region="${side}"]`),
        ).map((node) => node.textContent),
      ).toEqual(text);
    }
    expect(copyText).toHaveBeenCalledTimes(4);
  } finally {
    detach();
    if (original)
      Object.defineProperty(document, "caretRangeFromPoint", original);
    else Reflect.deleteProperty(document, "caretRangeFromPoint");
  }
});

it("moves and selects full Unicode scalars on either read-only split code column", () => {
  render(
    <div data-testid="unicode-code" tabIndex={0}>
      <div className="diff-line-old-content">
        <span className="diff-line-content-raw">old😀一</span>
      </div>
      <div className="diff-line-new-content">
        <span className="diff-line-content-raw">new🦊二</span>
      </div>
      <div className="diff-line-old-content">
        <span className="diff-line-content-raw">old🧪終</span>
      </div>
      <div className="diff-line-new-content">
        <span className="diff-line-content-raw">new🚀終</span>
      </div>
    </div>,
  );
  const host = screen.getByTestId("unicode-code");
  const detach = installRenderedTextCaret(host, false);
  const original = Object.getOwnPropertyDescriptor(
    document,
    "caretRangeFromPoint",
  );
  try {
    for (const [firstText, nextText, emoji] of [
      ["old😀一", "old🧪終", "😀"],
      ["new🦊二", "new🚀終", "🦊"],
    ]) {
      const first = screen.getByText(firstText!);
      Object.defineProperty(document, "caretRangeFromPoint", {
        configurable: true,
        value: () => {
          const range = document.createRange();
          range.setStart(first.firstChild!, 3);
          range.collapse(true);
          return range;
        },
      });
      fireEvent.mouseDown(first, { button: 0, clientX: 5, clientY: 5 });
      fireEvent.mouseUp(first, { button: 0, clientX: 5, clientY: 5 });
      fireEvent.keyDown(host, { key: "ArrowRight", shiftKey: true });
      expect(document.getSelection()?.toString()).toBe(emoji);
      fireEvent.keyDown(host, { key: "ArrowLeft" });
      expect(document.getSelection()?.focusOffset).toBe(3);
      fireEvent.keyDown(host, { key: "ArrowDown" });
      expect(document.getSelection()?.focusNode?.textContent).toBe(nextText);
      expect(document.getSelection()?.focusOffset).toBe(3);
      fireEvent.keyDown(host, { key: "Backspace" });
      fireEvent.paste(host, { clipboardData: { getData: () => "mutation" } });
      expect(host.querySelector("[contenteditable]")).toBeNull();
      expect(screen.getByText(firstText!)).toHaveTextContent(firstText!);
      expect(screen.getByText(nextText!)).toHaveTextContent(nextText!);
    }
  } finally {
    detach();
    if (original)
      Object.defineProperty(document, "caretRangeFromPoint", original);
    else Reflect.deleteProperty(document, "caretRangeFromPoint");
  }
});
