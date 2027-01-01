import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { PrFileHistoryButton } from "@/features/pulls/PrFileHistoryButton";

const history = [
  { path: "a.ts", kind: "change" as const, allFiles: false },
  { path: "c.ts", kind: "change" as const, allFiles: false },
  { path: "b.ts", kind: "change" as const, allFiles: false },
];
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it("short-click steps once; right-click opens corresponding selectable history", async () => {
  const step = vi.fn(),
    jump = vi.fn();
  render(
    <PrFileHistoryButton
      direction="back"
      disabled={false}
      history={history}
      cursor={2}
      onStep={step}
      onJump={jump}
    />,
  );
  const trigger = screen.getByRole("button", { name: "Back in file history" });
  fireEvent.click(trigger);
  expect(step).toHaveBeenCalledTimes(1);
  fireEvent.contextMenu(trigger);
  const later = await screen.findByRole("button", { name: "c.ts" });
  expect(later).toBeVisible();
  expect(screen.getByRole("button", { name: "a.ts" })).toBeVisible();
  expect(step).toHaveBeenCalledTimes(1);
  fireEvent.click(later);
  expect(jump).toHaveBeenCalledWith(1, history[1]);
});
it("long hold opens forward menu without stepping on release", async () => {
  vi.useFakeTimers();
  const step = vi.fn(),
    jump = vi.fn();
  render(
    <PrFileHistoryButton
      direction="forward"
      disabled={false}
      history={history}
      cursor={0}
      onStep={step}
      onJump={jump}
    />,
  );
  const trigger = screen.getByRole("button", {
    name: "Forward in file history",
  });
  fireEvent.pointerDown(trigger, {
    button: 0,
    pointerId: 1,
    clientX: 10,
    clientY: 10,
  });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(700);
  });
  expect(screen.getByRole("button", { name: "b.ts" })).toBeVisible();
  fireEvent.pointerUp(trigger, { button: 0, pointerId: 1 });
  fireEvent.click(trigger);
  expect(step).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "b.ts" }));
  expect(jump).toHaveBeenCalledWith(2, history[2]);
});
