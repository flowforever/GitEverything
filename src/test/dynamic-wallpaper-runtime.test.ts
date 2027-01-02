import { describe, expect, it } from "vitest";
import {
  createWallpaperRuntime,
  type WallpaperViewport,
  wallpaperViewport,
} from "@/features/appearance/dynamic-wallpaper-runtime";
import {
  DYNAMIC_WALLPAPER_PERIOD_MS,
  DYNAMIC_WALLPAPERS,
  type DynamicWallpaperId,
  isDynamicWallpaperId,
} from "@/features/appearance/dynamic-wallpapers";

function harness() {
  let nextHandle = 0,
    now = 0;
  const pending = new Map<number, (time: number) => void>();
  const frames: {
    id: DynamicWallpaperId;
    size: WallpaperViewport;
    phase: number;
  }[] = [];
  const runtime = createWallpaperRuntime(
    "dawn-horizon",
    {
      request(callback) {
        pending.set(++nextHandle, callback);
        return nextHandle;
      },
      cancel(handle) {
        pending.delete(handle);
      },
    },
    (id, size, phase) => frames.push({ id, size, phase }),
  );
  function step(ms = 16.67) {
    now += ms;
    const current = [...pending.entries()];
    pending.clear();
    for (const [, fn] of current) fn(now);
    expect(pending.size).toBeLessThanOrEqual(1);
  }
  function show() {
    runtime.setViewport(wallpaperViewport(1200, 540, 1));
    runtime.setVisibility({
      visible: true,
      intersection: true,
      documentVisible: true,
      reducedMotion: false,
    });
  }
  return { runtime, frames, pending, step, show };
}
describe("approved dynamic App Background catalog", () => {
  it("retains all 20 exact ordered titles, valid stable IDs and ten nature/abstract materials", () => {
    expect(DYNAMIC_WALLPAPERS.map((x) => x.title)).toEqual([
      "Dawn Horizon",
      "Alpine Mist",
      "Tidal Drift",
      "Rain on Glass",
      "Cloud Sea",
      "Northern Lights",
      "Desert Light",
      "Moonlit Lake",
      "Forest Light",
      "Snowfall",
      "Liquid Silver",
      "Ice Prism",
      "Emerald Veil",
      "Obsidian Fold",
      "Cobalt Flow",
      "Rose Satin",
      "Copper Bloom",
      "Ocean Iridescence",
      "Ink Diffusion",
      "Pastel Atmosphere",
    ]);
    expect(new Set(DYNAMIC_WALLPAPERS.map((x) => x.id)).size).toBe(20);
    expect(
      DYNAMIC_WALLPAPERS.slice(0, 10).every((x) => x.category === "nature"),
    ).toBe(true);
    expect(
      DYNAMIC_WALLPAPERS.slice(10).every((x) => x.category === "abstract"),
    ).toBe(true);
    expect(
      DYNAMIC_WALLPAPERS.every(
        (x) =>
          isDynamicWallpaperId(x.id) &&
          x.palette.every((c) => /^#[0-9a-f]{6}$/.test(c)),
      ),
    ).toBe(true);
    expect(isDynamicWallpaperId("unknown")).toBe(false);
    expect(isDynamicWallpaperId({ id: "dawn-horizon" })).toBe(false);
  });
  it("caps pixels/edge and Retina DPR, retains aspect up to rounding", () => {
    expect(wallpaperViewport(100, 50, 3)).toEqual({ width: 150, height: 75 });
    for (const [w, h, dpr] of [
      [3840, 2160, 3],
      [8000, 1000, 1],
      [1920, 1080, 2],
      [256, 2048, 2],
    ]) {
      const size = wallpaperViewport(w, h, dpr);
      expect(size.width * size.height).toBeLessThanOrEqual(2_000_000);
      expect(Math.max(size.width, size.height)).toBeLessThanOrEqual(1920);
      expect(Math.abs(size.width / size.height - w / h)).toBeLessThan(0.05);
    }
    expect(wallpaperViewport(0, 100, 1)).toEqual({ width: 0, height: 0 });
    expect(wallpaperViewport(Infinity, 100, 1)).toEqual({
      width: 0,
      height: 0,
    });
  });
});
describe("single dynamic wallpaper scheduler", () => {
  it("never schedules while not visible and paints static once with one bounded loop", () => {
    const h = harness();
    h.runtime.setViewport({ width: 1200, height: 540 });
    expect(h.pending.size).toBe(0);
    expect(h.frames).toHaveLength(0);
    h.show();
    expect(h.frames).toHaveLength(1);
    expect(h.frames[0].phase).toBe(0);
    for (let i = 0; i < 120; i++) h.step(1000 / 60);
    expect(h.frames.length).toBeGreaterThan(20);
    expect(h.frames.length).toBeLessThanOrEqual(50);
    expect(h.pending.size).toBe(1);
  });
  it("cancels all animation in every blocker and resumes without time jump", () => {
    const h = harness();
    h.show();
    h.step();
    h.step(50);
    const phase = h.frames.at(-1)?.phase ?? 0;
    for (const [blocked, unblocked] of [
      [{ visible: false }, { visible: true }],
      [{ minimized: true }, { minimized: false }],
      [{ lowPower: true }, { lowPower: false }],
      [{ paused: true }, { paused: false }],
      [{ intersection: false }, { intersection: true }],
      [{ documentVisible: false }, { documentVisible: true }],
      [{ reducedMotion: true }, { reducedMotion: false }],
    ]) {
      h.runtime.setVisibility(blocked);
      const count = h.frames.length;
      expect(h.pending.size).toBe(0);
      h.step(100_000);
      expect(h.frames).toHaveLength(count);
      h.runtime.setVisibility(unblocked);
      expect(h.pending.size).toBe(1);
      h.step(100_000);
      expect(h.frames.at(-1)?.phase).toBe(phase);
    }
    h.runtime.dispose();
    expect(h.pending.size).toBe(0);
    h.step(100_000);
    expect(h.pending.size).toBe(0);
  });
  it("renders still updates when user pauses or reduces motion, but never paints a hidden resize", () => {
    const h = harness();
    h.show();
    h.runtime.setVisibility({ reducedMotion: true });
    h.runtime.select("rose-satin");
    expect(h.frames.at(-1)).toEqual({
      id: "rose-satin",
      size: { width: 1200, height: 540 },
      phase: 0,
    });
    expect(h.pending.size).toBe(0);
    const n = h.frames.length;
    h.runtime.setVisibility({ visible: false });
    h.runtime.setViewport({ width: 400, height: 200 });
    h.runtime.select("ice-prism");
    expect(h.frames).toHaveLength(n);
    h.runtime.setVisibility({ visible: true });
    expect(h.frames.at(-1)).toEqual({
      id: "ice-prism",
      size: { width: 400, height: 200 },
      phase: 0,
    });
    expect(h.pending.size).toBe(0);
    h.runtime.dispose();
    h.runtime.select("dawn-horizon");
    expect(h.frames.at(-1)?.id).toBe("ice-prism");
  });
  it("bounded elapsed phase wraps at the approved 36s period and stalls clamp to 100ms", () => {
    const h = harness();
    h.show();
    h.step(0);
    for (let i = 0; i < 360; i++) h.step(100);
    expect(h.frames.at(-1)?.phase ?? 1).toBeCloseTo(0, 8);
    h.step(10_000);
    expect(h.frames.at(-1)?.phase).toBeCloseTo(
      (100 * 2 * Math.PI) / DYNAMIC_WALLPAPER_PERIOD_MS,
      8,
    );
  });
});
