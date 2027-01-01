import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { showWhatsNew, WhatsNew } from "@/features/updates/WhatsNew";
import {
  acknowledgeHistory,
  cacheHistory,
  observeLaunch,
  type WhatsNewState,
} from "@/features/updates/whats-new-state";

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  launch: vi.fn(),
  save: vi.fn(),
  ack: vi.fn(),
  open: vi.fn(),
}));
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.15.116" }));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => true,
  invoke: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: mocks.open }));
vi.mock("@/lib/app-display-name", () => ({ appDisplayName: "GitEverything" }));
vi.mock("@/lib/settings/queries", () => ({
  useSettings: () => ({ data: { lastSeenVersion: "0.15.114" } }),
}));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: vi.fn() }));
vi.mock("@/features/updates/whats-new-store", () => ({
  recordWhatsNewLaunch: mocks.launch,
  saveCompleteWhatsNew: mocks.save,
  acknowledgeWhatsNew: mocks.ack,
}));
vi.mock("@/features/updates/release-history", async (original) => ({
  ...(await original<typeof import("@/features/updates/release-history")>()),
  loadReleaseHistory: mocks.load,
}));
const notes = [
  {
    version: "0.15.116",
    body: "# GitEverything 0.15.116\n## Added\n- New behavior\n## Fixed\n- <img src=bad> not interpreted",
  },
  {
    version: "0.15.115",
    body: "# GitEverything 0.15.115\n## Changed\n- Earlier behavior",
  },
];
let state: WhatsNewState;
beforeEach(() => {
  state = observeLaunch("0.15.116", null, "0.15.114");
  mocks.launch.mockImplementation(async () => state);
  mocks.save.mockImplementation(async (history) => {
    state = cacheHistory(state, history);
    return state;
  });
  mocks.ack.mockImplementation(async (range) => {
    state = acknowledgeHistory(state, range);
    return state;
  });
  mocks.load.mockResolvedValue({ notes, recentOnly: false });
  mocks.open.mockResolvedValue(undefined);
});
describe("installed release What's New dialog", () => {
  it("shows the complete skipped range, renders notes as text, and saves acknowledgement only on Continue", async () => {
    render(<WhatsNew />);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("0.15.114")).toBeTruthy();
    expect(await within(dialog).findByText("Earlier behavior")).toBeTruthy();
    expect(
      within(dialog).getByText("<img src=bad> not interpreted"),
    ).toBeTruthy();
    expect(dialog.querySelector("img")).toBeNull();
    expect(mocks.ack).not.toHaveBeenCalled();
    fireEvent.click(
      await within(dialog).findByRole("button", { name: "Continue" }),
    );
    await waitFor(() => expect(mocks.ack).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(state.acknowledgedVersion).toBe("0.15.116");
    act(() => showWhatsNew());
    expect(await screen.findByText("Earlier behavior")).toBeTruthy();
    expect(mocks.load).toHaveBeenCalledTimes(1);
  });
  it("retains incomplete and failed notes as unread while allowing retry", async () => {
    mocks.load.mockResolvedValueOnce({ notes: [notes[0]], recentOnly: true });
    render(<WhatsNew />);
    expect(
      await screen.findByText(
        "The full update history is unavailable. These updates have not been marked as read.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Later" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.ack).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    act(() => showWhatsNew());
    expect(await screen.findByText("Earlier behavior")).toBeTruthy();
    expect(mocks.load).toHaveBeenCalledTimes(2);
  });
  it("does not mark a history read when storage acknowledgement fails", async () => {
    mocks.ack.mockRejectedValueOnce(new Error("save failed"));
    render(<WhatsNew />);
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not save update history",
    );
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(state.acknowledgedVersion).toBeNull();
  });
  it("does not open a new-install dialog and provides explicit release history access", async () => {
    state = observeLaunch("0.15.116", null, "");
    render(<WhatsNew />);
    await waitFor(() => expect(mocks.launch).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => showWhatsNew());
    await waitFor(() =>
      expect(mocks.open).toHaveBeenCalledWith(
        "https://github.com/flowforever/GitEverything/releases",
      ),
    );
    expect(mocks.load).not.toHaveBeenCalled();
  });
});
