import { useSyncExternalStore } from "react";
import {
  type DynamicWallpaperId,
  isDynamicWallpaperId,
} from "./dynamic-wallpapers";

export const STATIC_WALLPAPERS = [
  ["dusk-lake", "Dusk lake"],
  ["misty-forest", "Misty forest"],
  ["black-sand-coast", "Black sand coast"],
  ["quiet-dunes", "Quiet dunes"],
  ["alpine-clouds", "Alpine clouds"],
  ["ocean-cliffs", "Ocean cliffs"],
  ["green-valley", "Green valley"],
  ["autumn-forest", "Autumn forest"],
  ["blue-hour", "Blue hour"],
  ["snowfield", "Snowfield"],
  ["silver-silk", "Silver silk"],
  ["blue-waves", "Blue waves"],
  ["charcoal", "Charcoal"],
  ["paper-folds", "Paper folds"],
  ["jade-glass", "Jade glass"],
  ["nebula", "Nebula"],
  ["copper-dunes", "Copper dunes"],
  ["obsidian", "Obsidian"],
  ["aqua-glass", "Aqua glass"],
  ["rose-silk", "Rose silk"],
] as const;
export type StaticWallpaperId = (typeof STATIC_WALLPAPERS)[number][0];
export type WallpaperSource =
  | { kind: "static"; id: StaticWallpaperId }
  | { kind: "dynamic"; id: DynamicWallpaperId }
  | { kind: "local"; id: string };
export type WallpaperMode = "off" | "manual" | "appearance" | "schedule";
export type WallpaperTone = { visibility: number; tint: number };
export type WallpaperPreferences = {
  version: 1;
  mode: WallpaperMode;
  manual: WallpaperSource;
  day: WallpaperSource;
  night: WallpaperSource;
  dayHour: number;
  nightHour: number;
  fit: "fill" | "fit";
  blur: number;
  light: WallpaperTone;
  dark: WallpaperTone;
  pauseMotion: boolean;
};
export const DEFAULT_WALLPAPER: WallpaperPreferences = {
  version: 1,
  mode: "off",
  manual: { kind: "static", id: "silver-silk" },
  day: { kind: "dynamic", id: "liquid-silver" },
  night: { kind: "dynamic", id: "obsidian-fold" },
  dayHour: 7,
  nightHour: 19,
  fit: "fill",
  blur: 3,
  light: { visibility: 45, tint: 78 },
  dark: { visibility: 40, tint: 82 },
  pauseMotion: false,
};
export function isStaticWallpaperId(
  value: unknown,
): value is StaticWallpaperId {
  return STATIC_WALLPAPERS.some(([id]) => id === value);
}
export function isMediaId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(
      value,
    )
  );
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function clamp(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(min, Math.min(max, Math.round(value)))
    : fallback;
}
function source(value: unknown, fallback: WallpaperSource): WallpaperSource {
  const x = record(value);
  if (x.kind === "static" && isStaticWallpaperId(x.id))
    return { kind: x.kind, id: x.id };
  if (x.kind === "dynamic" && isDynamicWallpaperId(x.id))
    return { kind: x.kind, id: x.id };
  if (x.kind === "local" && isMediaId(x.id))
    return { kind: x.kind, id: x.id.toLowerCase() };
  return { ...fallback };
}
function tone(value: unknown, fallback: WallpaperTone): WallpaperTone {
  const x = record(value);
  // Keep a contrast-preserving minimum surface opacity even with highly saturated media.
  return {
    visibility: clamp(x.visibility, fallback.visibility, 0, 100),
    tint: clamp(x.tint, fallback.tint, 72, 100),
  };
}
export function normalizeWallpaper(value: unknown): WallpaperPreferences {
  const p = record(value);
  const d = DEFAULT_WALLPAPER;
  if (p.version !== 1) return structuredClone(d);
  const mode =
    p.mode === "manual" || p.mode === "appearance" || p.mode === "schedule"
      ? p.mode
      : "off";
  const dayHour = clamp(p.dayHour, d.dayHour, 0, 23);
  let nightHour = clamp(p.nightHour, d.nightHour, 0, 23);
  if (dayHour === nightHour) nightHour = (dayHour + 12) % 24;
  return {
    version: 1,
    mode,
    manual: source(p.manual, d.manual),
    day: source(p.day, d.day),
    night: source(p.night, d.night),
    dayHour,
    nightHour,
    fit: p.fit === "fit" ? "fit" : "fill",
    blur: clamp(p.blur, d.blur, 0, 20),
    light: tone(p.light, d.light),
    dark: tone(p.dark, d.dark),
    pauseMotion: p.pauseMotion === true,
  };
}
export function wallpaperFor(
  p: WallpaperPreferences,
  dark: boolean,
  hour: number,
): WallpaperSource | undefined {
  if (p.mode === "off") return undefined;
  if (p.mode === "manual") return p.manual;
  if (p.mode === "appearance") return dark ? p.night : p.day;
  const h = clamp(hour, 0, 0, 23);
  const isDay =
    p.dayHour < p.nightHour
      ? h >= p.dayHour && h < p.nightHour
      : h >= p.dayHour || h < p.nightHour;
  return isDay ? p.day : p.night;
}
export function removeMediaReference(
  p: WallpaperPreferences,
  id: string,
): WallpaperPreferences {
  const removed = (s: WallpaperSource) => s.kind === "local" && s.id === id;
  return normalizeWallpaper({
    ...p,
    mode: p.mode === "manual" && removed(p.manual) ? "off" : p.mode,
    manual: removed(p.manual) ? DEFAULT_WALLPAPER.manual : p.manual,
    day: removed(p.day) ? DEFAULT_WALLPAPER.day : p.day,
    night: removed(p.night) ? DEFAULT_WALLPAPER.night : p.night,
  });
}
// Only device-local non-secret preferences. Imported bytes/paths never live in the
// webview mirror. Explicitly exclude this independent customization from repo/agent sync.
const KEY = "gd-app-background-v1";
function decode(raw: string | null): WallpaperPreferences {
  if (!raw || raw.length > 4096) return structuredClone(DEFAULT_WALLPAPER);
  try {
    return normalizeWallpaper(JSON.parse(raw));
  } catch {
    return structuredClone(DEFAULT_WALLPAPER);
  }
}
function load(): WallpaperPreferences {
  try {
    return decode(localStorage.getItem(KEY));
  } catch {
    return structuredClone(DEFAULT_WALLPAPER);
  }
}
let current = load();
const subscribers = new Set<() => void>();
function publish(next: WallpaperPreferences) {
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  for (const fn of subscribers) fn();
}
function subscribe(fn: () => void) {
  subscribers.add(fn);
  if (subscribers.size === 1)
    window.addEventListener("storage", storageChanged);
  // Catch an external-window update while no component was subscribed.
  publish(load());
  return () => {
    subscribers.delete(fn);
    if (subscribers.size === 0)
      window.removeEventListener("storage", storageChanged);
  };
}
function storageChanged(e: StorageEvent) {
  if (e.key === KEY || e.key === null) publish(load());
}
export function getWallpaperPreferences() {
  return current;
}
export function useWallpaperPreferences() {
  return useSyncExternalStore(
    subscribe,
    getWallpaperPreferences,
    getWallpaperPreferences,
  );
}
export function saveWallpaperPreferences(next: WallpaperPreferences): boolean {
  const value = normalizeWallpaper(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    return false;
  }
  publish(value);
  return true;
}
