import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  loadSettings,
  setRepoAlias,
  subscribeSettingsWritten,
} from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";

// Only the native disk store and advisory-lock IPC are synthetic. The
// production loader, heal, strict reload, mutation queue and rollback are real.
type Disk = Record<string, unknown>;
const native = vi.hoisted(() => ({
  disk: {} as Disk,
  cache: {} as Disk,
  calls: [] as string[],
  reloadError: undefined as Error | undefined,
  saveError: undefined as Error | undefined,
}));
vi.mock("@tauri-apps/plugin-store", () => ({
  load: async (file: string, options: unknown) => {
    expect(file).toBe("settings.json");
    expect(options).toEqual({ autoSave: false, defaults: {} });
    return {
      get: async (key: string) => structuredClone(native.cache[key]),
      entries: async () => Object.entries(structuredClone(native.cache)),
      set: async (key: string, value: unknown) => {
        native.calls.push("set:" + key);
        native.cache[key] = structuredClone(value);
      },
      clear: async () => {
        native.calls.push("clear");
        native.cache = {};
      },
      reload: async (options: unknown) => {
        native.calls.push("reload");
        expect(options).toEqual({ ignoreDefaults: true });
        if (native.reloadError) throw native.reloadError;
        native.cache = structuredClone(native.disk);
      },
      save: async () => {
        native.calls.push("save");
        if (native.saveError) {
          const error = native.saveError;
          native.saveError = undefined;
          throw error;
        }
        native.disk = structuredClone(native.cache);
      },
    };
  },
}));
vi.mock("@/lib/tauri/invoke", () => ({
  invoke: async (command: string, args: unknown) => {
    native.calls.push(command);
    if (command === "app_store_lock_acquire") {
      expect(args).toEqual({ store: "settings.json" });
      return "fixture-lock";
    }
    if (command === "app_store_lock_release") {
      expect(args).toEqual({ id: "fixture-lock" });
      return;
    }
    throw new Error("unexpected fixture command " + command);
  },
}));
const origin = "git.example.test/group/repo";
const watched = "https://git.example.test/group/repo/-/merge_requests/4";
const repoA = {
  path: "/fixture/repo",
  name: "repo",
  lastOpenedAt: "2026-01-01T00:00:00Z",
  alias: "Saved alias",
  pinned: true,
  owner: "group",
  host: "git.example.test",
  reviewOrigin: origin,
  reviewDefaultFor: origin,
};
const repoB = {
  ...repoA,
  path: "/fixture/another",
  alias: "Other alias",
  pinned: false,
  reviewDefaultFor: undefined,
};
const old = () => ({
  theme: "dark",
  recentRepos: [repoA, repoB],
  myWorkWatchedMergeRequests: [watched, "  " + watched, 1, ""],
  myWorkTeamLabels: [" team ", "team", null, ""],
});
beforeEach(() => {
  native.disk = {
    settings: structuredClone(old()),
    "unrecognized-legacy-record": { retain: "exact bytes represented at IPC" },
  };
  native.cache = structuredClone(native.disk);
  native.calls = [];
  native.reloadError = undefined;
  native.saveError = undefined;
});
describe("legacy settings preservation contract", () => {
  it("heals missing preferences and malformed optional list entries without rewriting the legacy settings or altering exact saved repositories", async () => {
    const original = structuredClone(native.disk);
    const saved = await loadSettings();
    expect(saved.theme).toBe("dark");
    expect(saved.uiLanguage).toBe(DEFAULT_SETTINGS.uiLanguage);
    expect(saved.myWorkIncludeGitHub).toBe(true);
    expect(saved.myWorkCustomFilters).toEqual([]);
    expect(saved.myWorkWatchedMergeRequests).toEqual([watched]);
    expect(saved.myWorkTeamLabels).toEqual(["team"]);
    expect(saved.recentRepos).toEqual([repoA, repoB]);
    expect(native.disk).toEqual(original);
    expect(native.cache).toEqual(original);
    expect(native.calls).toEqual([]);
  });
  it("refuses nonempty truncated or unreadable settings before staging any mutation and recovers only after a valid reread", async () => {
    const original = structuredClone(native.disk);
    const heard: unknown[] = [];
    const stop = subscribeSettingsWritten((s) => heard.push(s));
    try {
      for (const error of [
        new Error(
          "Failed to deserialize store. EOF while parsing an object at line 1 column 7",
        ),
        new Error("Permission denied (os error 13)"),
      ]) {
        native.reloadError = error;
        await expect(setRepoAlias(repoA.path, "Should not save")).rejects.toBe(
          error,
        );
        expect(native.disk).toEqual(original);
        expect(native.cache).toEqual(original);
        expect(heard).toEqual([]);
        expect(native.calls).not.toContain("set:settings");
        expect(native.calls).not.toContain("save");
        expect(native.calls).not.toContain("clear");
      }
      native.reloadError = undefined;
      const next = await setRepoAlias(repoA.path, "Recovered alias");
      expect(next.recentRepos).toEqual([
        { ...repoA, alias: "Recovered alias" },
        repoB,
      ]);
      expect(next.myWorkWatchedMergeRequests).toEqual([watched]);
      expect(native.disk["unrecognized-legacy-record"]).toEqual(
        original["unrecognized-legacy-record"],
      );
      expect(heard).toHaveLength(1);
      expect(await loadSettings()).toEqual(next);
    } finally {
      stop();
    }
  });
  it("rolls a failed forced save back to the last valid disk snapshot without publishing a failed alias or clearing sibling records", async () => {
    const original = structuredClone(native.disk);
    const heard: unknown[] = [];
    const stop = subscribeSettingsWritten((s) => heard.push(s));
    try {
      const failure = new Error("disk full");
      native.saveError = failure;
      await expect(setRepoAlias(repoA.path, "Failed alias")).rejects.toBe(
        failure,
      );
      expect(native.calls).toContain("set:settings");
      expect(native.disk).toEqual(original);
      expect(native.cache).toEqual(original);
      expect(native.calls).not.toContain("clear");
      expect(heard).toEqual([]);
      const reread = await loadSettings();
      expect(reread.recentRepos).toEqual([repoA, repoB]);
      const saved = await setRepoAlias(repoA.path, "Retry alias");
      expect(saved.recentRepos).toEqual([
        { ...repoA, alias: "Retry alias" },
        repoB,
      ]);
      expect(heard).toHaveLength(1);
      expect((await loadSettings()).recentRepos).toEqual(saved.recentRepos);
    } finally {
      stop();
    }
  });
  it("bootstraps a provably absent settings file without discarding the existing in-memory snapshot or other saved keys", async () => {
    const oldCache = structuredClone(native.cache);
    native.disk = {};
    native.reloadError = new Error("No such file or directory (os error 2)");
    const next = await setRepoAlias(repoA.path, "First save");
    expect(next.recentRepos).toEqual([
      { ...repoA, alias: "First save" },
      repoB,
    ]);
    expect(next.myWorkWatchedMergeRequests).toEqual([watched]);
    expect(native.disk["unrecognized-legacy-record"]).toEqual(
      oldCache["unrecognized-legacy-record"],
    );
    expect(native.calls).not.toContain("clear");
    expect(native.calls.filter((s) => s === "save")).toHaveLength(1);
  });
});
