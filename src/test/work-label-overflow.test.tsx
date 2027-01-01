import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkItemLabels } from "@/features/mywork/WorkItemMetadata";

let callbacks: Map<number, FrameRequestCallback>;
let id: number;
let now: number;
let reduced: boolean;

beforeEach(() => {
  callbacks = new Map();
  id = 0;
  now = 0;
  reduced = false;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    callbacks.set(++id, callback);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (next: number) => {
    callbacks.delete(next);
  });
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return reduced;
    },
  }));
});
afterEach(() => vi.unstubAllGlobals());

function frames(n = 1) {
  for (let i = 0; i < n; i++) {
    now += 16;
    const queued = [...callbacks.values()];
    callbacks.clear();
    for (const callback of queued) callback(now);
  }
}
function pointer(el: HTMLElement, entering: boolean, type = "mouse") {
  const event = new MouseEvent(entering ? "pointerover" : "pointerout", {
    bubbles: true,
  });
  Object.defineProperty(event, "pointerType", { value: type });
  fireEvent(el, event);
}
function size(el: HTMLElement, width: number, content: number) {
  Object.defineProperty(el, "clientWidth", {
    configurable: true,
    value: width,
  });
  Object.defineProperty(el, "scrollWidth", {
    configurable: true,
    value: content,
  });
}
function row(title: string) {
  return screen.getAllByTitle(title)[0];
}

describe("MR list label overflow", () => {
  it("scrolls only the actually overflowing hovered row and reaches every label", () => {
    render(
      <>
        <WorkItemLabels
          overflowRow
          item={{ labels: ["first", "second", "last"] }}
        />
        <WorkItemLabels overflowRow item={{ labels: ["small"] }} />
        <WorkItemLabels
          overflowRow
          item={{ labels: ["another", "large", "row"] }}
        />
      </>,
    );
    const large = row("first, second, last");
    const small = row("small");
    const other = row("another, large, row");
    size(large, 90, 350);
    size(small, 100, 100);
    size(other, 90, 400);
    pointer(small, true);
    expect(callbacks.size).toBe(0);
    pointer(small, false);
    pointer(large, true);
    frames(10);
    expect(large.scrollLeft).toBeGreaterThan(0);
    expect(other.scrollLeft).toBe(0);
    frames(300);
    expect(large.scrollLeft).toBeCloseTo(260, 0);
    expect(callbacks.size).toBe(0);
    pointer(large, false);
    expect(large.scrollLeft).toBe(0);
    pointer(other, true);
    frames(10);
    expect(other.scrollLeft).toBeGreaterThan(0);
  });

  it("manual horizontal input stops autoplay until leave and re-enter without consuming the wheel or click", () => {
    const clicked = vi.fn();
    const bubbled = vi.fn();
    render(
      <button type="button" onClick={clicked} onWheel={bubbled}>
        <WorkItemLabels overflowRow item={{ labels: ["first", "last"] }} />
      </button>,
    );
    const el = row("first, last");
    size(el, 100, 400);
    pointer(el, true);
    frames(10);
    const position = el.scrollLeft;
    expect(position).toBeGreaterThan(0);
    expect(fireEvent.wheel(el, { deltaX: 0, deltaY: 80 })).toBe(true);
    frames(3);
    expect(el.scrollLeft).toBeGreaterThan(position);
    expect(fireEvent.wheel(el, { deltaX: 60, deltaY: 1 })).toBe(true);
    expect(callbacks.size).toBe(0);
    el.scrollLeft = 100; // real browser owns native manual position
    frames(30);
    expect(el.scrollLeft).toBe(100);
    expect(bubbled).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByText("last"));
    expect(clicked).toHaveBeenCalledOnce();
    pointer(el, false);
    expect(el.scrollLeft).toBe(0);
    pointer(el, true);
    frames(5);
    expect(el.scrollLeft).toBeGreaterThan(0);
    fireEvent.wheel(el, { shiftKey: true, deltaY: 30 });
    expect(callbacks.size).toBe(0);
  });

  it("respects reduced motion and touch, preserves ordinary wrapping and accessible row text", () => {
    render(
      <>
        <button type="button" role="option" aria-selected="false">
          <WorkItemLabels overflowRow item={{ labels: ["first", "last"] }} />
        </button>
        <WorkItemLabels item={{ labels: ["normal", "metadata"] }} />
      </>,
    );
    const el = row("first, last");
    size(el, 100, 400);
    reduced = true;
    pointer(el, true);
    expect(callbacks.size).toBe(0);
    pointer(el, false);
    reduced = false;
    pointer(el, true, "touch");
    expect(callbacks.size).toBe(0);
    pointer(el, false, "touch");
    pointer(el, true);
    frames(10);
    reduced = true;
    frames(1);
    expect(callbacks.size).toBe(0);
    expect(screen.getByRole("option", { name: "first last" })).toBeVisible();
    expect(el.tabIndex).toBe(-1);
    expect(row("normal, metadata")).toHaveClass("flex-wrap");
    expect(row("normal, metadata")).not.toHaveAttribute(
      "data-work-label-overflow",
    );
  });

  it("cancels on pointer down, recycled labels and unmount", () => {
    const view = render(
      <WorkItemLabels overflowRow item={{ labels: ["first", "last"] }} />,
    );
    let el = row("first, last");
    size(el, 100, 400);
    pointer(el, true);
    frames(3);
    fireEvent.pointerDown(el);
    expect(callbacks.size).toBe(0);
    pointer(el, false);
    pointer(el, true);
    expect(callbacks.size).toBe(1);
    view.rerender(
      <WorkItemLabels overflowRow item={{ labels: ["new", "label"] }} />,
    );
    expect(callbacks.size).toBe(0);
    el = row("new, label");
    expect(el.scrollLeft).toBe(0);
    pointer(el, false);
    pointer(el, true);
    expect(callbacks.size).toBe(1);
    view.unmount();
    expect(callbacks.size).toBe(0);
  });
});
