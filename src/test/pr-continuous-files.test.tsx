import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PrChangesNav } from "@/features/pulls/PrChangesNav";
import {
  continuousFileRows,
  PrContinuousFiles,
  usePrFollowFileContent,
} from "@/features/pulls/PrContinuousFiles";
import { TabPanel } from "@/features/repository/TabPanel";

import { effectiveBindings } from "@/lib/hotkeys/default-binding";
import { useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { DEFAULT_DIFF_NAVIGATION } from "@/lib/settings/diff-navigation-profile";

const noOp = () => undefined;

afterEach(() => {
  cleanup();
  localStorage.removeItem("gitdesktop.review.follow-file-content");
});

it("inserts non-changes without mutating the MR file list or duplicating a change", () => {
  const changes = [{ path: "a.ts" }, { path: "z.ts" }];
  const result = continuousFileRows(changes, new Set(["extra.ts", "a.ts"]));
  expect(result).toEqual([
    { path: "a.ts" },
    { path: "extra.ts", temporary: true },
    { path: "z.ts" },
  ]);
  expect(changes).toHaveLength(2);
});

it("in continuous mode draws only the active file until a near-viewport card is observed", () => {
  const files = Array.from({ length: 40 }, (_, i) => ({ path: String(i) }));
  function Fixture() {
    const scroll = useRef<HTMLDivElement>(null);
    return (
      <PrContinuousFiles
        rows={files}
        active="0"
        follow
        enabled
        jump={null}
        scrollRef={scroll}
        onVisible={noOp}
        onClosePreview={noOp}
        renderFile={(row) => <p>Body {row.path}</p>}
      />
    );
  }
  const { container } = render(<Fixture />);
  expect(container.querySelectorAll("[data-review-flow-path]")).toHaveLength(
    40,
  );
  expect(
    container.querySelectorAll('[data-review-flow-body="true"]'),
  ).toHaveLength(1);
  expect(screen.getByText("Body 0")).toBeVisible();
  expect(screen.queryByText("Body 39")).not.toBeInTheDocument();
});

it("defaults to a viewport per file and remembers the content-height choice", () => {
  function Fixture() {
    const [follow, toggle] = usePrFollowFileContent();
    return (
      <button type="button" aria-pressed={follow} onClick={toggle}>
        Height
      </button>
    );
  }
  const { unmount } = render(<Fixture />);
  expect(screen.getByRole("button", { name: "Height" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  act(() => fireEvent.click(screen.getByRole("button", { name: "Height" })));
  unmount();
  render(<Fixture />);
  expect(screen.getByRole("button", { name: "Height" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

it("selects a short final card at the bottom and returns to the sticky threshold when scrolling up", async () => {
  const files = [
    { path: "first.ts" },
    { path: "middle.ts" },
    { path: "last.ts" },
  ];
  const onVisible = vi.fn();
  function Fixture() {
    const scroll = useRef<HTMLDivElement>(null);
    return (
      <PrContinuousFiles
        rows={files}
        active="middle.ts"
        follow
        enabled
        jump={null}
        scrollRef={scroll}
        onVisible={onVisible}
        onClosePreview={noOp}
        renderFile={() => null}
      />
    );
  }
  render(<Fixture />);
  const pane = screen.getByRole("region", { name: "Continuous file changes" });
  let contentHeight = 1400;
  Object.defineProperties(pane, {
    clientHeight: { value: 700 },
    scrollHeight: { get: () => contentHeight },
  });
  const tops = [-500, 120, 580];
  const heights = [608, 448, 100];
  Array.from(pane.children).forEach((card, index) => {
    vi.spyOn(card, "getBoundingClientRect").mockImplementation(
      () => new DOMRect(0, tops[index], 500, heights[index]),
    );
  });
  pane.scrollTop = 699.5;
  fireEvent.scroll(pane);
  await waitFor(() => expect(onVisible).toHaveBeenLastCalledWith("last.ts"));

  pane.scrollTop = 515;
  fireEvent.scroll(pane);
  await waitFor(() => expect(onVisible).toHaveBeenLastCalledWith("first.ts"));

  onVisible.mockClear();
  heights[0] = 500; // a fully obscured previous card cannot own visible controls
  await act(async () => {
    fireEvent.scroll(pane);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => resolve()),
    );
  });
  expect(onVisible).not.toHaveBeenCalled();

  contentHeight = 700;
  pane.scrollTop = 0;
  const afterScrollFrame = new Promise<void>((resolve) => {
    fireEvent.scroll(pane);
    requestAnimationFrame(() => resolve());
  });
  await act(async () => afterScrollFrame);
  expect(onVisible).not.toHaveBeenCalled();
});

it.each([false, true])(
  "keeps the file-header arrows in the current file (fit height: %s)",
  async (follow) => {
    const files = [{ path: "a.ts" }, { path: "b.ts" }, { path: "c.ts" }];
    const onVisible = vi.fn();
    function Fixture() {
      const scroll = useRef<HTMLDivElement>(null);
      return (
        <PrContinuousFiles
          rows={files}
          active="b.ts"
          follow={follow}
          enabled
          jump={null}
          scrollRef={scroll}
          onVisible={onVisible}
          onClosePreview={noOp}
          renderHeaderActions={(row, scrollToChange) => (
            <PrChangesNav
              contentRef={scroll}
              disabled={false}
              path={row.path}
              scrollToChange={scrollToChange}
            />
          )}
          renderFile={() => (
            <table>
              <tbody>
                {[1, 5].map((line) => (
                  <tr
                    key={line}
                    className="diff-line"
                    data-line={line}
                    data-state="diff"
                  >
                    <td data-line-new-num={line} />
                    <td>
                      <span
                        className="diff-line-content-operator"
                        data-operator="+"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        />
      );
    }
    const { container } = render(
      <QueryClientProvider client={new QueryClient()}>
        <Fixture />
      </QueryClientProvider>,
    );
    const pane = screen.getByRole("region", {
      name: follow ? "Continuous file changes" : "File changes",
    });
    const card = container.querySelector('[data-review-flow-path="b.ts"]');
    if (!card) throw new Error("Missing active file");
    const coords = [0, 410, 845];
    Object.defineProperties(pane, {
      clientHeight: { value: 400 },
      scrollHeight: { value: 900 },
    });
    pane.scrollTop = 450;
    Array.from(pane.children).forEach((node, index) => {
      vi.spyOn(node, "getBoundingClientRect").mockImplementation(
        () => new DOMRect(0, coords[index] - pane.scrollTop, 500, 400),
      );
    });
    const lines = card.querySelectorAll("tr");
    lines.forEach((row, index) => {
      vi.spyOn(row, "getBoundingClientRect").mockImplementation(
        () =>
          new DOMRect(0, (index === 0 ? 455 : 830) - pane.scrollTop, 500, 18),
      );
    });
    const scrollTo = vi.fn(({ top }: ScrollToOptions) => {
      pane.scrollTop = Math.min(500, top ?? 0);
      fireEvent.scroll(pane);
    });
    Object.defineProperty(pane, "scrollTo", { value: scrollTo });

    const next = screen.getByRole("button", { name: "Next change" });
    const previous = screen.getByRole("button", { name: "Previous change" });
    await waitFor(() =>
      expect(next).not.toHaveAttribute("aria-disabled", "true"),
    );
    fireEvent.click(next);
    // Centering the first change would put the previous file at the top.
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: follow ? 406 : 264,
      behavior: "instant",
    });
    fireEvent.click(next);
    expect(pane.scrollTop).toBe(500);
    expect(next).toHaveAttribute("aria-disabled", "true");
    await act(
      async () =>
        new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
    );
    // Reaching the scroll limit programmatically doesn't select the short last file.
    expect(onVisible).not.toHaveBeenCalled();

    fireEvent.click(previous);
    expect(scrollTo).toHaveBeenLastCalledWith({
      top: follow ? 406 : 264,
      behavior: "instant",
    });
    expect(previous).toHaveAttribute("aria-disabled", "true");
    fireEvent.wheel(pane);
    pane.scrollTop = 500;
    fireEvent.scroll(pane);
    if (follow)
      await waitFor(() => expect(onVisible).toHaveBeenLastCalledWith("c.ts"));
    else expect(onVisible).not.toHaveBeenCalled();
  },
);

it("stops a fling, previews a fresh push and switches only after release; reversals cancel", () => {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "performance",
      "requestAnimationFrame",
      "cancelAnimationFrame",
    ],
  });
  try {
    const visit = vi.fn();
    function Fixture() {
      const scroll = useRef<HTMLDivElement>(null);
      const [active, setActive] = useState("b.ts");
      return (
        <PrContinuousFiles
          rows={[{ path: "a.ts" }, { path: "b.ts" }, { path: "c.ts" }]}
          active={active}
          follow={false}
          navigationPrefs={{
            ...DEFAULT_DIFF_NAVIGATION,
            distance: 120,
            release: 160,
            minMs: 180,
            ticks: 3,
            noise: 2,
            linePx: 16,
            decelerate: true,
            legacyNotch: true,
            commitRelease: true,
            shortFill: 100,
            shortGuard: false,
            showCue: true,
            slide: false,
          }}
          enabled
          jump={null}
          scrollRef={scroll}
          onVisible={(path) => {
            visit(path);
            setActive(path);
          }}
          onClosePreview={noOp}
          renderFile={(row) => <p>Body {row.path}</p>}
        />
      );
    }
    const { unmount } = render(<Fixture />);
    const pane = screen.getByRole("region", { name: "File changes" });
    Object.defineProperties(pane, {
      clientHeight: { value: 400 },
      scrollHeight: { value: 900, configurable: true },
    });
    expect(pane.querySelectorAll("[data-review-flow-path]")).toHaveLength(1);
    const wheel = (deltaY: number, target: Element = pane, deltaMode = 0) =>
      fireEvent.wheel(target, { deltaY, deltaMode });
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
    const sheet = pane.closest<HTMLElement>(".review-paged-sheet")!;
    const animate = vi.fn((_frames: Keyframe[]) => ({
      cancel: vi.fn(),
      onfinish: null,
    }));
    Object.defineProperty(sheet, "animate", { value: animate });
    const gesture = (direction: number, target: Element = pane) => {
      for (let i = 0; i < 16; i++) {
        wheel(direction * 8, target);
        if (i < 15) wait(16);
      }
    };

    pane.scrollTop = 450;
    wheel(29);
    pane.scrollTop = 500;
    fireEvent.scroll(pane);
    for (let i = 0; i < 30; i++) {
      wait(16);
      wheel([12, 9, 11, 13, 9][i % 5]);
    }
    expect(screen.queryByText("Next file")).toBeNull();
    expect(visit).not.toHaveBeenCalled();
    wait(160);
    wheel(44);
    wait(40);
    wheel(44);
    expect(screen.getByText("Next file")).toBeVisible();
    expect(sheet).toHaveAttribute("data-edge-pulling");
    expect(sheet.querySelector("[data-review-file-header]")).toBeVisible();
    expect(
      screen.getByText("Next file").closest(".review-file-edge-cue"),
    ).not.toHaveAttribute("data-armed");
    wheel(-0.5);
    fireEvent.wheel(pane, { deltaX: 6, deltaY: 1 });
    expect(screen.getByText("Next file")).toBeVisible();
    wait(160);
    expect(sheet).not.toHaveAttribute("data-edge-pulling");
    expect(visit).not.toHaveBeenCalled();

    gesture(1);
    expect(screen.getByText("Release to switch")).toBeVisible();
    wait(16);
    expect(sheet).toHaveStyle("--review-edge-translation: 0 -36px");
    expect(visit).not.toHaveBeenCalled();
    wheel(-8);
    expect(sheet).not.toHaveAttribute("data-edge-pulling");
    expect(screen.queryByText("Release to switch")).toBeNull();
    wait(160);
    expect(visit).not.toHaveBeenCalled();

    gesture(1);
    expect(screen.getByText("Release to switch")).toBeVisible();
    fireEvent.wheel(pane, { deltaX: 50, deltaY: 2 });
    wait(160);
    expect(visit).not.toHaveBeenCalled();
    expect(screen.queryByText("Release to switch")).toBeNull();

    // An inactive tab can have an inline draft without blocking this file.
    const otherTabDraft = document.createElement("div");
    otherTabDraft.dataset.diffLineWidget = "layout";
    document.body.append(otherTabDraft);
    try {
      gesture(1);
      wait(159);
      expect(visit).not.toHaveBeenCalled();
      wait(1);
    } finally {
      otherTabDraft.remove();
    }
    expect(visit).toHaveBeenCalledExactlyOnceWith("c.ts");
    expect(screen.getByText("Body c.ts")).toBeVisible();
    expect(animate).not.toHaveBeenCalled();
    expect(sheet).not.toHaveAttribute("data-edge-pulling");
    expect(pane.scrollTop).toBe(0);
    wait(160);
    gesture(-1);
    wait(160);
    expect(visit.mock.calls).toEqual([["c.ts"], ["b.ts"]]);
    expect(animate).not.toHaveBeenCalled();
    expect(pane.scrollTop).toBe(500);

    // Short file, mouse line-mode. A three-notch deliberation switches on
    // the third, but any remaining wheel packets (including reversal) cannot
    // page again until quiet.
    Object.defineProperty(pane, "scrollHeight", { value: 400 });
    pane.scrollTop = 0;
    const viewport = pane.parentElement!;
    wait(160);
    visit.mockClear();
    wheel(1, viewport, 1);
    wait(90);
    wheel(1, viewport, 1);
    expect(visit).not.toHaveBeenCalled();
    wait(90);
    wheel(1, viewport, 1);
    expect(visit).toHaveBeenCalledExactlyOnceWith("c.ts");
    wait(90);
    wheel(-1, viewport, 1);
    wait(90);
    wheel(-1, viewport, 1);
    expect(visit).toHaveBeenCalledTimes(1);
    wait(160);
    gesture(-1, viewport);
    wait(160);
    expect(visit.mock.calls).toEqual([["c.ts"], ["b.ts"]]);
    expect(pane.scrollTop).toBe(0);
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

it("retains the file viewport offset when the same Activity panel returns, but resets for a different path", () => {
  const files = [{ path: "a.ts" }, { path: "b.ts" }];
  function Fixture({ active, path }: { active: boolean; path: string }) {
    const scroll = useRef<HTMLDivElement>(null);
    return (
      <TabPanel active={active}>
        <PrContinuousFiles
          rows={files}
          active={path}
          follow={false}
          enabled
          jump={null}
          scrollRef={scroll}
          onVisible={noOp}
          onClosePreview={noOp}
          renderFile={(row) => <p>Body {row.path}</p>}
        />
      </TabPanel>
    );
  }
  const { container, rerender } = render(<Fixture active path="a.ts" />);
  const pane = container.querySelector<HTMLElement>(
    "[data-mr-review-scroller]",
  )!;
  expect(pane).toBeVisible();
  pane.scrollTop = 130;
  rerender(<Fixture active={false} path="a.ts" />);
  expect(pane).not.toBeVisible();
  rerender(<Fixture active path="a.ts" />);
  expect(container.querySelector("[data-mr-review-scroller]")).toBe(pane);
  expect(pane.scrollTop).toBe(130);
  rerender(<Fixture active path="b.ts" />);
  expect(pane.scrollTop).toBe(0);
});

it("reads fresh wheel geometry once before pull paint and avoids rendering a hidden cue even with resize and short-file changes", () => {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "performance",
      "requestAnimationFrame",
      "cancelAnimationFrame",
    ],
  });
  const visit = vi.fn();
  const renderFile = vi.fn((row: { path: string }) => <p>{row.path}</p>);
  const prefs = { ...DEFAULT_DIFF_NAVIGATION, slide: false };
  function Fixture() {
    const scroll = useRef<HTMLDivElement>(null);
    return (
      <PrContinuousFiles
        rows={[{ path: "a.ts" }, { path: "b.ts" }, { path: "c.ts" }]}
        active="b.ts"
        follow={false}
        navigationPrefs={prefs}
        enabled
        jump={null}
        scrollRef={scroll}
        onVisible={visit}
        onClosePreview={noOp}
        renderFile={renderFile}
      />
    );
  }
  const { unmount } = render(<Fixture />);
  try {
    const pane = screen.getByRole("region", { name: "File changes" });
    const sheet = pane.closest<HTMLElement>(".review-paged-sheet")!;
    const body = pane.querySelector<HTMLElement>(".review-paged-content")!;
    let height = 400;
    let scrollHeight = 900;
    let short = false;
    const order: string[] = [];
    Object.defineProperties(pane, {
      clientHeight: {
        get: () => {
          order.push("client");
          return height;
        },
      },
      scrollHeight: {
        get: () => {
          order.push("limit");
          return scrollHeight;
        },
      },
    });
    vi.spyOn(body, "getBoundingClientRect").mockImplementation(() => {
      order.push("body");
      return { height: short ? 300 : 700 } as DOMRect;
    });
    const realWrite = sheet.style.setProperty.bind(sheet.style);
    vi.spyOn(sheet.style, "setProperty").mockImplementation(
      (name, value, priority) => {
        if (name === "--review-edge-translation") order.push("paint");
        realWrite(name, value, priority);
      },
    );
    const baseline = renderFile.mock.calls.length;
    pane.scrollTop = 500;
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
    const packet = () => fireEvent.wheel(pane, { deltaY: 50, deltaMode: 0 });

    // Four packets reach 200px, but 75ms is below the unchanged 100ms threshold.
    for (let i = 0; i < 4; i++) {
      order.length = 0;
      packet();
      expect(order).toEqual(["client", "limit", "body"]);
      expect(sheet).toHaveAttribute("data-edge-pulling");
      expect(renderFile).toHaveBeenCalledTimes(baseline);
      expect(screen.queryByRole("status")).toBeNull();
      if (i < 3) wait(25);
    }
    expect(visit).not.toHaveBeenCalled();
    // The pull is saturated; identical offsets must not invalidate paint again.
    wait(10);
    expect(sheet).toHaveStyle("--review-edge-translation: 0 -36px");
    order.length = 0;
    packet();
    expect(order).toEqual(["client", "limit", "body"]);
    expect(renderFile).toHaveBeenCalledTimes(baseline);
    expect(visit).not.toHaveBeenCalled();

    // Layout can grow or the viewport shrink mid-pull. A stale cached edge
    // would falsely navigate on the next qualifying packet.
    scrollHeight = 950;
    height = 390;
    wait(20);
    packet();
    expect(sheet).not.toHaveAttribute("data-edge-pulling");
    expect(visit).not.toHaveBeenCalled();

    // New short content must immediately select the longer quiet guard.
    short = true;
    pane.scrollTop = 560;
    wait(40);
    packet();
    expect(sheet).not.toHaveAttribute("data-edge-pulling");
    wait(200);
    for (let i = 0; i < 5; i++) {
      packet();
      if (i < 4) wait(25);
    }
    expect(visit).toHaveBeenCalledExactlyOnceWith("c.ts");
    expect(sheet).not.toHaveAttribute("data-edge-pulling");
    // Continuous momentum remains latched even if the neighbor is short.
    for (let i = 0; i < 5; i++) {
      wait(10);
      packet();
    }
    expect(visit).toHaveBeenCalledExactlyOnceWith("c.ts");
    expect(screen.queryByRole("status")).toBeNull();
  } finally {
    unmount();
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});

it("captures the real handler sample only in expressly armed fixture events, never as application input", () => {
  const visit = vi.fn();
  function Fixture() {
    const scroll = useRef<HTMLDivElement>(null);
    return (
      <PrContinuousFiles
        rows={[{ path: "a.ts" }, { path: "b.ts" }]}
        active="a.ts"
        follow={false}
        enabled
        jump={null}
        scrollRef={scroll}
        onVisible={visit}
        onClosePreview={noOp}
        renderFile={(row) => <p>{row.path}</p>}
      />
    );
  }
  const { unmount } = render(<Fixture />);
  const pane = screen.getByRole("region", { name: "File changes" });
  const slot = Symbol.for("ge.fixture.wheel-handler-clock");
  const event = () =>
    new WheelEvent("wheel", {
      deltaY: 50,
      bubbles: true,
      cancelable: true,
    });
  const sample = (e: WheelEvent) =>
    Object.getOwnPropertyDescriptor(e, slot)?.value;
  try {
    vi.stubEnv("GE_FIXTURE_WHEEL_CLOCK", undefined);
    const off = event();
    Object.defineProperty(off, slot, { value: null, writable: true });
    fireEvent(pane, off);
    expect(sample(off)).toBeNull();
    vi.stubEnv("GE_FIXTURE_WHEEL_CLOCK", "1");
    const unarmed = event();
    fireEvent(pane, unarmed);
    expect(Object.hasOwn(unarmed, slot)).toBe(false);
    const forged = event();
    const setter = vi.fn();
    Object.defineProperty(forged, slot, { set: setter });
    fireEvent(pane, forged);
    expect(setter).not.toHaveBeenCalled();
    const armed = event();
    Object.defineProperty(armed, slot, { value: null, writable: true });
    const before = performance.now();
    fireEvent(pane, armed);
    const after = performance.now();
    expect(typeof sample(armed)).toBe("number");
    expect(sample(armed)).toBeGreaterThanOrEqual(before);
    expect(sample(armed)).toBeLessThanOrEqual(after);
    // Four packets at nearly the same time cannot force a file switch.
    expect(visit).not.toHaveBeenCalled();
  } finally {
    unmount();
    vi.unstubAllEnvs();
  }
});

it("coalesces rapid pull paint to the latest frame and cancels queued movement on reversal, file selection and unmount", () => {
  vi.useFakeTimers({
    toFake: [
      "setTimeout",
      "clearTimeout",
      "performance",
      "requestAnimationFrame",
      "cancelAnimationFrame",
    ],
  });
  const visit = vi.fn();
  const prefs = { ...DEFAULT_DIFF_NAVIGATION, slide: false };
  function Fixture({ active }: { active: string }) {
    const scroll = useRef<HTMLDivElement>(null);
    return (
      <PrContinuousFiles
        rows={[{ path: "a.ts" }, { path: "b.ts" }, { path: "c.ts" }]}
        active={active}
        follow={false}
        navigationPrefs={prefs}
        enabled
        jump={null}
        scrollRef={scroll}
        onVisible={visit}
        onClosePreview={noOp}
        renderFile={(row) => <p>{row.path}</p>}
      />
    );
  }
  const { unmount, rerender } = render(<Fixture active="b.ts" />);
  try {
    const pane = screen.getByRole("region", { name: "File changes" });
    const sheet = pane.closest<HTMLElement>(".review-paged-sheet")!;
    Object.defineProperties(pane, {
      clientHeight: { value: 400 },
      scrollHeight: { value: 900 },
    });
    const body = () =>
      pane.querySelector<HTMLElement>(".review-paged-content")!;
    const longBody = () =>
      vi
        .spyOn(body(), "getBoundingClientRect")
        .mockReturnValue({ height: 700 } as DOMRect);
    longBody();
    pane.scrollTop = 500;
    const prop = "--review-edge-translation";
    const write = vi.spyOn(sheet.style, "setProperty");
    const paints = () => write.mock.calls.filter(([name]) => name === prop);
    const wheel = (deltaY: number) => fireEvent.wheel(pane, { deltaY });
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

    wheel(50);
    wheel(50);
    wheel(50);
    expect(sheet).toHaveAttribute("data-edge-pulling");
    expect(paints()).toHaveLength(0);
    wait(16);
    expect(paints()).toHaveLength(1);
    expect(
      Number.parseFloat(sheet.style.getPropertyValue(prop).split(" ")[1]),
    ).toBeCloseTo(-36 * (1 - 0.25 ** 1.45));
    expect(visit).not.toHaveBeenCalled();

    // A fourth packet queues the maximum offset, but reversal before the
    // next frame immediately ends the logical pull and drops its paint.
    wheel(50);
    wheel(-50);
    expect(sheet).not.toHaveAttribute("data-edge-pulling");
    expect(sheet.style.getPropertyValue(prop)).toBe("");
    wait(16);
    expect(paints()).toHaveLength(1);
    expect(sheet.style.getPropertyValue(prop)).toBe("");

    wait(200);
    wheel(50);
    expect(sheet).toHaveAttribute("data-edge-pulling");
    rerender(<Fixture active="c.ts" />);
    wait(16);
    expect(sheet).not.toHaveAttribute("data-edge-pulling");
    expect(sheet.style.getPropertyValue(prop)).toBe("");
    expect(paints()).toHaveLength(1);

    rerender(<Fixture active="b.ts" />);
    longBody();
    pane.scrollTop = 500;
    wait(200);
    wheel(50);
    expect(sheet).toHaveAttribute("data-edge-pulling");
    unmount();
    wait(16);
    expect(sheet.style.getPropertyValue(prop)).toBe("");
    expect(paints()).toHaveLength(1);
    expect(visit).not.toHaveBeenCalled();
  } finally {
    unmount();
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});

async function setupEarlyBodyPointer(
  freezeClock = false,
  overrides?: Record<string, string | null>,
  gotoAvailable = true,
) {
  const previous = "file-02.txt",
    intended = "file-03.txt";
  const rows = [{ path: previous }, { path: intended }];
  const seen = vi.fn();
  function Fixture() {
    const owner = useRef<HTMLDivElement>(null);
    const [active, setActive] = useState(previous);
    useHotkeyAction("diff-go-to-line", noOp, gotoAvailable);
    const [jump, setJump] = useState<{ path: string; sequence: number } | null>(
      null,
    );
    return (
      <>
        <button
          type="button"
          onClick={() => {
            setActive(intended);
            setJump({ path: intended, sequence: 1 });
          }}
        >
          Select intended file
        </button>
        <button
          type="button"
          onClick={() => {
            setActive(previous);
            setJump({ path: previous, sequence: 2 });
          }}
        >
          Select previous file
        </button>
        <PrContinuousFiles
          rows={rows}
          active={active}
          follow
          enabled
          gotoBinding={effectiveBindings(overrides).get("diff-go-to-line")}
          jump={jump}
          scrollRef={owner}
          onVisible={(path) => {
            seen(path);
            setActive(path);
          }}
          onClosePreview={noOp}
          renderFile={(row) => (
            <div
              tabIndex={0}
              data-gd-diff-row-focus
              aria-label={row.path + " source"}
            >
              Source {row.path}
            </div>
          )}
        />
      </>
    );
  }
  const ui = render(<Fixture />);
  const owner = screen.getByRole("region", { name: "Continuous file changes" });
  Object.defineProperties(owner, {
    clientHeight: { value: 846 },
    scrollHeight: { get: () => 5000 },
  });
  vi.spyOn(owner, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(501, 45, 930, 846),
  );
  const first = ui.container.querySelector<HTMLElement>(
    '[data-review-flow-path="file-02.txt"]',
  )!;
  const next = ui.container.querySelector<HTMLElement>(
    '[data-review-flow-path="file-03.txt"]',
  )!;
  // Exact diagnostic-style geometry: the intended body is already visible,
  // while the previous card still owns the sticky top during the tree jump.
  vi.spyOn(first, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(501, -131 - owner.scrollTop, 915, 323),
  );
  vi.spyOn(next, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(501, 192 - owner.scrollTop, 915, 50053),
  );
  for (const card of [first, next]) {
    const header = card.querySelector<HTMLElement>(
      "[data-review-file-header]",
    )!;
    vi.spyOn(header, "getBoundingClientRect").mockImplementation(
      () =>
        new DOMRect(
          501,
          Math.max(45, card.getBoundingClientRect().top),
          915,
          32,
        ),
    );
  }
  const scrollTo = vi.fn(({ top }: ScrollToOptions) => {
    owner.scrollTop = Math.max(0, top ?? 0);
    fireEvent.scroll(owner);
  });
  Object.defineProperty(owner, "scrollTo", { value: scrollTo });
  await act(async () => {
    await new Promise((resolve) =>
      requestAnimationFrame(() => resolve(undefined)),
    );
  });
  // Keep the previous visible body available to verify that a pointer on
  // another card is not mistaken for a click on the selected target.
  act(() => screen.getByLabelText(previous + " source").focus());
  seen.mockClear();
  let clock = performance.now();
  if (freezeClock) vi.spyOn(performance, "now").mockImplementation(() => clock);
  fireEvent.click(screen.getByRole("button", { name: "Select intended file" }));
  const code = screen.getByLabelText("file-03.txt source");
  expect(next).toHaveAttribute("data-flow-current", "true");
  expect(next.getBoundingClientRect().top).toBeGreaterThan(45 + 32);
  // Pointer coordinates are inside the intended visible body, not the
  // previous card or its sticky header. JSDOM lacks native pointer focus;
  // explicitly perform the focus default on the exact same target.
  vi.spyOn(code, "getBoundingClientRect").mockImplementation(
    () => new DOMRect(501, next.getBoundingClientRect().top + 32, 915, 100),
  );
  const clickBody = () => {
    const rect = code.getBoundingClientRect();
    fireEvent.pointerDown(code, {
      clientX: rect.left + 50,
      clientY: rect.top + 10,
      pointerId: 1,
      button: 0,
    });
    act(() => code.focus());
    fireEvent.pointerUp(code, {
      clientX: rect.left + 50,
      clientY: rect.top + 10,
      pointerId: 1,
      button: 0,
    });
  };
  const afterFrames = async () =>
    act(async () => {
      await new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => resolve(undefined)),
        ),
      );
    });
  return {
    owner,
    first,
    next,
    code,
    previous,
    intended,
    seen,
    clickBody,
    afterFrames,
    advanceClock: (ms: number) => {
      clock += ms;
    },
  };
}

it("does not switch away from the explicitly selected visible body when its heading is still landing", async () => {
  const f = await setupEarlyBodyPointer();
  try {
    f.clickBody();
    await f.afterFrames();
    expect(f.seen).not.toHaveBeenCalledWith(f.previous);
    expect(f.next).toHaveAttribute("data-flow-current", "true");
    expect(document.activeElement).toBe(f.code);
    // Goto is not a user scroll / previous file navigation.
    fireEvent.keyDown(f.code, { key: "g", code: "KeyG", ctrlKey: true });
    fireEvent.scroll(f.owner);
    await f.afterFrames();
    expect(f.seen).not.toHaveBeenCalledWith(f.previous);
    expect(f.next).toHaveAttribute("data-flow-current", "true");
    expect(document.activeElement).toBe(f.code);
  } finally {
    vi.restoreAllMocks();
  }
});

it.each(["wheel", "touch", "scrollbar", "keyboard", "other-card"] as const)(
  "releases early intended body ownership for explicit %s takeover",
  async (kind) => {
    const f = await setupEarlyBodyPointer();
    try {
      f.clickBody();
      await f.afterFrames();
      expect(f.next).toHaveAttribute("data-flow-current", "true");
      expect(f.seen).not.toHaveBeenCalledWith(f.previous);
      if (kind === "wheel") fireEvent.wheel(f.code, { deltaY: 100 });
      else if (kind === "touch") fireEvent.touchStart(f.code);
      else if (kind === "scrollbar")
        fireEvent.pointerDown(f.owner, { button: 0 });
      else if (kind === "keyboard")
        fireEvent.keyDown(f.code, { key: "ArrowUp", code: "ArrowUp" });
      else fireEvent.pointerDown(f.first, { button: 0 });
      // JSDOM cannot perform the resulting browser scrolling; report the
      // existing owner's next actual offset through its ordinary scroll event.
      f.owner.scrollTop = 1;
      fireEvent.scroll(f.owner);
      await f.afterFrames();
      expect(f.seen).toHaveBeenCalledWith(f.previous);
      expect(f.first).toHaveAttribute("data-flow-current", "true");
    } finally {
      vi.restoreAllMocks();
    }
  },
);

it("does not claim a previous-card pointer during a new explicit heading jump", async () => {
  const f = await setupEarlyBodyPointer();
  try {
    fireEvent.pointerDown(f.first, { button: 0 });
    await f.afterFrames();
    expect(f.seen).toHaveBeenCalledWith(f.previous);
    expect(f.first).toHaveAttribute("data-flow-current", "true");
  } finally {
    vi.restoreAllMocks();
  }
});

it("does not retain stale early pointer ownership when a newer explicit file selection supersedes it", async () => {
  const f = await setupEarlyBodyPointer();
  try {
    f.clickBody();
    await f.afterFrames();
    expect(f.next).toHaveAttribute("data-flow-current", "true");
    fireEvent.click(
      screen.getByRole("button", { name: "Select previous file" }),
    );
    await f.afterFrames();
    expect(f.first).toHaveAttribute("data-flow-current", "true");
    expect(f.next).toHaveAttribute("data-flow-current", "false");
  } finally {
    vi.restoreAllMocks();
  }
});

it("does not extend the original header-jump ceiling when a body is clicked", async () => {
  const f = await setupEarlyBodyPointer(true);
  try {
    f.advanceClock(9000);
    f.clickBody();
    await f.afterFrames();
    expect(f.next).toHaveAttribute("data-flow-current", "true");
    f.advanceClock(1100);
    fireEvent.scroll(f.owner);
    await f.afterFrames();
    expect(f.seen).toHaveBeenCalledWith(f.previous);
  } finally {
    vi.restoreAllMocks();
  }
});

it("keeps ordinary already-landed body pointer cancellation unchanged", async () => {
  const f = await setupEarlyBodyPointer();
  try {
    // Bring the intended header to the real sticky inset before pointerdown.
    f.owner.scrollTop = 143;
    fireEvent.scroll(f.owner);
    await f.afterFrames();
    expect(f.next.getBoundingClientRect().top).toBe(49);
    f.clickBody();
    // A later ordinary native scroll is again free to choose its visible card.
    f.owner.scrollTop = 0;
    fireEvent.scroll(f.owner);
    await f.afterFrames();
    expect(f.seen).toHaveBeenCalledWith(f.previous);
  } finally {
    vi.restoreAllMocks();
  }
});

it("preserves the actual custom Goto binding but releases the reassigned custom navigation chord", async () => {
  const f = await setupEarlyBodyPointer(false, {
    "diff-go-to-line": "mod+shift+l",
    "pr-next-changed-file": "mod+g",
  });
  try {
    f.clickBody();
    await f.afterFrames();
    expect(f.next).toHaveAttribute("data-flow-current", "true");
    fireEvent.keyDown(f.code, {
      key: "L",
      code: "KeyL",
      ctrlKey: true,
      shiftKey: true,
    });
    fireEvent.scroll(f.owner);
    await f.afterFrames();
    expect(f.next).toHaveAttribute("data-flow-current", "true");
    expect(f.seen).not.toHaveBeenCalledWith(f.previous);
    // The old Goto chord now belongs to next-file, not Goto.
    fireEvent.keyDown(f.code, { key: "g", code: "KeyG", ctrlKey: true });
    fireEvent.scroll(f.owner);
    await f.afterFrames();
    expect(f.seen).toHaveBeenCalledWith(f.previous);
  } finally {
    vi.restoreAllMocks();
  }
});

it.each(["unbound", "disabled"] as const)(
  "does not keep pointer ownership for an %s Goto action",
  async (kind) => {
    const f = await setupEarlyBodyPointer(
      false,
      kind === "unbound" ? { "diff-go-to-line": null } : undefined,
      kind !== "disabled",
    );
    try {
      f.clickBody();
      await f.afterFrames();
      expect(f.next).toHaveAttribute("data-flow-current", "true");
      fireEvent.keyDown(f.code, { key: "g", code: "KeyG", ctrlKey: true });
      fireEvent.scroll(f.owner);
      await f.afterFrames();
      expect(f.seen).toHaveBeenCalledWith(f.previous);
    } finally {
      vi.restoreAllMocks();
    }
  },
);
