// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ExtensionState,
  type ExtensionSummary,
  listExtensions,
} from "@/features/extensions/api";
import { AppearanceSection } from "@/features/settings/AppearanceSection";
import {
  createExternalThemeHost,
  deriveExternalThemes,
  externalThemeHost,
} from "@/lib/extensions/external-theme-host";
import { loadSettings, saveSettingsPatch } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import {
  applyExternalThemeResource,
  commitTheme,
  THEME_ORDER,
} from "@/lib/theme";
import example from "../../examples/plugins/theme-resource/manifest.json";

vi.mock("@/features/extensions/api", async (original) => ({
  ...(await original<typeof import("@/features/extensions/api")>()),
  listExtensions: vi.fn(),
}));
vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
  saveSettingsPatch: vi.fn(),
}));
vi.mock("@/lib/use-is-dark", () => ({
  darkQuery: { matches: false, addEventListener: vi.fn() },
  useIsDark: () => false,
}));
vi.mock("@/lib/zoom/use-zoom", () => ({
  useZoom: () => ({ level: 1, max: 2, saved: 1 }),
}));
vi.mock("@/lib/zoom/zoom", () => ({ stepZoom: vi.fn(), resetZoom: vi.fn() }));

const resource = example.contributes.themes[0]!;
const dark = example.contributes.themes[1]!;
const plugin = (
  overrides: Partial<ExtensionSummary> = {},
): ExtensionSummary => ({
  id: "example.neutral-ocean",
  displayName: "Neutral Ocean",
  version: "1.0.0",
  publisher: "example",
  runtimeKind: "declarative",
  manifestSchemaVersion: 1,
  enabled: true,
  builtIn: false,
  source: "local-directory",
  digest: "a".repeat(64),
  permissions: [],
  contributes: {
    reviewProfiles: [],
    views: [],
    themes: [resource, dark] as ExtensionSummary["contributes"]["themes"],
  },
  ...overrides,
});
const state = (
  plugins: ExtensionSummary[] = [plugin()],
  developerMode = true,
): ExtensionState => ({ developerMode, plugins });
function controlled(initial = state()) {
  let current = initial;
  let storage: string | null = null;
  const applied: unknown[] = [];
  const read = vi.fn(async () => current);
  const host = createExternalThemeHost({
    read,
    apply: (value) => applied.push(value),
    get: () => storage,
    set: (value) => {
      storage = value;
    },
  });
  return {
    host,
    applied,
    read,
    storage: () => storage,
    setState: (next: ExtensionState) => {
      current = next;
    },
    setStorage: (next: string | null) => {
      storage = next;
    },
  };
}
beforeEach(() => {
  localStorage.clear();
  externalThemeHost.clear();
  commitTheme({ theme: "system", lightTheme: "light", darkTheme: "dark" });
  vi.mocked(loadSettings).mockResolvedValue({
    ...DEFAULT_SETTINGS,
    uiLanguage: "en",
  });
  vi.mocked(saveSettingsPatch).mockImplementation(async (patch) => ({
    ...DEFAULT_SETTINGS,
    ...patch,
  }));
});
afterEach(() => {
  cleanup();
  externalThemeHost.clear();
  applyExternalThemeResource(null);
  localStorage.clear();
  vi.clearAllMocks();
});
describe("zero-authority extension appearance resources", () => {
  it("accepts enabled exact v1 snapshots alone and fails closed for duplicates and tampering", () => {
    expect(deriveExternalThemes(state())).toHaveLength(2);
    for (const rejected of [
      state([plugin({ enabled: false })]),
      state([plugin()], false),
      state([plugin({ manifestSchemaVersion: 2 })]),
      state([plugin({ builtIn: true })]),
      state([plugin({ digest: "bad" })]),
      state([plugin({ publisher: "another" })]),
      state([plugin({ source: "npm" })]),
      state([plugin(), plugin()]),
      state([
        plugin({
          permissions: [{ capability: "snapshot.read", scope: "activeRepo" }],
        }),
      ]),
      state([
        plugin({
          contributes: {
            themes: [
              resource,
              resource,
            ] as ExtensionSummary["contributes"]["themes"],
          },
        }),
      ]),
      state([
        plugin({
          contributes: {
            themes: [
              {
                ...resource,
                tokens: {
                  ...resource.tokens,
                  primary: "url(https://evil.invalid)",
                },
              },
            ] as ExtensionSummary["contributes"]["themes"],
          },
        }),
      ]),
      state([
        plugin({
          contributes: {
            themes: [resource] as ExtensionSummary["contributes"]["themes"],
            reviewProfiles: [{ id: "review", title: "Review", prompt: "read" }],
          },
        }),
      ]),
    ])
      expect(deriveExternalThemes(rejected)).toEqual([]);
  });
  it("persists only exact resource identity, clears on revoke/removal/replacement, never auto-selects update", async () => {
    const { host, storage, setState, applied } = controlled();
    await host.restoreSelection();
    const first = host.getSnapshot().available[0]!;
    expect(await host.select(first.reference)).toBe(true);
    expect(host.getSnapshot().selected?.resource.id).toBe("ocean-light");
    expect(JSON.parse(storage()!)).toEqual(first.reference);
    expect(storage()).not.toContain("#24518B");
    setState(state([plugin({ digest: "b".repeat(64) })]));
    const wait = host.refresh();
    expect(applied.at(-1)).toBe(null);
    expect(await wait).toBe(false);
    expect(host.getSnapshot().selected).toBeNull();
    expect(storage()).toBeNull();
    expect(await host.select(first.reference)).toBe(false);
    const fresh = host.getSnapshot().available[0]!;
    expect(await host.select(fresh.reference)).toBe(true);
    setState(state([plugin({ enabled: false, digest: "b".repeat(64) })]));
    await host.refresh();
    expect(storage()).toBeNull();
    expect(host.getSnapshot().selected).toBeNull();
    setState(state([plugin({ digest: "b".repeat(64) })]));
    await host.refresh();
    expect(host.getSnapshot().selected).toBeNull();
    expect(await host.select(host.getSnapshot().available[0]!.reference)).toBe(
      true,
    );
    setState(state([plugin({ version: "2.0.0", digest: "b".repeat(64) })]));
    expect(await host.refresh()).toBe(false);
    expect(storage()).toBeNull();
    expect(host.getSnapshot().selected).toBeNull();
    expect(await host.select(host.getSnapshot().available[0]!.reference)).toBe(
      true,
    );
    setState(state([]));
    await host.refresh();
    expect(storage()).toBeNull();
  });
  it("rejects untrusted stored bytes and discards late registry results after clear", async () => {
    const { host, read, setStorage, applied } = controlled();
    await host.restoreSelection();
    const ref = host.getSnapshot().available[0]!.reference;
    setStorage(JSON.stringify({ ...ref, tokens: resource.tokens }));
    await host.restoreSelection();
    expect(host.getSnapshot().selected).toBeNull();
    setStorage(
      JSON.stringify(ref).replace(
        '"pluginId":',
        '"pluginId":"injected","pluginId":',
      ),
    );
    await host.restoreSelection();
    expect(host.getSnapshot().selected).toBeNull();
    let resolve!: (s: ExtensionState) => void;
    read.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const pending = host.select(ref);
    expect(applied.at(-1)).toBe(null);
    host.clear();
    resolve(state());
    expect(await pending).toBe(false);
    expect(host.getSnapshot().selected).toBeNull();
    read.mockRejectedValueOnce(Error("registry unavailable"));
    await host.refresh();
    expect(applied.at(-1)).toBe(null);
    expect(host.getSnapshot().available).toEqual([]);
  });
  it("applies only fixed colors on neutral host bases, keeps 23 built-ins and removes tokens on fallback", () => {
    const doc = document.documentElement;
    expect(THEME_ORDER).toHaveLength(23);
    commitTheme({ theme: "sage", lightTheme: "sage", darkTheme: "slate" });
    applyExternalThemeResource({ ...dark, id: "custom-white" });
    expect(doc.classList.contains("dark")).toBe(true);
    expect(doc.dataset.theme).toBe("dark");
    expect(doc.hasAttribute("data-ge-bundled-glass")).toBe(false);
    expect(doc.style.getPropertyValue("--primary")).toBe("#B3D4FF");
    expect(doc.style.getPropertyValue("--sidebar-ring")).toBe("#9BC9F8");
    expect(doc.style.getPropertyValue("--destructive")).toBe("");
    expect(localStorage.getItem("gd-theme")).not.toContain("#B3D4FF");
    applyExternalThemeResource({
      ...dark,
      tokens: { ...dark.tokens, ring: "url(https://evil.invalid)" },
    });
    expect(doc.dataset.theme).toBe("sage");
    expect(doc.hasAttribute("data-ge-bundled-glass")).toBe(true);
    expect(doc.classList.contains("dark")).toBe(false);
    expect(doc.style.getPropertyValue("--primary")).not.toBe("#B3D4FF");
  });
  it("actual Appearance presents exact enabled choices and a built-in fallback control", async () => {
    vi.mocked(listExtensions).mockResolvedValue(state());
    await externalThemeHost.restoreSelection();
    render(
      <QueryClientProvider
        client={
          new QueryClient({ defaultOptions: { queries: { retry: false } } })
        }
      >
        <AppearanceSection />
      </QueryClientProvider>,
    );
    const button = await screen.findByRole("button", { name: /Ocean Dark/ });
    fireEvent.click(button);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /Ocean Dark/ }),
      ).toHaveAttribute("aria-pressed", "true"),
    );
    expect(document.documentElement.style.getPropertyValue("--primary")).toBe(
      "#B3D4FF",
    );
    fireEvent.click(screen.getByRole("button", { name: "Use built-in theme" }));
    expect(
      document.documentElement.style.getPropertyValue("--primary"),
    ).not.toBe("#B3D4FF");
    expect(screen.getByRole("button", { name: /Ocean Dark/ })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
});
