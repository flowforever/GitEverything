import { renderableImageMime } from "@/components/markdown/markdown-images";
import type { FileBytes } from "@/lib/git/api";

export const MEDIA_DIFF_ID = "ge.diff.media" as const;
export const MEDIA_DIFF_CONTRIBUTION = Object.freeze({
  id: MEDIA_DIFF_ID,
  contributes: Object.freeze([
    "diff.media.compare",
    "diff.svg.toolbar",
  ] as const),
  authority: "host-read-only-selected-diff-revisions" as const,
});
const MIME_BY_EXTENSION = Object.freeze({
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  ico: "image/x-icon",
  svg: "image/svg+xml",
});
type ImageMime = (typeof MIME_BY_EXTENSION)[keyof typeof MIME_BY_EXTENSION];
const MIME_SET = new Set<string>(Object.values(MIME_BY_EXTENSION));

function pathMime(path: string): ImageMime | null {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return path.includes(".") && Object.hasOwn(MIME_BY_EXTENSION, extension)
    ? MIME_BY_EXTENSION[extension as keyof typeof MIME_BY_EXTENSION]
    : null;
}
function isSvgPath(path: string): boolean {
  return pathMime(path) === "image/svg+xml";
}

export type MediaSideRead =
  | { bytes: FileBytes | null }
  | { error: "notImage" | "readFailed" }
  | { pending: true };

export type MediaSidePlan =
  | { kind: "absent" | "pending" }
  | { kind: "error"; error: "notImage" | "readFailed" }
  | { kind: "refused"; bytes: number | null }
  | { kind: "image"; mime: ImageMime; bytes: number | null };

/** The adapter selects only a fixed, Core-owned inert img renderer. The
 * native read owns bytes, caps and sniffed raster MIME. Verified MR reads
 * retain their stricter MIME/SVG-root predicate. Local comparisons preserve
 * the existing known-extension fallback (including byte-capped BMP/ICO/SVG
 * that the native raster-header reader does not understand). Unknown or
 * arbitrary MIME never becomes a data URL. No bytes, path read, URL, renderer
 * or callback is supplied by any external extension. */
function sidePlan(
  read: MediaSideRead,
  path: string,
  verified: boolean,
): MediaSidePlan {
  if ("pending" in read) return { kind: "pending" };
  if ("error" in read) return { kind: "error", error: read.error };
  if (read.bytes === null) return { kind: "absent" };
  const data = read.bytes;
  if (data.tooLarge || data.base64 === null)
    return { kind: "refused", bytes: data.size };
  const mime = verified
    ? renderableImageMime(data, path)
    : (data.mime ?? pathMime(path));
  return mime && MIME_SET.has(mime)
    ? { kind: "image", mime: mime as ImageMime, bytes: data.size }
    : { kind: "error", error: "notImage" };
}

export type MediaScope = readonly (
  | string
  | number
  | boolean
  | null
  | undefined
)[];
export interface MediaAction {
  scope: MediaScope;
  interactive: boolean;
  enabled: boolean;
}
function sameScope(a: MediaScope, b: MediaScope): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}
function currentAction(captured: MediaAction, current: MediaAction): boolean {
  return (
    captured.interactive &&
    current.interactive &&
    captured.enabled &&
    current.enabled &&
    sameScope(captured.scope, current.scope)
  );
}

const provider = Object.freeze({
  pathMime,
  isSvgPath,
  sidePlan,
  sameScope,
  currentAction,
});
export const hostMediaDiff = Object.freeze({
  resolve(id: typeof MEDIA_DIFF_ID) {
    if (id !== MEDIA_DIFF_ID)
      throw new Error("Unsupported host media contribution");
    return provider;
  },
});
