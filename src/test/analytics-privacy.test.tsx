import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import {
  loadSettings,
  type SettingsPatch,
  saveSettingsPatch,
} from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { retireLegacyTrackingData } from "@/lib/settings/retired-tracking-data";

const fixture = vi.hoisted(() => {
  const settings = new Map<string, unknown>();
  const identity = new Map<string, unknown>();
  const calls: string[] = [];
  const lock = { available: true };
  const makeStore = (name: string, values: Map<string, unknown>) => ({
    get: async (key: string) => structuredClone(values.get(key)),
    has: async (key: string) => values.has(key),
    set: async (key: string, value: unknown) => {
      values.set(key, structuredClone(value));
    },
    delete: async (key: string) => values.delete(key),
    entries: async () => [...values.entries()],
    reload: async () => undefined,
    clear: async () => values.clear(),
    save: async () => {
      calls.push(name + ":saved");
    },
  });
  return {
    settings,
    identity,
    calls,
    lock,
    settingsStore: makeStore("settings", settings),
    identityStore: makeStore("identity", identity),
  };
});
vi.mock("@/lib/plugin-store", () => ({
  memoizedStoreLoader: (name: string) => async () => {
    if (name === "settings.json") return fixture.settingsStore;
    if (name === "analytics.json") return fixture.identityStore;
    throw Error("Unexpected store: " + name);
  },
  reloadToleratingEmptyStore: async () => undefined,
}));
vi.mock("@/lib/app-store-lock", () => ({
  withAppStoreLock: async (
    name: string,
    fn: () => Promise<unknown>,
    strict?: boolean,
  ) => {
    fixture.calls.push(name + (strict ? ":strict" : ":ordinary"));
    if (strict && !fixture.lock.available) throw Error("Store lock busy");
    return fn();
  },
}));

function ThrowingChild({ fail }: { fail: boolean }) {
  if (fail) throw new Error("Could not load /private/project/source.ts");
  return <p>Ready</p>;
}

describe("tracking removal and local privacy", () => {
  beforeEach(() => {
    fixture.settings.clear();
    fixture.identity.clear();
    fixture.calls.length = 0;
    fixture.lock.available = true;
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("retires opted-in legacy usage and replay data without any network traffic", async () => {
    const raw = {
      analyticsEnabled: true,
      recordReplay: true,
      seenAnalyticsNotice: true,
      uiLanguage: "zh-CN",
      fetchLinkPreviews: false,
      externalEditor: "example-editor",
      recentRepos: [
        { path: "/fixture/repo", name: "Fixture", lastOpenedAt: "2026-12-01" },
      ],
      unrecognizedPreference: { keep: true },
    };
    fixture.settings.set("settings", raw);
    fixture.settings.set("unrelated", "preserved");
    fixture.identity.set("distinct_id", "old-uuid");
    fixture.identity.set("unknown", "preserved");
    localStorage.setItem("ph_phc_test_posthog", "old-id");
    sessionStorage.setItem("ph_phc_test_posthog_window_id", "old-window");
    localStorage.setItem("__ph_opt_in_out_phc_test", "1");
    localStorage.setItem("app-ui-preference", "preserved");
    sessionStorage.setItem("unrelated", "preserved");
    const fetchSpy = vi.fn(() => Promise.reject(Error("Unexpected network")));
    vi.stubGlobal("fetch", fetchSpy);
    const xhrSpy = vi
      .spyOn(XMLHttpRequest.prototype, "open")
      .mockImplementation(() => undefined);
    const beaconSpy = vi.fn();
    vi.stubGlobal("navigator", { ...navigator, sendBeacon: beaconSpy });
    expect(await loadSettings()).not.toHaveProperty("analyticsEnabled");
    await retireLegacyTrackingData();
    expect(fixture.settings.get("settings")).toEqual({
      uiLanguage: raw.uiLanguage,
      fetchLinkPreviews: raw.fetchLinkPreviews,
      externalEditor: raw.externalEditor,
      recentRepos: raw.recentRepos,
      unrecognizedPreference: raw.unrecognizedPreference,
    });
    expect(fixture.settings.get("unrelated")).toBe("preserved");
    expect(fixture.identity.has("distinct_id")).toBe(false);
    expect(fixture.identity.get("unknown")).toBe("preserved");
    expect(localStorage.getItem("ph_phc_test_posthog")).toBeNull();
    expect(localStorage.getItem("__ph_opt_in_out_phc_test")).toBeNull();
    expect(sessionStorage.getItem("ph_phc_test_posthog_window_id")).toBeNull();
    expect(localStorage.getItem("app-ui-preference")).toBe("preserved");
    expect(sessionStorage.getItem("unrelated")).toBe("preserved");
    expect(fixture.calls).toEqual(
      expect.arrayContaining([
        "settings.json:strict",
        "analytics.json:strict",
        "settings:saved",
        "identity:saved",
      ]),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrSpy).not.toHaveBeenCalled();
    expect(beaconSpy).not.toHaveBeenCalled();
    // A stale older renderer or untyped caller can't reintroduce retired keys.
    const patched = await saveSettingsPatch({
      fetchLinkPreviews: true,
      analyticsEnabled: true,
      recordReplay: true,
      seenAnalyticsNotice: true,
    } as SettingsPatch);
    for (const key of [
      "analyticsEnabled",
      "recordReplay",
      "seenAnalyticsNotice",
    ]) {
      expect(patched).not.toHaveProperty(key);
      expect(fixture.settings.get("settings")).not.toHaveProperty(key);
      expect(DEFAULT_SETTINGS).not.toHaveProperty(key);
    }
    expect(patched.fetchLinkPreviews).toBe(true);
  });

  it("does not overwrite legacy data while a store lock is unavailable; read remains sanitized", async () => {
    fixture.settings.set("settings", {
      analyticsEnabled: true,
      recordReplay: true,
      fetchLinkPreviews: false,
    });
    fixture.identity.set("distinct_id", "old-uuid");
    fixture.lock.available = false;
    await retireLegacyTrackingData();
    expect(fixture.calls).not.toContain("settings:saved");
    expect(fixture.calls).not.toContain("identity:saved");
    expect(await loadSettings()).not.toHaveProperty("recordReplay");
    expect(fixture.identity.has("distinct_id")).toBe(true);
  });

  it("does not save or create an identity on a clean profile", async () => {
    await retireLegacyTrackingData();
    expect(fixture.calls).not.toContain("settings:saved");
    expect(fixture.calls).not.toContain("identity:saved");
    expect(fixture.identity.size).toBe(0);
  });

  it("shows errors and recovers locally without reporting them", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const view = render(
      <ErrorBoundary>
        <ThrowingChild fail />
      </ErrorBoundary>,
    );
    expect(screen.getByText("Something went wrong")).toBeVisible();
    expect(
      screen.getByText("Could not load /private/project/source.ts"),
    ).toBeVisible();
    view.rerender(
      <ErrorBoundary>
        <ThrowingChild fail={false} />
      </ErrorBoundary>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Ready")).toBeVisible();
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
