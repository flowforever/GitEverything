import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useRef, useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { PrContinuousFiles } from "@/features/pulls/PrContinuousFiles";
import { DEFAULT_DIFF_NAVIGATION } from "@/lib/settings/diff-navigation-profile";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it("default paged MR uses persisted balanced thresholds, hidden cue and short-file height", () => {
  vi.useFakeTimers();
  const visit = vi.fn();
  function Fixture() {
    const scroll = useRef<HTMLDivElement>(null);
    const [active, setActive] = useState("a.ts");
    return (
      <PrContinuousFiles
        rows={[{ path: "a.ts" }, { path: "b.ts" }, { path: "c.ts" }]}
        active={active}
        follow={false}
        enabled
        navigationPrefs={DEFAULT_DIFF_NAVIGATION}
        jump={null}
        scrollRef={scroll}
        onVisible={(p) => {
          visit(p);
          setActive(p);
        }}
        onClosePreview={() => undefined}
        renderFile={(row) => <p>{row.path} body</p>}
      />
    );
  }
  render(<Fixture />);
  const pane = screen.getByRole("region", { name: "File changes" });
  Object.defineProperties(pane, {
    clientHeight: { value: 400 },
    scrollHeight: { value: 600 },
  });
  expect(pane.querySelector(".review-paged-card")).toHaveStyle(
    "min-block-size: 150%",
  );
  pane.scrollTop = 200;
  const wheel = () => fireEvent.wheel(pane, { deltaY: 50 });
  for (let i = 0; i < 4; i++) {
    wheel();
    act(() => vi.advanceTimersByTime(25));
  }
  expect(visit).not.toHaveBeenCalled();
  expect(screen.queryByText("Next file")).toBeNull();
  wheel();
  expect(visit).toHaveBeenCalledExactlyOnceWith("b.ts");
  expect(screen.getByText("b.ts body")).toBeVisible();
  expect(pane.scrollTop).toBe(0);
  for (let i = 0; i < 10; i++) {
    act(() => vi.advanceTimersByTime(25));
    wheel();
  }
  expect(visit).toHaveBeenCalledTimes(1);
});
