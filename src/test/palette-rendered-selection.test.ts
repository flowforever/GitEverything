import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  capturePaletteOrigin,
  restorePaletteRenderedSelection,
} from "@/features/shortcuts/palette-origin";

function setup() {
  const host = document.createElement("div");
  host.tabIndex = 0;
  const marker = document.createElement("span");
  marker.dataset.renderedTextCaret = "";
  const code = document.createElement("span");
  code.className = "diff-line-content-raw";
  const text = document.createTextNode("old exact source");
  code.append(text);
  const other = document.createElement("span");
  other.className = "diff-line-syntax-raw";
  const otherText = document.createTextNode("next exact line");
  other.append(otherText);
  host.append(code, other, marker);
  const input = document.createElement("input");
  input.value = "private draft";
  document.body.append(host, input);
  host.focus();
  const selection = document.getSelection()!;
  return { host, marker, code, text, other, otherText, input, selection };
}
function clearAndReturn(
  host: HTMLElement,
  input: HTMLInputElement,
  selection: Selection,
) {
  input.focus();
  selection.removeAllRanges();
  host.focus();
}

function expectNoSelectionChange(
  saved: ReturnType<typeof capturePaletteOrigin>,
  selection: Selection,
) {
  const before = [
    selection.anchorNode,
    selection.anchorOffset,
    selection.focusNode,
    selection.focusOffset,
    selection.rangeCount,
  ];
  expect(restorePaletteRenderedSelection(saved)).toBe(false);
  expect([
    selection.anchorNode,
    selection.anchorOffset,
    selection.focusNode,
    selection.focusOffset,
    selection.rangeCount,
  ]).toEqual(before);
}

beforeEach(() => vi.spyOn(document, "hasFocus").mockReturnValue(true));
afterEach(() => {
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe("Command Palette rendered source selection guard", () => {
  it("restores the exact collapsed source caret only after original host owns focus", () => {
    const { host, text, selection, input } = setup();
    selection.setBaseAndExtent(text, 3, text, 3);
    const saved = capturePaletteOrigin(host);
    expect(saved.renderedSelection).not.toBeNull();
    clearAndReturn(host, input, selection);
    expect(restorePaletteRenderedSelection(saved)).toBe(true);
    expect(selection.anchorNode).toBe(text);
    expect(selection.focusNode).toBe(text);
    expect(selection.focusOffset).toBe(3);
    expect(selection.isCollapsed).toBe(true);
    expect(document.activeElement).toBe(host);
  });

  it("preserves a backwards multi-region selection and direction exactly", () => {
    const { host, text, otherText, selection, input } = setup();
    selection.setBaseAndExtent(otherText, 4, text, 2);
    const before = selection.toString();
    const saved = capturePaletteOrigin(host);
    clearAndReturn(host, input, selection);
    expect(restorePaletteRenderedSelection(saved)).toBe(true);
    expect(selection.anchorNode).toBe(otherText);
    expect(selection.anchorOffset).toBe(4);
    expect(selection.focusNode).toBe(text);
    expect(selection.focusOffset).toBe(2);
    expect(selection.toString()).toBe(before);
  });

  it("does not restore a detached or same-text replacement node", () => {
    const { host, code, text, selection, input } = setup();
    selection.setBaseAndExtent(text, 4, text, 4);
    const saved = capturePaletteOrigin(host);
    clearAndReturn(host, input, selection);
    code.replaceChildren(document.createTextNode(text.data));
    expectNoSelectionChange(saved, selection);
  });

  it("does not restore when an exact text endpoint changed in place", () => {
    const { host, text, selection, input } = setup();
    selection.setBaseAndExtent(text, 4, text, 4);
    const saved = capturePaletteOrigin(host);
    clearAndReturn(host, input, selection);
    text.data = "different source";
    expectNoSelectionChange(saved, selection);
  });

  it("does not restore after caret installation was recreated on a new revision", () => {
    const { host, marker, text, input, selection } = setup();
    selection.setBaseAndExtent(text, 4, text, 4);
    const saved = capturePaletteOrigin(host);
    clearAndReturn(host, input, selection);
    marker.replaceWith(marker.cloneNode());
    expectNoSelectionChange(saved, selection);
  });

  it("does not restore into another focused control or inactive native window", () => {
    const { host, text, selection, input } = setup();
    selection.setBaseAndExtent(text, 4, text, 4);
    const saved = capturePaletteOrigin(host);
    input.focus();
    selection.removeAllRanges();
    expect(restorePaletteRenderedSelection(saved)).toBe(false);
    expect(document.activeElement).toBe(input);
    host.focus();
    vi.mocked(document.hasFocus).mockReturnValue(false);
    expectNoSelectionChange(saved, selection);
  });

  it("does not overwrite a new user source selection or hidden host", () => {
    const { host, text, selection, input } = setup();
    selection.setBaseAndExtent(text, 4, text, 4);
    const saved = capturePaletteOrigin(host);
    clearAndReturn(host, input, selection);
    selection.setBaseAndExtent(text, 1, text, 1);
    expect(restorePaletteRenderedSelection(saved)).toBe(false);
    expect(selection.anchorOffset).toBe(1);
    selection.removeAllRanges();
    host.hidden = true;
    expectNoSelectionChange(saved, selection);
  });

  it("never captures arbitrary input, menu or non-source text", () => {
    const { host, input, selection } = setup();
    const menu = document.createElement("button");
    menu.setAttribute("role", "menuitem");
    menu.textContent = "Action menu";
    host.append(menu);
    selection.setBaseAndExtent(menu.firstChild!, 0, menu.firstChild!, 3);
    expect(capturePaletteOrigin(host).renderedSelection).toBeNull();
    input.focus();
    input.setSelectionRange(1, 4);
    expect(capturePaletteOrigin(input).renderedSelection).toBeNull();
    expect([input.selectionStart, input.selectionEnd]).toEqual([1, 4]);
  });
  it("refuses nested Markdown buttons, links and widgets even under an outer text region", () => {
    const { host, selection } = setup();
    host.dataset.markdownTextRegion = "text";
    for (const [tag, attr, value] of [
      ["button", "type", "button"],
      ["a", "href", "#fixture"],
      ["span", "role", "link"],
      ["span", "role", "separator"],
      ["span", "data-diff-line-widget", ""],
    ]) {
      const control = document.createElement(tag);
      control.setAttribute(attr, value);
      control.textContent = "Control text";
      host.append(control);
      selection.setBaseAndExtent(
        control.firstChild!,
        1,
        control.firstChild!,
        4,
      );
      expect(capturePaletteOrigin(host).renderedSelection).toBeNull();
      control.remove();
    }
  });

  it("never overwrites an existing noncollapsed selection outside the source", () => {
    const { host, text, input, selection } = setup();
    selection.setBaseAndExtent(text, 3, text, 3);
    const saved = capturePaletteOrigin(host);
    clearAndReturn(host, input, selection);
    const unrelated = document.createElement("span");
    unrelated.textContent = "new private selection";
    document.body.append(unrelated);
    selection.setBaseAndExtent(
      unrelated.firstChild!,
      2,
      unrelated.firstChild!,
      8,
    );
    expect(document.activeElement).toBe(host);
    expectNoSelectionChange(saved, selection);
  });

  it("does not capture a cross-side range outside the existing readonly caret contract", () => {
    const { host, code, other, text, otherText, selection } = setup();
    code.classList.add("diff-line-old-content");
    other.classList.add("diff-line-new-content");
    selection.setBaseAndExtent(text, 1, otherText, 4);
    expect(capturePaletteOrigin(host).renderedSelection).toBeNull();
  });
});
