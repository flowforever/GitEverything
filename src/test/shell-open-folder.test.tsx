import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useShellOpenFolder } from "@/features/repository/useShellOpenFolder";

const bridge = vi.hoisted(() => ({
  invoke: vi.fn(),
  listen: vi.fn(),
  open: vi.fn(),
  unlisten: vi.fn(),
  diagnostic: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: bridge.invoke,
  isTauri: () => true,
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: bridge.listen }));
vi.mock("@/lib/diagnostics", () => ({ recordDiagnostic: bridge.diagnostic }));
vi.mock("@/features/repository/useOpenRepoByPath", () => ({
  useOpenRepoByPath: () => bridge.open,
}));

describe("opening a folder from the system", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    bridge.listen.mockResolvedValue(bridge.unlisten);
    bridge.invoke.mockResolvedValue(null);
    bridge.open.mockResolvedValue(true);
  });

  it("waits until Git is ready then consumes the cold request after subscribing", async () => {
    const path = "C:\\Repos\\Review 中文\\.";
    bridge.invoke.mockResolvedValueOnce(path);
    const view = renderHook(({ ready }) => useShellOpenFolder(ready), {
      initialProps: { ready: false },
    });
    expect(bridge.invoke).not.toHaveBeenCalled();
    view.rerender({ ready: true });
    await waitFor(() =>
      expect(bridge.open).toHaveBeenCalledWith(path, "picker"),
    );
    expect(bridge.listen.mock.invocationCallOrder[0]).toBeLessThan(
      bridge.invoke.mock.invocationCallOrder[0],
    );
    expect(bridge.invoke).toHaveBeenCalledWith("take_shell_open_folder");
  });

  it("opens the selected checkout when the app is already running", async () => {
    const view = renderHook(() => useShellOpenFolder(true));
    await waitFor(() => expect(bridge.invoke).toHaveBeenCalledTimes(1));
    const callback = bridge.listen.mock.calls[0]?.[1] as () => void;
    bridge.invoke.mockResolvedValueOnce("/Repos/review worktree/src");
    callback();
    await waitFor(() =>
      expect(bridge.open).toHaveBeenCalledExactlyOnceWith(
        "/Repos/review worktree/src",
        "picker",
      ),
    );
    view.unmount();
    await waitFor(() => expect(bridge.unlisten).toHaveBeenCalledTimes(1));
    callback();
    expect(bridge.invoke).toHaveBeenCalledTimes(2);
  });

  it("logs a declined checkout open without leaking the selected folder", async () => {
    bridge.invoke.mockResolvedValueOnce("/private/not-a-repository");
    bridge.open.mockResolvedValueOnce(false);
    renderHook(() => useShellOpenFolder(true));
    await waitFor(() =>
      expect(bridge.diagnostic.mock.calls).toEqual([
        ["shell_folder_open_started"],
        ["shell_folder_open_not_requested"],
      ]),
    );
  });

  it("logs a failed bridge call without exposing its error payload", async () => {
    bridge.invoke.mockRejectedValueOnce(new Error("private path"));
    renderHook(() => useShellOpenFolder(true));
    await waitFor(() =>
      expect(bridge.diagnostic).toHaveBeenCalledExactlyOnceWith(
        "shell_folder_api_failed",
      ),
    );
    expect(bridge.open).not.toHaveBeenCalled();
  });

  it("records an accepted open request", async () => {
    bridge.invoke.mockResolvedValueOnce("/repo");
    renderHook(() => useShellOpenFolder(true));
    await waitFor(() =>
      expect(bridge.diagnostic.mock.calls).toEqual([
        ["shell_folder_open_started"],
        ["shell_folder_open_requested"],
      ]),
    );
  });
});
