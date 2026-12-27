import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storeLoadOptions } from "@/lib/plugin-store";

const OLD = "/fixture/old/checkout";
const NEW = "/fixture/new/checkout";
const OLD_ID = OLD + "/.git";
const NEW_ID = NEW + "/.git";
const OTHER_ID = "/fixture/foreign/.git";
const WATCH = "https://git.example.test/team/repo/-/merge_requests/42";
type Data = Record<string, unknown>;
type Files = Record<string, Data>;
const native = vi.hoisted(() => ({
  disk: {} as Files,
  cache: {} as Files,
  lockByFile: new Map<string, string>(),
  saveAttempts: [] as string[],
  saves: [] as string[],
  writes: [] as string[],
  corrupt: new Set<string>(),
  failSave: new Set<string>(),
  lockErrors: [] as string[],
}));
vi.mock("@/lib/tauri/invoke", () => ({
  invoke: async (
    command: string,
    args: { repoPath?: string; store?: string; id?: string },
  ) => {
    if (command === "git_repo_identity" && args.repoPath === NEW) return NEW_ID;
    if (command === "app_store_lock_acquire" && args.store) {
      if (native.lockByFile.has(args.store)) {
        native.lockErrors.push("duplicate acquire " + args.store);
        throw new Error("duplicate lock");
      }
      const id = "fixture-" + args.store;
      native.lockByFile.set(args.store, id);
      return id;
    }
    if (command === "app_store_lock_release") {
      const row = [...native.lockByFile].find(([, id]) => id === args.id);
      if (!row) {
        native.lockErrors.push("unowned release");
        throw new Error("unowned release");
      }
      native.lockByFile.delete(row[0]);
      return;
    }
    throw new Error("Unexpected native command " + command);
  },
}));

// Real JS store plugin over independent synthetic disk/cache files. A failed
// save leaves disk unchanged; rollback must reload it, not clear other files.
function mockStores() {
  const filesByRid = new Map<number, string>();
  mockIPC((command, payload) => {
    const a = (payload ?? {}) as {
      path?: string;
      rid?: number;
      key?: string;
      value?: unknown;
      options?: unknown;
      ignoreDefaults?: boolean;
    };
    if (command === "plugin:store|load") {
      const file = a.path!;
      expect(a.options).toEqual(storeLoadOptions(file));
      const old = [...filesByRid].find(([, f]) => f === file);
      if (old) return old[0];
      const rid = filesByRid.size + 1;
      filesByRid.set(rid, file);
      native.cache[file] = structuredClone(native.disk[file] ?? {});
      return rid;
    }
    const file = filesByRid.get(a.rid!);
    if (!file) throw new Error("Unknown synthetic resource");
    const cache = native.cache[file];
    const key = a.key ?? "";
    switch (command) {
      case "plugin:store|get":
        return [structuredClone(cache[key]), Object.hasOwn(cache, key)];
      case "plugin:store|keys":
        return Object.keys(cache);
      case "plugin:store|entries":
        return Object.entries(structuredClone(cache));
      case "plugin:store|reload":
        if (native.corrupt.has(file))
          throw new Error(
            "Failed to deserialize store. EOF while parsing an object at line 1 column 7",
          );
        if (!native.disk[file])
          throw new Error("No such file or directory (os error 2)");
        native.cache[file] = a.ignoreDefaults
          ? structuredClone(native.disk[file])
          : { ...cache, ...structuredClone(native.disk[file]) };
        return;
    }
    if (!native.lockByFile.has(file)) {
      native.lockErrors.push(command + " outside lock " + file);
      throw new Error("unlocked write");
    }
    native.writes.push(file + ":" + command);
    switch (command) {
      case "plugin:store|set":
        cache[key] = structuredClone(a.value);
        return;
      case "plugin:store|delete": {
        const has = Object.hasOwn(cache, key);
        delete cache[key];
        return has;
      }
      case "plugin:store|clear":
        native.cache[file] = {};
        return;
      case "plugin:store|save":
        native.saveAttempts.push(file);
        if (native.failSave.delete(file)) throw new Error("Fixture disk full");
        native.disk[file] = structuredClone(cache);
        native.saves.push(file);
        return;
      default:
        throw new Error("Unknown synthetic store command " + command);
    }
  });
}
const local = (id: string, body: string) => ({ id, body });
const oldChat = {
  id: "same-session",
  repoPath: OLD,
  mr: { host: "git.example.test", repoFullName: "team/repo", number: 42 },
  nativeSessionId: "native-42",
  turns: [{ prompt: "original", answer: "preserve" }],
};
const otherChat = {
  ...oldChat,
  id: "unrelated",
  repoPath: "/fixture/foreign",
  nativeSessionId: "native-foreign",
};
const oldRepo = {
  path: OLD,
  name: "checkout",
  alias: "Legacy alias",
  pinned: true,
  lastOpenedAt: "2026-01-01T00:00:00Z",
  reviewOrigin: "git.example.test/team/repo",
};
const otherRepo = { ...oldRepo, path: "/fixture/foreign", alias: "Foreign" };
function seed(): Files {
  return {
    "settings.json": {
      settings: {
        theme: "dark",
        uiLanguage: "en",
        zoom: 1.1,
        recentRepos: [oldRepo, otherRepo],
        myWorkWatchedMergeRequests: [WATCH],
      },
      unknownLegacy: { retain: "sentinel" },
    },
    "local-prs.json": {
      [OLD_ID]: [local("same", "old loses"), local("legacy-id", "identity")],
      [OLD]: [local("legacy-raw", "raw")],
      [NEW_ID]: [local("same", "new wins")],
      [OTHER_ID]: [local("foreign", "untouched")],
    },
    "pr-review-drafts.json": {
      [OLD_ID]: { "origin#42": ["old"], "upstream#42": ["upstream"] },
      [OLD]: { "origin#43": ["raw"] },
      [NEW_ID]: { "origin#42": ["new"] },
      [OTHER_ID]: { "origin#42": ["foreign"] },
    },
    "review-notes.json": {
      [OLD_ID]: { branch: { body: "recoverable old bytes" } },
    },
    "repo-lens.json": {
      [OLD_ID]: "origin",
      [NEW_ID]: "upstream",
      [OTHER_ID]: "foreign",
    },
    "automations.json": {
      config: {
        repos: {
          [OLD_ID]: { enabled: false },
          [NEW_ID]: { enabled: true },
          [OTHER_ID]: { enabled: false },
        },
        global: { sentinel: 42 },
      },
    },
    "mr-chats.json": { chats: [oldChat, otherChat] },
    "scripts.json": { config: { tasks: [] } },
  };
}
beforeEach(() => {
  vi.resetModules();
  native.disk = structuredClone(seed());
  native.cache = {};
  native.lockByFile.clear();
  native.saveAttempts = [];
  native.saves = [];
  native.writes = [];
  native.corrupt.clear();
  native.failSave.clear();
  native.lockErrors = [];
  mockStores();
});
afterEach(clearMocks);
const imports = async () => ({
  ...(await import("@/lib/settings/api")),
  ...(await import("@/lib/repo-data-migration")),
});
describe("supported profile migration contract", () => {
  it("migrates exact registered repository identity and Review records while preserving newer collisions Watch preferences and saved MR session", async () => {
    const { relocateRecentRepo, migrateRepoData } = await imports();
    const changed = await relocateRecentRepo(OLD, NEW);
    expect(changed?.recentRepos).toEqual([
      { ...oldRepo, path: NEW },
      otherRepo,
    ]);
    expect(changed?.myWorkWatchedMergeRequests).toEqual([WATCH]);
    expect(changed?.theme).toBe("dark");
    expect(changed?.zoom).toBe(1.1);
    await migrateRepoData(OLD, NEW);
    expect(native.disk["settings.json"].unknownLegacy).toEqual({
      retain: "sentinel",
    });
    expect(native.disk["local-prs.json"]).toEqual({
      [NEW_ID]: [
        local("same", "new wins"),
        local("legacy-id", "identity"),
        local("legacy-raw", "raw"),
      ],
      [OTHER_ID]: [local("foreign", "untouched")],
    });
    expect(native.disk["pr-review-drafts.json"]).toEqual({
      [NEW_ID]: {
        "origin#42": ["new"],
        "upstream#42": ["upstream"],
        "origin#43": ["raw"],
      },
      [OTHER_ID]: { "origin#42": ["foreign"] },
    });
    expect(native.disk["repo-lens.json"]).toEqual({
      [NEW_ID]: "upstream",
      [OTHER_ID]: "foreign",
    });
    expect(native.disk["automations.json"]).toEqual({
      config: {
        repos: { [NEW_ID]: { enabled: true }, [OTHER_ID]: { enabled: false } },
        global: { sentinel: 42 },
      },
    });
    expect(native.disk["mr-chats.json"]).toEqual({
      chats: [{ ...oldChat, repoPath: NEW }, otherChat],
    });
    const before = structuredClone(native.disk);
    const saves = [...native.saveAttempts];
    await migrateRepoData(OLD, NEW);
    expect(native.disk).toEqual(before);
    expect(native.saveAttempts).toEqual(saves);
    expect(native.lockErrors).toEqual([]);
    expect(native.lockByFile.size).toBe(0);
    expect(native.saves.filter((f) => f === "mr-chats.json")).toHaveLength(1);
    expect(native.saves.filter((f) => f === "scripts.json")).toHaveLength(0);
  });
  it("preserves unreadable and failed-save store snapshots while migrating healthy sibling stores without an unlocked or duplicate migration write", async () => {
    const { relocateRecentRepo, migrateRepoData } = await imports();
    const before = structuredClone(native.disk);
    native.corrupt.add("review-notes.json");
    native.failSave.add("pr-review-drafts.json");
    await relocateRecentRepo(OLD, NEW);
    await migrateRepoData(OLD, NEW);
    expect(native.disk["review-notes.json"]).toEqual(
      before["review-notes.json"],
    );
    expect(native.disk["pr-review-drafts.json"]).toEqual(
      before["pr-review-drafts.json"],
    );
    expect(native.cache["pr-review-drafts.json"]).toEqual(
      before["pr-review-drafts.json"],
    );
    expect(
      native.writes.filter((s) => s.startsWith("review-notes.json:")),
    ).toEqual([]);
    // The failed mutation followed by one restoring save of unchanged bytes.
    expect(
      native.saveAttempts.filter((f) => f === "pr-review-drafts.json"),
    ).toHaveLength(2);
    expect(
      native.saves.filter((f) => f === "pr-review-drafts.json"),
    ).toHaveLength(1);
    expect(native.disk["local-prs.json"][NEW_ID]).toEqual([
      local("same", "new wins"),
      local("legacy-id", "identity"),
      local("legacy-raw", "raw"),
    ]);
    expect(native.disk["mr-chats.json"]).toEqual({
      chats: [{ ...oldChat, repoPath: NEW }, otherChat],
    });
    expect(native.saves.filter((f) => f === "mr-chats.json")).toHaveLength(1);
    expect(native.lockErrors).toEqual([]);
    expect(native.lockByFile.size).toBe(0);
  });
});
