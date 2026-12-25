import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { useWorkTabLayout } from "@/features/mywork/work-tab-layout";
import { WorkTabLayoutPicker } from "@/features/settings/WorkTabLayoutPicker";
import { recordDiagnostic } from "@/lib/diagnostics";

vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: vi.fn() }));

const KEY = "giteverything.work-tab-layout";
afterEach(() => {
  cleanup();
  localStorage.removeItem(KEY);
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function Harness() {
  const layout = useWorkTabLayout();
  return (
    <>
      <WorkTabLayoutPicker mode={layout.mode} onSelect={layout.selectMode} />
      <button type="button" onClick={layout.cycleLayout}>
        Cycle layout
      </button>
      <output aria-label="Active mode">{layout.mode}</output>
    </>
  );
}

it("selects the existing layout and synchronizes the titlebar cycle with persisted choices", async () => {
  localStorage.setItem(
    KEY,
    JSON.stringify({
      vertical: true,
      railCollapsed: false,
      railWidth: 312,
      queuesCollapsed: true,
    }),
  );
  const user = userEvent.setup();
  const view = render(<Harness />);
  expect(
    screen.getByRole("radio", { name: "Expanded vertical tabs" }),
  ).toBeChecked();
  await user.click(
    screen.getByRole("radio", { name: "Compact vertical tabs" }),
  );
  expect(screen.getByLabelText("Active mode")).toHaveTextContent("compact");
  expect(JSON.parse(localStorage.getItem(KEY) ?? "{}")).toEqual({
    vertical: true,
    railCollapsed: true,
    railWidth: 312,
    queuesCollapsed: true,
  });
  expect(recordDiagnostic).toHaveBeenNthCalledWith(
    1,
    "work_layout_compact_started",
  );
  expect(recordDiagnostic).toHaveBeenNthCalledWith(2, "work_layout_saved");
  await user.click(screen.getByRole("button", { name: "Cycle layout" }));
  expect(screen.getByRole("radio", { name: "Horizontal tabs" })).toBeChecked();
  await user.click(
    screen.getByRole("radio", { name: "Expanded vertical tabs" }),
  );
  view.unmount();
  render(<Harness />);
  expect(
    screen.getByRole("radio", { name: "Expanded vertical tabs" }),
  ).toBeChecked();
  expect(JSON.parse(localStorage.getItem(KEY) ?? "{}").railWidth).toBe(312);
}, 15000);

it("keeps the selected mode in this window and logs a bounded storage failure", async () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("private test data");
  });
  const user = userEvent.setup();
  render(<Harness />);
  await user.click(
    screen.getByRole("radio", { name: "Compact vertical tabs" }),
  );
  expect(
    screen.getByRole("radio", { name: "Compact vertical tabs" }),
  ).toBeChecked();
  expect(recordDiagnostic).toHaveBeenCalledWith("work_layout_compact_started");
  expect(recordDiagnostic).toHaveBeenCalledWith("work_layout_save_failed");
}, 15000);
