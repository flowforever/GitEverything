import { invoke, isTauri } from "@tauri-apps/api/core";
import { isMediaId } from "./wallpaper-preferences";

const MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "video/mp4",
  "video/webm",
] as const;
export type BackgroundMime = (typeof MIME_TYPES)[number];
export type BackgroundMedia = {
  id: string;
  kind: "image" | "video";
  mime: BackgroundMime;
  bytes: number;
  width: number;
  height: number;
  digest: string;
  durationMs?: number;
};
const PHOTO_MAX = 8 * 1024 * 1024,
  VIDEO_MAX = 24 * 1024 * 1024;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Invalid background media");
  return value as Record<string, unknown>;
}
function mimeType(value: unknown): value is BackgroundMime {
  return MIME_TYPES.some((x) => x === value);
}
function digest(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
function finite(value: unknown, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= max
  );
}
export function decodeMedia(value: unknown): BackgroundMedia {
  const x = object(value);
  if (
    !isMediaId(x.id) ||
    !mimeType(x.mime) ||
    !digest(x.digest) ||
    !finite(x.width, 8192) ||
    !finite(x.height, 8192)
  )
    throw Error("Invalid background media metadata");
  const kind = x.mime.startsWith("video/") ? "video" : "image";
  if (
    x.kind !== kind ||
    !finite(x.bytes, kind === "video" ? VIDEO_MAX : PHOTO_MAX) ||
    (kind === "video" &&
      (!finite(x.durationMs, 120_000) ||
        x.width > 3840 ||
        x.height > 3840 ||
        x.width * x.height > 8_294_400)) ||
    (kind === "image" && x.width * x.height > 40_000_000)
  )
    throw Error("Unsupported background media metadata");
  return {
    id: x.id.toLowerCase(),
    kind,
    mime: x.mime,
    bytes: x.bytes,
    width: x.width,
    height: x.height,
    digest: x.digest,
    ...(typeof x.durationMs === "number" ? { durationMs: x.durationMs } : {}),
  };
}
// The native broker serializes its bounded local I/O. Retry read-only
// contention once; never repeat a picker or deletion on uncertainty.
async function readNative(
  command: "background_media_list" | "background_media_read",
  args?: { id: string },
) {
  try {
    return args
      ? await invoke<unknown>(command, args)
      : await invoke<unknown>(command);
  } catch (error) {
    const message =
      typeof error === "string"
        ? error
        : error instanceof Error
          ? error.message
          : "";
    if (message !== "background media operation busy") throw error;
    await new Promise<void>((resolve) => window.setTimeout(resolve, 120));
    return args
      ? await invoke<unknown>(command, args)
      : await invoke<unknown>(command);
  }
}
export async function listBackgroundMedia(): Promise<BackgroundMedia[]> {
  if (!isTauri()) return [];
  const raw = await readNative("background_media_list");
  if (!Array.isArray(raw) || raw.length > 12)
    throw Error("Invalid background media list");
  const list = raw.map(decodeMedia);
  if (new Set(list.map((x) => x.id)).size !== list.length)
    throw Error("Duplicate background media");
  return list;
}
export async function importBackgroundMedia(): Promise<BackgroundMedia | null> {
  if (!isTauri()) throw Error("Local images require the desktop app");
  const raw = await invoke<unknown>("background_media_import");
  return raw === null ? null : decodeMedia(raw);
}
export async function deleteBackgroundMedia(id: string): Promise<boolean> {
  if (!isTauri() || !isMediaId(id)) return false;
  return (await invoke<unknown>("background_media_delete", { id })) === true;
}
export async function loadBackgroundMedia(
  id: string,
): Promise<{ blob: Blob; kind: "image" | "video" }> {
  if (!isTauri() || !isMediaId(id)) throw Error("Invalid background media ID");
  const x = object(await readNative("background_media_read", { id }));
  if (
    x.id !== id ||
    !mimeType(x.mime) ||
    !digest(x.digest) ||
    typeof x.base64 !== "string"
  )
    throw Error("Invalid background media receipt");
  const kind = x.mime.startsWith("video/") ? "video" : "image";
  const max = kind === "video" ? VIDEO_MAX : PHOTO_MAX;
  if (
    x.base64.length > 4 * Math.ceil(max / 3) ||
    x.base64.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(x.base64)
  )
    throw Error("Invalid background media data");
  const binary = atob(x.base64);
  if (binary.length < 1 || binary.length > max)
    throw Error("Background media too large");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return { blob: new Blob([bytes], { type: x.mime }), kind };
}

export type BackgroundPowerPolicy = { lowPower: boolean; available: boolean };
export function decodeBackgroundPowerPolicy(
  value: unknown,
): BackgroundPowerPolicy {
  const x = object(value);
  if (
    typeof x.lowPower !== "boolean" ||
    typeof x.available !== "boolean" ||
    (!x.available && x.lowPower)
  )
    throw Error("Invalid background power policy");
  return { lowPower: x.lowPower, available: x.available };
}
export async function readBackgroundPowerPolicy(): Promise<BackgroundPowerPolicy> {
  if (!isTauri()) return { lowPower: false, available: false };
  return decodeBackgroundPowerPolicy(
    await invoke<unknown>("background_media_power_policy"),
  );
}
