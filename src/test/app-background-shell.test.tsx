import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppBackgroundShell } from "@/features/appearance/AppBackgroundShell";
import { staticWallpaperUrl } from "@/features/appearance/wallpaper-assets";
import {
  DEFAULT_WALLPAPER,
  getWallpaperPreferences,
  saveWallpaperPreferences,
} from "@/features/appearance/wallpaper-preferences";
import { settingResults } from "@/features/global-search/settings-catalog";
import { AppBackgroundSection } from "@/features/settings/AppBackgroundSection";

const mocks = vi.hoisted(() => ({
  native: false,
  invoke: vi.fn(),
  paint: vi.fn(),
}));
vi.mock("@tauri-apps/api/core", () => ({
  isTauri: () => mocks.native,
  invoke: mocks.invoke,
}));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    isMinimized: async () => false,
    onFocusChanged: async () => () => undefined,
  }),
}));
vi.mock("@/lib/i18n/runtime", () => ({ useT: () => (s: string) => s }));
vi.mock("@/features/appearance/DynamicWallpaperCanvas", () => ({
  DynamicWallpaperCanvas: (p: {
    id: string;
    paused: boolean;
    visible: boolean;
    lowPower: boolean;
  }) => {
    mocks.paint(p);
    return (
      <canvas
        data-dynamic-wallpaper={p.id}
        data-paused={String(p.paused)}
        data-low-power={String(p.lowPower)}
      />
    );
  },
}));
const mqls = new Map<
  string,
  { matches: boolean; listeners: Set<() => void> }
>();
beforeEach(() => {
  saveWallpaperPreferences(structuredClone(DEFAULT_WALLPAPER));
  document.documentElement.classList.remove("dark");
  mqls.clear();
  mocks.native = false;
  mocks.invoke.mockReset();
  mocks.paint.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => null,
  );
  vi.stubGlobal("matchMedia", (query: string) => {
    let m = mqls.get(query);
    if (!m) {
      m = { matches: false, listeners: new Set() };
      mqls.set(query, m);
    }
    const x = m;
    return {
      get matches() {
        return x.matches;
      },
      media: query,
      addEventListener: (_: string, fn: () => void) => x.listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) =>
        x.listeners.delete(fn),
    };
  });
  vi.stubGlobal(
    "URL",
    Object.assign(class extends URL {}, {
      createObjectURL: vi.fn(() => "blob:wallpaper-local"),
      revokeObjectURL: vi.fn(),
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function renderApp() {
  return render(
    <AppBackgroundShell className="gd-desktop-shell">
      <span data-testid="existing-code">Existing code</span>
      <AppBackgroundSection />
    </AppBackgroundShell>,
  );
}
describe("App Background appearance entry", () => {
  it("registers the exact searchable Appearance anchor without indexing local media values", () => {
    const r = renderApp();
    const hit = settingResults((x) => x, undefined).find(
      (item) => item.key === "setting:appearance:app-background",
    );
    expect(hit?.target).toEqual({
      kind: "settings",
      panel: "appearance",
      anchor: "app-background",
    });
    expect(hit?.keywords).toContain("wallpaper");
    expect(
      r.container.querySelector('[data-settings-anchor="app-background"]'),
    ).toBeTruthy();
    expect(JSON.stringify(hit)).not.toContain("gd-app-background-v1");
  });
  it("pauses dynamic wallpaper on a valid native low-power signal and stops polling on Off", async () => {
    mocks.native = true;
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    mocks.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === "background_media_power_policy")
        return { lowPower: true, available: true };
      throw Error("Unexpected call");
    });
    const r = renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Follow appearance" }));
    await waitFor(() =>
      expect(
        r.container
          .querySelector("[data-dynamic-wallpaper]")
          ?.getAttribute("data-low-power"),
      ).toBe("true"),
    );
    expect(mocks.invoke).toHaveBeenCalledWith("background_media_power_policy");
    fireEvent.click(screen.getByRole("button", { name: "Off" }));
    expect(r.container.querySelector(".ge-wallpaper-layer")).toBeNull();
  });

  it("starts Off, applies the chosen original only after decode, and resets without disturbing the workspace", async () => {
    const r = renderApp();
    const shell = r.container.querySelector(".gd-desktop-shell")!;
    const original = screen.getByTestId("existing-code");
    expect(shell.hasAttribute("data-app-background")).toBe(false);
    expect(staticWallpaperUrl("silver-silk")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Silver silk" }));
    expect(getWallpaperPreferences().mode).toBe("manual");
    const img = shell.querySelector<HTMLImageElement>(
      ".ge-wallpaper-layer img",
    )!;
    expect(img).toBeTruthy();
    expect(shell.hasAttribute("data-app-background")).toBe(false);
    fireEvent.load(img);
    await waitFor(() =>
      expect(shell.getAttribute("data-app-background")).toBe("active"),
    );
    expect(screen.getByTestId("existing-code")).toBe(original);
    expect(getWallpaperPreferences().manual).toEqual({
      kind: "static",
      id: "silver-silk",
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(shell.hasAttribute("data-app-background")).toBe(false);
    expect(shell.querySelector(".ge-wallpaper-layer")).toBeNull();
    expect(screen.getByTestId("existing-code")).toBe(original);
  });
  it("chooses transparent dynamic material and follows only resolved Dark appearance", async () => {
    const r = renderApp();
    fireEvent.click(screen.getByRole("button", { name: "Follow appearance" }));
    expect(
      r.container
        .querySelector("[data-dynamic-wallpaper]")
        ?.getAttribute("data-dynamic-wallpaper"),
    ).toBe("liquid-silver");
    act(() => document.documentElement.classList.add("dark"));
    await waitFor(() =>
      expect(
        r.container
          .querySelector("[data-dynamic-wallpaper]")
          ?.getAttribute("data-dynamic-wallpaper"),
      ).toBe("obsidian-fold"),
    );
    fireEvent.click(screen.getByRole("button", { name: "Motion on" }));
    expect(
      r.container
        .querySelector("[data-dynamic-wallpaper]")
        ?.getAttribute("data-paused"),
    ).toBe("true");
    // Accessibility preference suppresses the entire decoration, not content.
    const m = [...mqls.entries()].find(([k]) =>
      k.includes("prefers-reduced-transparency"),
    )?.[1];
    expect(m).toBeTruthy();
    act(() => {
      m!.matches = true;
      m!.listeners.forEach((fn) => fn());
    });
    expect(r.container.querySelector(".ge-wallpaper-layer")).toBeNull();
    expect(screen.getByTestId("existing-code")).toBeTruthy();
  });
  it("imports local metadata on explicit click, loads only its exact opaque ID, and revokes URL on Off", async () => {
    mocks.native = true;
    const id = "b50dc993-5706-4746-b561-249d62218c4b";
    const item = {
      id,
      kind: "image",
      mime: "image/webp",
      bytes: 3,
      width: 1600,
      height: 900,
      digest: "a".repeat(64),
    };
    mocks.invoke.mockImplementation(
      async (cmd: string, args?: { id: string }) => {
        if (cmd === "background_media_import") return item;
        if (cmd === "background_media_list") return [item];
        if (cmd === "background_media_read" && args?.id === id)
          return { id, mime: item.mime, digest: item.digest, base64: "AAAA" };
        throw Error("Unexpected call");
      },
    );
    const r = renderApp();
    expect(mocks.invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Add local media" }));
    await waitFor(() =>
      expect(getWallpaperPreferences().manual).toEqual({ kind: "local", id }),
    );
    await waitFor(() =>
      expect(
        r.container
          .querySelector(".ge-wallpaper-layer img")
          ?.getAttribute("src"),
      ).toBe("blob:wallpaper-local"),
    );
    expect(mocks.invoke).toHaveBeenCalledWith("background_media_read", { id });
    fireEvent.load(r.container.querySelector(".ge-wallpaper-layer img")!);
    fireEvent.click(screen.getByRole("button", { name: "Off" }));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:wallpaper-local");
    expect(r.container.querySelector(".ge-wallpaper-layer")).toBeNull();
  });
});
