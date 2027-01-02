import { afterEach, describe, expect, it, vi } from "vitest";
import {
  decodeBackgroundPowerPolicy,
  decodeMedia,
} from "@/features/appearance/background-media";
import { DYNAMIC_WALLPAPERS } from "@/features/appearance/dynamic-wallpapers";
import {
  DEFAULT_WALLPAPER,
  getWallpaperPreferences,
  normalizeWallpaper,
  removeMediaReference,
  STATIC_WALLPAPERS,
  saveWallpaperPreferences,
  wallpaperFor,
} from "@/features/appearance/wallpaper-preferences";

const id = "b50dc993-5706-4746-b561-249d62218c4b";
afterEach(() => {
  vi.restoreAllMocks();
  saveWallpaperPreferences(structuredClone(DEFAULT_WALLPAPER));
});
describe("App Background persisted preferences", () => {
  it("has unique twenty static and twenty dynamic presets and Off baseline", () => {
    expect(new Set(STATIC_WALLPAPERS.map(([key]) => key)).size).toBe(20);
    expect(new Set(DYNAMIC_WALLPAPERS.map((x) => x.id)).size).toBe(20);
    expect(wallpaperFor(normalizeWallpaper(null), false, 12)).toBeUndefined();
    expect(normalizeWallpaper({ version: 99, mode: "manual" }).mode).toBe(
      "off",
    );
  });
  it("validates source identity, bounds readability controls and does not accept arbitrary paths", () => {
    const raw = {
      ...DEFAULT_WALLPAPER,
      mode: "manual",
      manual: { kind: "local", id: "../../somefile" },
      day: { kind: "dynamic", id: "bad" },
      blur: 999,
      light: { visibility: 999, tint: 1 },
      dark: { visibility: -10, tint: NaN },
    };
    const actual = normalizeWallpaper(raw);
    expect(actual.manual).toEqual(DEFAULT_WALLPAPER.manual);
    expect(actual.day).toEqual(DEFAULT_WALLPAPER.day);
    expect(actual.blur).toBe(20);
    expect(actual.light).toEqual({ visibility: 100, tint: 72 });
    expect(actual.dark).toEqual({ visibility: 0, tint: 82 });
  });
  it("resolves manual, appearance and both overnight clock boundaries independent of theme", () => {
    const p = normalizeWallpaper({ ...DEFAULT_WALLPAPER, mode: "appearance" });
    expect(wallpaperFor(p, false, 23)).toEqual(p.day);
    expect(wallpaperFor(p, true, 8)).toEqual(p.night);
    const q = { ...p, mode: "schedule" as const, dayHour: 18, nightHour: 6 };
    expect(wallpaperFor(q, false, 18)).toEqual(q.day);
    expect(wallpaperFor(q, true, 1)).toEqual(q.day);
    expect(wallpaperFor(q, false, 6)).toEqual(q.night);
    expect(wallpaperFor(q, false, 17)).toEqual(q.night);
    expect(normalizeWallpaper({ ...q, nightHour: 18 }).nightHour).not.toBe(18);
  });
  it("deleting exact local media clears only references, never changes theme or unrelated source", () => {
    const p = normalizeWallpaper({
      ...DEFAULT_WALLPAPER,
      mode: "manual",
      manual: { kind: "local", id },
      day: { kind: "local", id },
    });
    const q = removeMediaReference(p, id);
    expect(q.mode).toBe("off");
    expect(q.manual).toEqual(DEFAULT_WALLPAPER.manual);
    expect(q.day).toEqual(DEFAULT_WALLPAPER.day);
    expect(q.night).toEqual(p.night);
  });
  it("saves bounded preferences durably and does not apply a failed write", () => {
    const p = normalizeWallpaper({
      ...DEFAULT_WALLPAPER,
      mode: "manual",
      manual: { kind: "dynamic", id: "liquid-silver" },
    });
    expect(saveWallpaperPreferences(p)).toBe(true);
    expect(JSON.parse(localStorage.getItem("gd-app-background-v1")!)).toEqual(
      p,
    );
    expect(getWallpaperPreferences()).toEqual(p);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw Error("quota");
    });
    expect(saveWallpaperPreferences(DEFAULT_WALLPAPER)).toBe(false);
    expect(getWallpaperPreferences()).toEqual(p);
  });
});
describe("native local media receipt", () => {
  const base = {
    id,
    kind: "image",
    mime: "image/webp",
    bytes: 100,
    width: 1600,
    height: 900,
    digest: "a".repeat(64),
  };
  it("accepts exact opaque receipts and rejects unsupported extensions, excessive dimensions and size", () => {
    expect(decodeMedia(base)).toEqual(base);
    expect(() => decodeMedia({ ...base, id: "file:///tmp/image" })).toThrow();
    expect(() => decodeMedia({ ...base, mime: "image/svg+xml" })).toThrow();
    expect(() =>
      decodeMedia({ ...base, bytes: 8 * 1024 * 1024 + 1 }),
    ).toThrow();
    expect(() => decodeMedia({ ...base, width: 8192, height: 8192 })).toThrow();
    expect(() =>
      decodeMedia({
        ...base,
        mime: "video/webm",
        kind: "video",
        width: 3840,
        height: 3840,
        durationMs: 1000,
      }),
    ).toThrow();
    expect(() =>
      decodeMedia({
        ...base,
        mime: "video/mp4",
        kind: "video",
        durationMs: 120001,
      }),
    ).toThrow();
    expect(
      decodeMedia({
        ...base,
        mime: "video/webm",
        kind: "video",
        durationMs: 10,
      }).kind,
    ).toBe("video");
  });
});

it("validates native low-power receipts and fails closed on contradictory or malformed data", () => {
  expect(
    decodeBackgroundPowerPolicy({ lowPower: true, available: true }),
  ).toEqual({ lowPower: true, available: true });
  expect(
    decodeBackgroundPowerPolicy({ lowPower: false, available: false }),
  ).toEqual({ lowPower: false, available: false });
  expect(() =>
    decodeBackgroundPowerPolicy({ lowPower: true, available: false }),
  ).toThrow();
  expect(() =>
    decodeBackgroundPowerPolicy({ lowPower: 1, available: true }),
  ).toThrow();
});
