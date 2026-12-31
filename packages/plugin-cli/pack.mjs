/** Deterministic, inert .geplugin ZIP producer for the existing preview format.
 * No signing, installation, provider, or executable package authority. */
import { createHash } from "node:crypto";
import { MANIFEST_LIMIT_BYTES } from "../plugin-api/index.mjs";
import { validateManifestText } from "../plugin-sdk/index.mjs";
import { readGepluginZip } from "../plugin-sdk/source-resolver.mjs";

const allowed = new Set(["manifest.json", "README.md", "LICENSE", "LICENSE.txt"]);
const docLimit = 64 * 1024;
const archiveLimit = 4 * 1024 * 1024;
const require = (ok, code) => { if (!ok) throw new Error(code); };
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const octet of bytes) {
    crc ^= octet;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function contentDigest(names, files) {
  const h = createHash("sha256");
  for (const name of ["manifest.json", ...names.filter(n => n !== "manifest.json")]) {
    const key = Buffer.from(name), bytes = files[name], len = Buffer.alloc(8);
    len.writeBigUInt64BE(BigInt(key.length)); h.update(len).update(key);
    len.writeBigUInt64BE(BigInt(bytes.length)); h.update(len).update(bytes);
  }
  return h.digest("hex");
}

export function packGeplugin(files, appVersion) {
  const names = Object.keys(files).sort();
  require(names.every(n => allowed.has(n)) && names.includes("manifest.json") &&
    !(names.includes("LICENSE") && names.includes("LICENSE.txt")), "invalid-package-layout");
  for (const name of names) {
    const bytes = files[name];
    require(Buffer.isBuffer(bytes) && bytes.length <= (name === "manifest.json" ? MANIFEST_LIMIT_BYTES : docLimit), "invalid-package-file");
    let text;
    try { text = decoder.decode(bytes); } catch { throw new Error("invalid-package-file"); }
    require(!text.includes("\0"), "invalid-package-file");
  }
  const valid = validateManifestText(decoder.decode(files["manifest.json"]), { appVersion });
  require(valid.ok, "invalid-or-incompatible-manifest");

  // Conventional ZIP32, STORED, exact ASCII names, fixed DOS date 1980-01-01,
  // Unix regular-file mode 0644. No extra fields, data descriptors, comments,
  // directories, symlinks, executable bits, or host-dependent metadata.
  const locals = [], centrals = [];
  let offset = 0, centralSize = 0;
  for (const name of names) {
    const filename = Buffer.from(name), bytes = files[name], crc = crc32(bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(filename.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x314, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8); central.writeUInt16LE(0x21, 14);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(bytes.length, 20);
    central.writeUInt32LE(bytes.length, 24); central.writeUInt16LE(filename.length, 28);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, filename, bytes); centrals.push(central, filename);
    offset += local.length + filename.length + bytes.length;
    centralSize += central.length + filename.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(names.length, 8); end.writeUInt16LE(names.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  const archive = Buffer.concat([...locals, ...centrals, end]);
  require(archive.length <= archiveLimit, "invalid-package-file");

  // Fail closed if the existing acquisition parser no longer accepts this
  // producer's exact shape. This is byte inspection, not activation.
  const roundtrip = readGepluginZip(archive);
  require(roundtrip.length === names.length && roundtrip.every((entry, index) =>
    !entry.isDir && entry.name === names[index] && entry.data.equals(files[entry.name])), "archive-roundtrip-failed");
  return {
    archive,
    receipt: {
      id: valid.manifest.id, version: valid.manifest.version,
      bytes: archive.length, archiveSha256: sha(archive),
      packageDigest: contentDigest(names, files),
      enableEligible: valid.enableEligible, signed: false,
      published: false, installed: false, runtimeAuthority: false,
      scope: "inert-package-archive-only",
    },
  };
}
