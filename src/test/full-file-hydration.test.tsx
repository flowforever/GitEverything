import { act, render, waitFor } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useReportPaneSettled } from "@/features/diff/diff-pane-hold";
import {
  FILE_VIEW_KEY,
  setFullFilePreference,
  useFullFilePreference,
} from "@/features/diff/view-preferences";
import { PrContinuousFiles } from "@/features/pulls/PrContinuousFiles";
import { TabPanel } from "@/features/repository/TabPanel";

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.removeItem(FILE_VIEW_KEY);
});

function PreferenceProbe({ name, tick }: { name: string; tick: number }) {
  const [full] = useFullFilePreference();
  return (
    <div data-preference={name} data-full={String(full)} data-tick={tick} />
  );
}

it("retains painted Diff in inactive Activity tabs and catches up only on activation", async () => {
  function Fixture({
    active,
    tick,
    cold = false,
  }: {
    active: string;
    tick: number;
    cold?: boolean;
  }) {
    const names = ["one", "two", ...(cold ? ["cold"] : [])];
    return (
      <>
        {names.map((name) => (
          <TabPanel key={name} active={name === active}>
            <PreferenceProbe name={name} tick={tick} />
          </TabPanel>
        ))}
      </>
    );
  }
  const ui = render(<Fixture active="one" tick={0} />);
  const probe = (name: string) =>
    ui.container.querySelector(`[data-preference="${name}"]`);
  await waitFor(() =>
    expect(probe("two")).toHaveAttribute("data-full", "false"),
  );
  act(() => setFullFilePreference(true));
  expect(window.localStorage.getItem(FILE_VIEW_KEY)).toBe("full");
  await waitFor(() =>
    expect(probe("one")).toHaveAttribute("data-full", "true"),
  );
  // A low-priority parent render of a hidden Activity must not rebuild its
  // previously painted Diff; a newly pre-mounted hidden tab is cheap too.
  ui.rerender(<Fixture active="one" tick={1} cold />);
  await waitFor(() => expect(probe("two")).toHaveAttribute("data-tick", "1"));
  expect(probe("two")).toHaveAttribute("data-full", "false");
  await waitFor(() =>
    expect(probe("cold")).toHaveAttribute("data-full", "false"),
  );
  ui.rerender(<Fixture active="two" tick={2} cold />);
  await waitFor(() =>
    expect(probe("two")).toHaveAttribute("data-full", "true"),
  );
  act(() => setFullFilePreference(false));
  await waitFor(() =>
    expect(probe("two")).toHaveAttribute("data-full", "false"),
  );
  ui.rerender(<Fixture active="two" tick={3} cold />);
  await waitFor(() => expect(probe("one")).toHaveAttribute("data-tick", "3"));
  // The hidden pane retained the full model it had already painted; it did
  // not rebuild on the global switch back to Diff.
  expect(probe("one")).toHaveAttribute("data-full", "true");
  ui.rerender(<Fixture active="one" tick={4} cold />);
  await waitFor(() =>
    expect(probe("one")).toHaveAttribute("data-full", "false"),
  );
  expect(window.localStorage.getItem(FILE_VIEW_KEY)).toBe("diff");
});

const rows = Array.from({ length: 20 }, (_, index) => ({
  path: String(index),
  additions: 1,
  deletions: 1,
}));
const eligible = (row: { path: string }) => Number(row.path) < 18;

function Body({
  path,
  full,
  settled,
}: {
  path: string;
  full: boolean;
  settled: boolean;
}) {
  useReportPaneSettled(!full || settled);
  return (
    <div data-hydration-body={path} data-full-body={full ? "" : undefined}>
      {full ? "Full" : "Diff"} {path}
    </div>
  );
}

function visibleEntry(target: HTMLElement): IntersectionObserverEntry {
  const rect = target.getBoundingClientRect();
  return {
    target,
    isIntersecting: true,
    boundingClientRect: rect,
    intersectionRect: rect,
    intersectionRatio: 1,
    rootBounds: null,
    time: performance.now(),
  };
}

it("serializes 20 nearby Full file hydrations, prioritizes active intent, and retires stale pending work", async () => {
  let observeCards: IntersectionObserverCallback | undefined;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(
        callback: IntersectionObserverCallback,
        options?: IntersectionObserverInit,
      ) {
        if (options?.rootMargin === "160px 0px") observeCards = callback;
      }
      observe() {
        /* fixture emits actual card entries */
      }
      disconnect() {
        /* no native observer */
      }
      unobserve() {
        /* no native observer */
      }
    },
  );
  const noOp = () => undefined;
  function Fixture({
    active,
    full,
    settled,
    scope = "head-a",
  }: {
    active: string;
    full: boolean;
    settled: ReadonlySet<string>;
    scope?: string;
  }) {
    const scroll = useRef<HTMLDivElement>(null);
    return (
      <PrContinuousFiles
        key={scope}
        rows={rows}
        active={active}
        follow
        enabled
        jump={null}
        scrollRef={scroll}
        onVisible={noOp}
        onClosePreview={noOp}
        serialFullRow={full ? eligible : undefined}
        renderFile={(row, allowFull = true) => (
          <Body
            path={row.path}
            full={full && eligible(row) && allowFull}
            settled={settled.has(row.path)}
          />
        )}
      />
    );
  }
  let settled = new Set<string>();
  const ui = render(<Fixture active="0" full={false} settled={settled} />);
  const cards = [
    ...ui.container.querySelectorAll<HTMLElement>("[data-review-flow-path]"),
  ];
  expect(cards).toHaveLength(20);
  act(() =>
    observeCards?.(cards.map(visibleEntry), {} as IntersectionObserver),
  );
  await waitFor(() =>
    expect(ui.container.querySelectorAll("[data-hydration-body]")).toHaveLength(
      20,
    ),
  );
  const paths = () =>
    [...ui.container.querySelectorAll<HTMLElement>("[data-full-body]")].map(
      (node) => node.dataset.hydrationBody,
    );
  const queued = () =>
    ui.container.querySelectorAll("[data-review-full-queued]").length;
  const update = (active: string, full = true) =>
    ui.rerender(<Fixture active={active} full={full} settled={settled} />);
  update("0");
  expect(paths()).toEqual(["0"]);
  expect(queued()).toBe(17);
  await act(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  expect(paths()).toEqual(["0"]);
  settled = new Set(["0"]);
  update("0");
  await waitFor(() => expect(paths()).toEqual(["0", "1"]));
  // 1 is pending. Switching active to 10 preempts it; a late resolution of 1
  // cannot grant any further work ahead of the new current file.
  update("10");
  expect(paths()).toEqual(["0", "10"]);
  settled = new Set(["0", "1"]);
  update("10");
  await act(async () => {
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  expect(paths()).toEqual(["0", "10"]);
  settled = new Set(["0", "1", "10"]);
  update("10");
  // Release work one model at a time. Two excluded files never enter Full.
  for (let guard = 0; guard < 25 && paths().length < 18; guard++) {
    const before = paths().length;
    await waitFor(() => expect(paths().length).toBeGreaterThan(before));
    // Exactly one *unsettled* full renderer may be in flight across 20 cards.
    const pending = paths().filter((path) => path && !settled.has(path));
    expect(pending.length).toBeLessThanOrEqual(1);
    settled = new Set(paths().flatMap((path) => (path ? [path] : [])));
    update("10");
  }
  await waitFor(() => expect(paths()).toHaveLength(18));
  expect(queued()).toBe(0);
  expect(paths()).not.toContain("18");
  expect(paths()).not.toContain("19");
  // Exiting and reentering Full does not inherit the previous in-flight queue.
  update("10", false);
  expect(paths()).toEqual([]);
  expect(queued()).toBe(0);
  settled = new Set();
  update("10");
  expect(paths()).toEqual(["10"]);
  expect(queued()).toBe(17);
  // The active file may be binary, temporary or otherwise ineligible. Still
  // drain nearby eligible comparisons serially rather than leaving a
  // misleading queue waiting indefinitely for an eligible active item.
  update("19");
  expect(paths()).toEqual(["0"]);
  settled = new Set(["0"]);
  update("19");
  await waitFor(() => expect(paths()).toEqual(["0", "1"]));
  // Same pathnames at a new exact revision must not inherit ready models.
  settled = new Set();
  ui.rerender(<Fixture active="10" full settled={settled} scope="head-b" />);
  expect(paths()).toEqual(["10"]);
  const newCards = [
    ...ui.container.querySelectorAll<HTMLElement>("[data-review-flow-path]"),
  ];
  act(() =>
    observeCards?.(newCards.map(visibleEntry), {} as IntersectionObserver),
  );
  expect(paths()).toEqual(["10"]);
  expect(queued()).toBe(17);
});

it("coalesces continuous layout selection after the commit and preserves the final scroll seat", async () => {
  const onVisible = vi.fn();
  const noOp = () => undefined;
  function Fixture({ tick }: { tick: number }) {
    const scroll = useRef<HTMLDivElement>(null);
    return (
      <PrContinuousFiles
        rows={rows}
        active="0"
        follow
        enabled
        jump={null}
        scrollRef={scroll}
        onVisible={onVisible}
        onClosePreview={noOp}
        renderFile={(row) => (
          <p>
            {row.path} {tick}
          </p>
        )}
      />
    );
  }
  const ui = render(<Fixture tick={0} />);
  const pane = ui.getByRole("region", { name: "Continuous file changes" });
  Object.defineProperties(pane, {
    clientHeight: { value: 500 },
    scrollHeight: { value: 2500 },
  });
  pane.scrollTop = 2000;
  // A layout commit may change the visible card, but must not call the
  // parent selection callback synchronously from that same commit.
  ui.rerender(<Fixture tick={1} />);
  expect(onVisible).not.toHaveBeenCalled();
  await waitFor(() => expect(onVisible).toHaveBeenLastCalledWith("19"));
  expect(pane.scrollTop).toBe(2000);
});
