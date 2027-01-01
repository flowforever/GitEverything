// Verify the shared persisted navigation preference through the actual settings API
// with a simulated store and serialized write chain.
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type AppSettings,
  loadSettings,
  saveDiffNavigation,
  saveSettingsMerged,
} from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";

// One in-memory settings.json behind the settings chain's seams: the lock and
// the rollback just run, and the next forced save can be made to fail.
const disk = vi.hoisted(() => ({
  settings: undefined as unknown,
  failNextSave: false,
}));
vi.mock("@/lib/plugin-store", () => {
  const store = {
    get: async () => structuredClone(disk.settings),
    set: async (_key: string, value: unknown) => {
      disk.settings = structuredClone(value);
    },
    save: async () => {
      if (!disk.failNextSave) return;
      disk.failNextSave = false;
      throw new Error("disk full");
    },
  };
  return {
    memoizedStoreLoader: () => async () => store,
    reloadToleratingEmptyStore: async () => undefined,
  };
});
vi.mock("@/lib/tauri/invoke", () => ({
  invoke: async (_cmd: string, { paths }: { paths: string[] }) =>
    paths.map((path) => {
      if (path === "C:/work/checkout" || path === "c:\\work\\checkout")
        return "windows:checkout";
      if (path === "/insensitive/Project" || path === "/insensitive/project")
        return "macos:checkout";
      return null;
    }),
}));
vi.mock("@/lib/app-store-lock", () => ({
  withAppStoreLock: (_file: string, fn: () => Promise<unknown>) => fn(),
}));
vi.mock("@/lib/plugin-store-rollback", () => ({
  writeWithRollback: (_store: unknown, fn: () => Promise<unknown>) => fn(),
}));

const base = (): AppSettings => ({
  ...structuredClone(DEFAULT_SETTINGS),
  bitbucketTokenExpiresAt: null,
});

beforeEach(() => {
  disk.settings = base();
  disk.failNextSave = false;
});

import {
  DEFAULT_DIFF_NAVIGATION,
  diffNavigationPreset,
  healDiffNavigation,
} from "@/lib/settings/diff-navigation-profile";

describe("global diff navigation persistence", () => {
  it("heals absent settings to the approved exact default and does not mutate defaults", async () => {
    disk.settings = {};
    const current = (await loadSettings()).diffNavigation;
    expect(current).toEqual(DEFAULT_DIFF_NAVIGATION);
    expect(current?.showCue).toBe(false);
    expect(current?.commitRelease).toBe(false);
    expect(current?.shortFill).toBe(150);
    expect(current?.release).toBe(40);
    expect(current?.distance).toBe(200);
    expect(current?.slideMs).toBe(360);
  });
  it("retains the chosen preset and custom values across disk JSON round trip", async () => {
    await saveDiffNavigation({ preset: "sensitive" });
    expect((await loadSettings()).diffNavigation).toEqual(
      diffNavigationPreset("sensitive"),
    );
    await saveDiffNavigation({ patch: { distance: 177, showCue: true } });
    const saved = (await loadSettings()).diffNavigation;
    disk.settings = JSON.parse(JSON.stringify(disk.settings));
    expect((await loadSettings()).diffNavigation).toEqual(saved);
    expect(saved).toMatchObject({
      preset: "custom",
      distance: 177,
      showCue: true,
      release: 40,
      shortFill: 150,
      slideMs: 280,
    });
  });
  it("serialized patches from separate readers preserve unrelated fields", async () => {
    await Promise.all([
      saveDiffNavigation({ patch: { distance: 240 } }),
      saveDiffNavigation({ patch: { shortFill: 175 } }),
      saveDiffNavigation({ patch: { slide: false } }),
    ]);
    expect((await loadSettings()).diffNavigation).toMatchObject({
      preset: "custom",
      distance: 240,
      shortFill: 175,
      slide: false,
    });
  });
  it("a stale bulk Settings Save cannot overwrite the latest diff preference", async () => {
    const stale = await loadSettings();
    await saveDiffNavigation({ preset: "steady" });
    await saveDiffNavigation({ patch: { showCue: true } });
    await saveSettingsMerged({ ...stale, editHistoryOrder: "oldest-first" });
    expect((await loadSettings()).diffNavigation).toMatchObject({
      preset: "custom",
      distance: 260,
      showCue: true,
    });
    expect((await loadSettings()).editHistoryOrder).toBe("oldest-first");
  });
  it("heals invalid and unknown values without leaving unusable controls", () => {
    expect(
      healDiffNavigation({
        preset: "balanced",
        distance: -5,
        release: "60",
        shortFill: 900,
        commitRelease: "yes",
        slideMs: Infinity,
      }),
    ).toMatchObject({
      preset: "custom",
      distance: 30,
      release: 40,
      shortFill: 200,
      commitRelease: false,
      slideMs: 360,
    });
    expect(
      healDiffNavigation(healDiffNavigation({ preset: "steady" })),
    ).toEqual(diffNavigationPreset("steady"));
  });
});
