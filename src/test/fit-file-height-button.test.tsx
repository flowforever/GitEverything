import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLayoutEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  FitFileHeightButton,
  usePrFollowFileContent,
} from "@/features/pulls/PrContinuousFiles";

const { recordDiagnostic } = vi.hoisted(() => ({ recordDiagnostic: vi.fn() }));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic }));

const key = "gitdesktop.review.follow-file-content";

function Harness({ enabled = true }: { enabled?: boolean }) {
  const [follow, toggle] = usePrFollowFileContent();
  useLayoutEffect(() => {
    if (document.activeElement?.getAttribute("role") === "radio")
      document
        .querySelector<HTMLButtonElement>(
          `[data-review-height-switch][aria-label="${follow ? "Continuous files" : "Single file"}"]`,
        )
        ?.focus();
  }, [follow]);
  return (
    <TooltipProvider>
      <FitFileHeightButton
        enabled={enabled}
        follow={follow}
        onToggle={toggle}
      />
    </TooltipProvider>
  );
}
const single = () => screen.getByRole("radio", { name: "Single file" });
const continuous = () =>
  screen.getByRole("radio", { name: "Continuous files" });

afterEach(() => {
  localStorage.removeItem(key);
  recordDiagnostic.mockClear();
  vi.restoreAllMocks();
});

it("selects the explicit persisted modes without reversing the active choice", async () => {
  const user = userEvent.setup();
  const first = render(<Harness />);
  expect(single()).toBeChecked();
  expect(single()).toHaveAttribute("tabindex", "0");
  expect(continuous()).toHaveAttribute("tabindex", "-1");
  await user.click(single());
  expect(recordDiagnostic).not.toHaveBeenCalled();
  await user.click(continuous());
  expect(continuous()).toBeChecked();
  expect(localStorage.getItem(key)).toBe("true");
  expect(recordDiagnostic.mock.calls).toEqual([
    ["file_height_continuous_started"],
    ["file_height_saved"],
  ]);
  first.unmount();
  render(<Harness />);
  expect(continuous()).toBeChecked();
  await user.click(single());
  expect(single()).toBeChecked();
  expect(localStorage.getItem(key)).toBe("false");
});

it("supports Tab, arrow, Home and End navigation, without stealing chorded arrows", async () => {
  const user = userEvent.setup();
  render(<Harness />);
  await user.tab();
  expect(single()).toHaveFocus();
  await user.keyboard("{ArrowRight}");
  expect(continuous()).toBeChecked();
  expect(continuous()).toHaveFocus();
  for (const modifier of ["Control", "Meta", "Alt", "Shift"]) {
    await user.keyboard(`{${modifier}>}{ArrowLeft}{/${modifier}}`);
    expect(continuous()).toBeChecked();
  }
  await user.keyboard("{Home}");
  expect(single()).toBeChecked();
  await user.keyboard("{End}");
  expect(continuous()).toBeChecked();
  await user.keyboard("{ArrowLeft}");
  expect(single()).toBeChecked();
});

it("refuses disabled actions without changing or logging the mode", () => {
  render(<Harness enabled={false} />);
  expect(continuous()).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(continuous());
  fireEvent.keyDown(single(), { key: "ArrowRight" });
  expect(single()).toBeChecked();
  expect(recordDiagnostic).not.toHaveBeenCalled();
});

it("logs persistence failure and falls back to the current session mode without private values", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
    throw new Error("private storage details");
  });
  render(<Harness />);
  await userEvent.click(continuous());
  expect(continuous()).toBeChecked();
  expect(recordDiagnostic.mock.calls).toEqual([
    ["file_height_continuous_started"],
    ["file_height_storage_failed"],
  ]);
});
