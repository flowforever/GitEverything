/** Read a single safe package file from a supplied ZIP buffer, without
 * extracting to disk, evaluating package code or trusting a filename as an
 * external path. The host owns archive identity, authorization and cache. */
const MAX_ARCHIVE = 64 * 1024 * 1024;
const MAX_ENTRIES = 16_384;
const MAX_FILE = 4 * 1024 * 1024;
const MAX_PATH = 2048;
type ZipFailure = "invalid" | "unsupported" | "capped" | "unavailable";
type ZipResult =
  | { status: "read"; bytes: Uint8Array }
  | { status: ZipFailure; reason: string };
const fail = (status: ZipFailure, reason: string): ZipResult => ({
  status,
  reason,
});
function safePath(path: string): boolean {
  if (
    !path ||
    path.length > MAX_PATH ||
    path.startsWith("/") ||
    /^[A-Za-z]:/.test(path) ||
    path.includes("\\") ||
    path.includes(":") ||
    [...path].some((c) => c.charCodeAt(0) < 32)
  )
    return false;
  const sections = path.split("/");
  if (sections.at(-1) === "") sections.pop();
  return sections.every((x) => x !== "" && x !== "." && x !== "..");
}
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++)
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

type Entry = {
  at: number;
  compressed: number;
  size: number;
  crc: number;
  method: number;
  flags: number;
  name: string;
};

export async function readPackageZipFile(
  archive: Uint8Array,
  requested: string,
  signal?: AbortSignal,
): Promise<ZipResult> {
  if (archive.length > MAX_ARCHIVE) return fail("capped", "archive-size");
  if (!safePath(requested) || requested.endsWith("/"))
    return fail("invalid", "entry-path");
  if (archive.length < 22) return fail("invalid", "zip-end");
  if (signal?.aborted) return fail("unavailable", "cancelled");
  const view = new DataView(
    archive.buffer,
    archive.byteOffset,
    archive.byteLength,
  );
  const u16 = (n: number) => view.getUint16(n, true);
  const u32 = (n: number) => view.getUint32(n, true);
  const endMin = Math.max(0, archive.length - 22 - 65_535);
  let end = -1;
  for (let pos = archive.length - 22; pos >= endMin; pos--) {
    if (
      u32(pos) === 0x06054b50 &&
      pos + 22 + u16(pos + 20) === archive.length
    ) {
      end = pos;
      break;
    }
  }
  if (end < 0) return fail("invalid", "zip-end");
  const total = u16(end + 10),
    offset = u32(end + 16),
    size = u32(end + 12);
  if (
    u16(end + 4) ||
    u16(end + 6) ||
    u16(end + 8) !== total ||
    total === 0xffff ||
    offset === 0xffffffff ||
    size === 0xffffffff
  )
    return fail("unsupported", "zip64-or-multidisk");
  if (total > MAX_ENTRIES) return fail("capped", "entry-count");
  if (offset + size !== end) return fail("invalid", "central-directory");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const seen = new Set<string>();
  let entry: Entry | undefined;
  let pos = offset;
  try {
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) return fail("unavailable", "cancelled");
      if (pos + 46 > end || u32(pos) !== 0x02014b50)
        return fail("invalid", "central-entry");
      const nameLen = u16(pos + 28),
        extraLen = u16(pos + 30),
        commentLen = u16(pos + 32);
      const next = pos + 46 + nameLen + extraLen + commentLen;
      if (next > end || u16(pos + 34) !== 0)
        return fail("invalid", "central-entry-length");
      const nameBytes = archive.subarray(pos + 46, pos + 46 + nameLen);
      const flags = u16(pos + 8);
      // Legacy non-UTF8 names are only accepted when unambiguous ASCII.
      if (!(flags & 0x800) && nameBytes.some((x) => x >= 128))
        return fail("unsupported", "legacy-filename-encoding");
      const name = decoder.decode(nameBytes);
      if (!safePath(name) || seen.has(name))
        return fail("invalid", "unsafe-or-duplicate-entry");
      seen.add(name);
      if (name === requested) {
        // Unix symlinks and non-regular files are not package source bytes.
        const os = u16(pos + 4) >>> 8;
        const unixMode = u32(pos + 38) >>> 16;
        if (
          os === 3 &&
          (unixMode & 0xf000) !== 0 &&
          (unixMode & 0xf000) !== 0x8000
        )
          return fail("unsupported", "non-regular-entry");
        entry = {
          name,
          flags,
          method: u16(pos + 10),
          crc: u32(pos + 16),
          compressed: u32(pos + 20),
          size: u32(pos + 24),
          at: u32(pos + 42),
        };
      }
      pos = next;
    }
  } catch {
    return fail("invalid", "central-entry-encoding");
  }
  if (pos !== end) return fail("invalid", "central-directory-length");
  if (!entry) return fail("unavailable", "entry-missing");
  if (entry.size > MAX_FILE || entry.compressed > MAX_FILE)
    return fail("capped", "entry-size");
  if (entry.flags & ~(0x800 | 8 | 2 | 4) || ![0, 8].includes(entry.method))
    return fail("unsupported", "encrypted-or-compression");
  const at = entry.at;
  if (
    at + 30 > offset ||
    u32(at) !== 0x04034b50 ||
    u16(at + 6) !== entry.flags ||
    u16(at + 8) !== entry.method
  )
    return fail("invalid", "local-header");
  const localNameLen = u16(at + 26),
    localExtraLen = u16(at + 28);
  const start = at + 30 + localNameLen + localExtraLen;
  if (start > offset || start + entry.compressed > offset)
    return fail("invalid", "local-entry-length");
  try {
    if (
      decoder.decode(archive.subarray(at + 30, at + 30 + localNameLen)) !==
      entry.name
    )
      return fail("invalid", "local-name-mismatch");
  } catch {
    return fail("invalid", "local-name-encoding");
  }
  if (
    !(entry.flags & 8) &&
    (u32(at + 14) !== entry.crc ||
      u32(at + 18) !== entry.compressed ||
      u32(at + 22) !== entry.size)
  )
    return fail("invalid", "local-size-or-crc");
  const compressed = archive.subarray(start, start + entry.compressed);
  let output: Uint8Array;
  if (entry.method === 0) {
    if (entry.size !== entry.compressed)
      return fail("invalid", "stored-entry-size");
    output = compressed.slice();
  } else {
    // The browser's builtin decompression API executes no package code. Stop
    // on the declared size/absolute ceiling. Unsupported WebViews fail closed.
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const stop = () => {
      void reader?.cancel().catch(() => undefined);
    };
    try {
      if (typeof DecompressionStream !== "function")
        return fail("unsupported", "deflate-runtime");
      const stream = new Blob([compressed.slice()])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"));
      reader = stream.getReader();
      signal?.addEventListener("abort", stop, { once: true });
      output = new Uint8Array(entry.size);
      let count = 0;
      for (;;) {
        if (signal?.aborted) {
          await reader.cancel();
          return fail("unavailable", "cancelled");
        }
        const { value, done } = await reader.read();
        if (done) break;
        if (count + value.length > entry.size) {
          await reader.cancel();
          return fail("capped", "deflate-output");
        }
        output.set(value, count);
        count += value.length;
      }
      if (signal?.aborted) return fail("unavailable", "cancelled");
      if (count !== entry.size) return fail("invalid", "deflate-size");
    } catch {
      return fail(
        signal?.aborted ? "unavailable" : "invalid",
        signal?.aborted ? "cancelled" : "deflate",
      );
    } finally {
      signal?.removeEventListener("abort", stop);
      reader?.releaseLock();
    }
  }
  if (signal?.aborted) return fail("unavailable", "cancelled");
  if (crc32(output) !== entry.crc) return fail("invalid", "entry-crc");
  return { status: "read", bytes: output };
}

/** Convert an already resolved project-relative PnP package location to a
 * single archive path and exact entry. A host must authorize the archive
 * itself and verify its identity; this never reads a path. */
export function pnpZipFileLocator(
  packageLocation: string,
  file: string,
): { archive: string; entry: string } | undefined {
  if (
    !safePath(packageLocation) ||
    packageLocation.endsWith("/") ||
    !safePath(file) ||
    file.endsWith("/")
  )
    return;
  const components = packageLocation.split("/");
  const candidates = components.flatMap((part, i) =>
    part.endsWith(".zip") ? [i] : [],
  );
  if (candidates.length !== 1 || candidates[0] === components.length - 1)
    return;
  if (file.split("/").some((part) => part.endsWith(".zip"))) return;
  const split = candidates[0];
  return {
    archive: components.slice(0, split + 1).join("/"),
    entry: components.slice(split + 1).join("/") + "/" + file,
  };
}
