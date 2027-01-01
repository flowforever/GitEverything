import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordWhatsNewLaunch } from "@/features/updates/whats-new-store";
import { withAppStoreLock } from "@/lib/app-store-lock";

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  reload: vi.fn(),
  get: vi.fn(),
  set: vi.fn(),
  save: vi.fn(),
  entries: vi.fn(),
}));
vi.mock("@/lib/tauri/invoke", () => ({ invoke: mocks.invoke }));
vi.mock("@/lib/test-mode", () => ({ COLD_START: false }));
vi.mock("@/lib/plugin-store", () => ({
  memoizedStoreLoader: () => async () => ({
    get: mocks.get,
    set: mocks.set,
    save: mocks.save,
    entries: mocks.entries,
  }),
  reloadToleratingEmptyStore: mocks.reload,
}));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.get.mockResolvedValue(null);
  mocks.entries.mockResolvedValue([]);
  mocks.set.mockResolvedValue(undefined);
  mocks.save.mockResolvedValue(undefined);
  mocks.reload.mockResolvedValue(undefined);
});

describe("installed What's New strict transaction", () => {
  it.each(["busy", "error"])(
    "does not read or mutate on %s lock acquisition",
    async (failure) => {
      if (failure === "busy") mocks.invoke.mockResolvedValue(null);
      else mocks.invoke.mockRejectedValue(new Error("acquire failed"));
      await expect(
        recordWhatsNewLaunch("0.15.116", "0.15.115"),
      ).rejects.toThrow("App store lock busy");
      expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith(
        "app_store_lock_acquire",
        { store: "whats-new.json" },
      );
      expect(mocks.reload).not.toHaveBeenCalled();
      expect(mocks.get).not.toHaveBeenCalled();
      expect(mocks.set).not.toHaveBeenCalled();
      expect(mocks.save).not.toHaveBeenCalled();
    },
  );

  it("awaits the acquired lock, reload and durable save before releasing it", async () => {
    mocks.invoke.mockImplementation(async (name) =>
      name === "app_store_lock_acquire" ? "held" : undefined,
    );
    // Hold the save after setting memory: release must not overtake it.
    let finishSave!: () => void;
    mocks.save.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishSave = resolve;
        }),
    );
    const done = recordWhatsNewLaunch("0.15.116", "0.15.115");
    await vi.waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
    expect(mocks.reload.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.get.mock.invocationCallOrder[0],
    );
    expect(mocks.get.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.set.mock.invocationCallOrder[0],
    );
    finishSave();
    expect((await done).pending).toEqual({ from: "0.15.115", to: "0.15.116" });
    expect(mocks.invoke).toHaveBeenLastCalledWith("app_store_lock_release", {
      id: "held",
    });
  });

  it("retains best-effort behavior for all legacy callers not requesting a strict lock", async () => {
    mocks.invoke.mockResolvedValue(null);
    const legacy = vi.fn(async () => "saved");
    await expect(withAppStoreLock("legacy.json", legacy)).resolves.toBe(
      "saved",
    );
    expect(legacy).toHaveBeenCalledTimes(1);
  });
});
