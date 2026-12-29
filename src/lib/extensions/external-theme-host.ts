/** Host-only registry-to-appearance adapter. Persist a reference, never CSS or
 * token bytes. Exact version/digest/source-lock binding is reauthenticated. */
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  declarativeSnapshotIdentity,
  type ExtensionState,
  listExtensions,
} from "@/features/extensions/api";
import { applyExternalThemeResource } from "@/lib/theme";
import {
  decodeThemeResource,
  type ThemeResource,
} from "../../../packages/plugin-api/theme-resource.mjs";

const STORAGE_KEY = "gd-extension-theme-reference-v1";
type ThemeReference = Readonly<{
  pluginId: string;
  version: string;
  digest: string;
  lockDigest: string | null;
  resourceId: string;
}>;
type RegisteredTheme = Readonly<{
  reference: ThemeReference;
  name: string;
  resource: Readonly<ThemeResource>;
}>;
type Snapshot = Readonly<{
  available: readonly RegisteredTheme[];
  selected: RegisteredTheme | null;
  loading: boolean;
}>;
const emptySnapshot: Snapshot = Object.freeze({
  available: Object.freeze([]),
  selected: null,
  loading: false,
});
const digest = (x: unknown): x is string =>
  typeof x === "string" && x.length === 64 && /^[0-9a-f]{64}$/u.test(x);
const validSegment = (x: unknown): x is string =>
  typeof x === "string" &&
  /^[a-z0-9][a-z0-9-]{0,62}$/u.test(x) &&
  !/\s/u.test(x) &&
  !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/u.test(x);
const identityKey = (x: ThemeReference) =>
  JSON.stringify([x.pluginId, x.version, x.digest, x.lockDigest, x.resourceId]);

function parseReference(raw: string | null): ThemeReference | null {
  if (!raw || raw.length > 1024) return null;
  try {
    const r: unknown = JSON.parse(raw);
    if (!r || typeof r !== "object" || Array.isArray(r)) return null;
    const x = r as Partial<ThemeReference>;
    if (
      Object.keys(x).length !== 5 ||
      typeof x.pluginId !== "string" ||
      !x.pluginId.includes(".") ||
      x.pluginId.split(".").length !== 2 ||
      !x.pluginId.split(".").every(validSegment) ||
      x.pluginId.startsWith("giteverything.") ||
      typeof x.version !== "string" ||
      x.version.length > 64 ||
      /\s/u.test(x.version) ||
      !/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/u.test(x.version) ||
      !x.version.split(".").every((v) => Number(v) <= 0xffffffff) ||
      !digest(x.digest) ||
      !(x.lockDigest === null || digest(x.lockDigest)) ||
      !validSegment(x.resourceId)
    )
      return null;
    const reference = Object.freeze({
      pluginId: x.pluginId,
      version: x.version,
      digest: x.digest,
      lockDigest: x.lockDigest,
      resourceId: x.resourceId,
    });
    return JSON.stringify(reference) === raw ? reference : null;
  } catch {
    return null;
  }
}

export function deriveExternalThemes(
  state: ExtensionState | undefined,
): readonly RegisteredTheme[] {
  if (state?.developerMode !== true || !Array.isArray(state.plugins)) return [];
  const options: RegisteredTheme[] = [];
  const seen = new Set<string>();
  for (const plugin of state.plugins) {
    if (!plugin || typeof plugin.id !== "string" || seen.has(plugin.id))
      return [];
    seen.add(plugin.id);
    const snapshot = declarativeSnapshotIdentity(plugin);
    const c = plugin.contributes;
    if (
      !snapshot ||
      plugin.manifestSchemaVersion !== 1 ||
      plugin.enabled !== true ||
      !Array.isArray(plugin.permissions) ||
      plugin.permissions.length !== 0 ||
      !c ||
      !Array.isArray(c.themes) ||
      !c.themes.length ||
      c.themes.length > 8 ||
      Object.keys(c).some(
        (key) => !["reviewProfiles", "views", "themes"].includes(key),
      ) ||
      (c.reviewProfiles !== undefined &&
        (!Array.isArray(c.reviewProfiles) || c.reviewProfiles.length !== 0)) ||
      (c.views !== undefined &&
        (!Array.isArray(c.views) || c.views.length !== 0)) ||
      typeof plugin.displayName !== "string" ||
      !plugin.displayName.trim() ||
      new TextEncoder().encode(plugin.displayName).length > 120 ||
      /[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(plugin.displayName) ||
      !snapshot.id.split(".").every(validSegment) ||
      snapshot.id.split(".")[0] !== plugin.publisher ||
      snapshot.id.split(".").length !== 2 ||
      plugin.publisher === "giteverything" ||
      !digest(snapshot.expectedDigest) ||
      !(
        snapshot.expectedLockDigest === null ||
        digest(snapshot.expectedLockDigest)
      )
    )
      continue;
    const decoded = c.themes.map(decodeThemeResource);
    // Reject the entire package resource list if one row is invalid or
    // ambiguous; never pick the first duplicate ID.
    if (
      decoded.some((x) => x === null) ||
      new Set(decoded.map((x) => x?.id)).size !== decoded.length
    )
      continue;
    for (const resource of decoded) {
      if (!resource) continue;
      const reference = Object.freeze({
        pluginId: snapshot.id,
        version: snapshot.version,
        digest: snapshot.expectedDigest,
        lockDigest: snapshot.expectedLockDigest,
        resourceId: resource.id,
      });
      options.push(
        Object.freeze({ reference, name: plugin.displayName, resource }),
      );
    }
  }
  return Object.freeze(options);
}

type Dependencies = {
  read: () => Promise<ExtensionState>;
  apply: (theme: unknown) => void;
  get: () => string | null;
  set: (value: string | null) => void;
};
export function createExternalThemeHost(deps: Dependencies) {
  let generation = 0;
  let pending: ThemeReference | null = null;
  let state: Snapshot = emptySnapshot;
  const listeners = new Set<() => void>();
  const send = (s: Snapshot) => {
    state = Object.freeze(s);
    for (const fn of listeners) fn();
  };
  const persist = (reference: ThemeReference | null) => {
    try {
      deps.set(reference === null ? null : JSON.stringify(reference));
    } catch {
      /* session-only */
    }
  };
  const fromStorage = () => {
    try {
      const raw = deps.get();
      const reference = parseReference(raw);
      if (raw !== null && !reference) persist(null);
      return reference;
    } catch {
      return null;
    }
  };
  function clear() {
    generation++;
    pending = null;
    deps.apply(null);
    persist(null);
    send({ ...state, selected: null, loading: false });
  }
  function invalidate() {
    generation++;
    deps.apply(null);
    send({ available: [], selected: null, loading: false });
  }
  async function refresh(selection = pending): Promise<boolean> {
    const ticket = ++generation;
    deps.apply(null); // fail closed before the async authority read
    send({ available: [], selected: null, loading: true });
    try {
      const available = deriveExternalThemes(await deps.read());
      if (ticket !== generation) return false;
      const selected =
        selection === null
          ? null
          : (available.find(
              (x) => identityKey(x.reference) === identityKey(selection),
            ) ?? null);
      pending = selected?.reference ?? null;
      if (selection !== null) persist(pending); // revoked, removed or changed: drop the old exact reference
      deps.apply(selected?.resource ?? null);
      send({ available, selected, loading: false });
      return selected !== null;
    } catch {
      if (ticket === generation)
        send({ available: [], selected: null, loading: false });
      return false;
    }
  }
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    clear,
    invalidate,
    restoreSelection: () => {
      pending = fromStorage();
      return refresh();
    },
    refresh: () => refresh(),
    select: (selection: ThemeReference) => {
      const target = state.available.find(
        (x) => identityKey(x.reference) === identityKey(selection),
      );
      return target ? refresh(target.reference) : Promise.resolve(false);
    },
  };
}

const controller = createExternalThemeHost({
  read: listExtensions,
  apply: applyExternalThemeResource,
  get: () => localStorage.getItem(STORAGE_KEY),
  set: (value) =>
    value === null
      ? localStorage.removeItem(STORAGE_KEY)
      : localStorage.setItem(STORAGE_KEY, value),
});
export const externalThemeHost = controller;
let started = false;
export function initExternalThemeHost(): void {
  if (started || !isTauri()) return;
  started = true;
  // No active external theme if the authoritative registry subscription fails.
  let live = false;
  const refresh = () => {
    if (live) void controller.refresh();
  };
  const restoreSelection = () => {
    if (live) void controller.restoreSelection();
  };
  window.addEventListener("focus", refresh);
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) restoreSelection();
  });
  void listen("extensions-registry-changed", refresh)
    .then(() => {
      live = true;
      restoreSelection();
    })
    .catch(() => controller.invalidate());
}
