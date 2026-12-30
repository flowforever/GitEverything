// Pure, unsigned fork-stable Worker resource staging plan. No filesystem,
// signing, process launch, workflow, credential, updater or trust operation.
// The caller must independently verify the exact source/build custody, then
// write the returned bytes at the fixed paths and pass observed bytes back
// through verifyStableWorkerResourcePlan before handing config to bundling.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { TextDecoder } from "node:util";

const STABLE_ID = "io.github.flowforever.gitdesktop";
const STABLE_CHANNEL = "fork-stable";
const STABLE_ENDPOINT =
  "https://github.com/flowforever/GitDesktop/releases/latest/download/fork-stable.json";
const SOURCE_ROOT = "resources/fork-stable-worker-v1";
const RESOURCE_ROOT = "worker-resources-v1";
const DETACHED_ROOT = "worker-trust-input-v1";
const MAX_BINARY = 256 * 1024 * 1024;
const MAX_METADATA = 16 * 1024;
const MAX_SOURCE = 64 * 1024 * 1024;
const MAX_HEADER = 64 * 1024;
const SHA256 = /^[0-9a-f]{64}$/;
const OID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const VERSION = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
const TARGETS = Object.freeze({
  linux: Object.freeze(["x86_64"]),
  windows: Object.freeze(["x86_64"]),
  macos: Object.freeze(["aarch64", "x86_64"]),
});
const DETACHED_NAMES = Object.freeze([
  "release-policy.json",
  "release-policy.sig",
  "deployment-receipt.json",
  "deployment-receipt.sig",
]);

function exactKeys(value, names) {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  assert.equal(Object.getPrototypeOf(value), Object.prototype);
  const keys = Reflect.ownKeys(value);
  assert.equal(keys.length, names.length);
  assert.ok(names.every((key) => Object.hasOwn(value, key)));
}
function bytes(value, limit = MAX_SOURCE) {
  assert.ok(
    Buffer.isBuffer(value) && value.length > 0 && value.length <= limit,
  );
  return value;
}
function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}
function json(value) {
  return Buffer.from(JSON.stringify(value, null, 2) + "\n", "utf8");
}
function text(value) {
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes(value));
}
function sha(value) {
  assert.ok(
    typeof value === "string" && SHA256.test(value) && !/^0+$/.test(value),
  );
  return value;
}
function oid(value) {
  assert.ok(
    typeof value === "string" && OID.test(value) && !/^0+$/.test(value),
  );
  return value;
}
function version(value) {
  assert.ok(typeof value === "string" && VERSION.test(value));
  return value;
}
function positive(value) {
  assert.ok(Number.isSafeInteger(value) && value > 0);
  return value;
}
function packageVersion(raw, name) {
  // The repository's exact Cargo manifests use a single [package] section
  // and literal package name/version. Do not accept workspace inheritance,
  // duplicate package declarations or infer a version from a filename.
  const lines = text(raw).split(/\r?\n/);
  const starts = lines.flatMap((line, index) =>
    line.trim() === "[package]" ? [index] : [],
  );
  assert.equal(starts.length, 1, "Expected one literal Cargo package");
  const first = starts[0] + 1;
  const end = lines.findIndex(
    (line, index) => index >= first && /^\s*\[/.test(line),
  );
  const section = lines.slice(first, end === -1 ? undefined : end);
  const fields = (key) =>
    section.flatMap((line) => {
      const match = line.match(
        new RegExp("^[ \\t]*" + key + '[ \\t]*=[ \\t]*"([^"]+)"[ \\t]*$'),
      );
      return match ? [match[1]] : [];
    });
  const names = fields("name"),
    versions = fields("version");
  assert.deepEqual(names, [name]);
  assert.equal(versions.length, 1);
  return version(versions[0]);
}
function checkedConfig(raw, slot, bundleVersion) {
  const input = bytes(raw, MAX_SOURCE);
  const config = JSON.parse(text(input));
  // Existing fork-stable-release config writer emits precisely this JSON.
  // Roundtrip equality rejects duplicate keys/alternate ambiguous input.
  assert.ok(
    json(config).equals(input),
    "Expected exact generated stable config JSON",
  );
  assert.equal(config.identifier, STABLE_ID);
  assert.equal(config.mainBinaryName, "gitdesktop-flowforever");
  assert.equal(
    config.productName,
    slot === "windows" ? "GitDesktop Flowforever" : "GitEverything",
  );
  assert.equal(config.version, bundleVersion);
  assert.equal(config.bundle.createUpdaterArtifacts, slot !== "macos");
  if (slot === "macos")
    assert.equal(config.bundle.macOS.bundleVersion, bundleVersion);
  assert.deepEqual(config.bundle.resources, {
    "../LICENSE": "LICENSE",
    "../NOTICE": "NOTICE",
  });
  assert.deepEqual(config.plugins.updater.endpoints, [STABLE_ENDPOINT]);
  assert.equal(config.plugins.updater.requireSignedVersion, true);
  assert.ok(
    typeof config.plugins.updater.pubkey === "string" &&
      config.plugins.updater.pubkey.length > 0,
  );
  return config;
}
function targetKey(platform, arch) {
  assert.ok(
    Object.hasOwn(TARGETS, platform) && TARGETS[platform].includes(arch),
  );
  return platform + "-" + arch;
}
function workerFilename(platform, arch) {
  return (
    "ge-plugin-host-" +
    targetKey(platform, arch) +
    (platform === "windows" ? ".exe" : "")
  );
}
function executableHeader(platform, arch, raw) {
  // Same conservative architecture/header predicates as native
  // worker_provenance::executable_header, NOT signature, static containment
  // or full executable loadability verification.
  if (platform === "linux") {
    return (
      raw.length >= 64 &&
      raw
        .subarray(0, 7)
        .equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1])) &&
      [2, 3].includes(raw.readUInt16LE(16)) &&
      raw.readUInt16LE(18) === (arch === "x86_64" ? 62 : 183) &&
      raw.readUInt32LE(20) === 1
    );
  }
  if (platform === "macos") {
    return (
      raw.length >= 32 &&
      raw.readUInt32LE(0) === 0xfeedfacf &&
      raw.readUInt32LE(4) === (arch === "x86_64" ? 0x01000007 : 0x0100000c) &&
      raw.readUInt32LE(12) === 2
    );
  }
  if (platform === "windows") {
    if (raw.length < 64 || raw[0] !== 0x4d || raw[1] !== 0x5a) return false;
    const offset = raw.readUInt32LE(0x3c);
    if (
      offset < 64 ||
      offset > MAX_HEADER - 26 ||
      raw.length < offset + 26 ||
      !raw.subarray(offset, offset + 4).equals(Buffer.from([0x50, 0x45, 0, 0]))
    )
      return false;
    const flags = raw.readUInt16LE(offset + 22);
    return (
      raw.readUInt16LE(offset + 4) === (arch === "x86_64" ? 0x8664 : 0xaa64) &&
      raw.readUInt16LE(offset + 20) >= 2 &&
      (flags & 2) !== 0 &&
      (flags & 0x2000) === 0 &&
      raw.readUInt16LE(offset + 24) === 0x20b
    );
  }
  return false;
}
function plannedFile(target, relative, raw, mode) {
  bytes(raw, mode === "0755" ? MAX_BINARY : MAX_METADATA);
  return {
    source: SOURCE_ROOT + "/" + target + "/" + relative,
    destination: RESOURCE_ROOT + "/" + target + "/" + relative,
    mode,
    size: raw.length,
    sha256: digest(raw),
    bytes: raw,
  };
}

/**
 * Prepare exact unsigned bytes and deterministic Tauri resource mapping.
 * Worker expected size/SHA must come from the separately verified build
 * custody. A matching digest/header does not prove signer or install trust.
 * The source version is the unchanged Cargo/package version, never the
 * user-visible fork stable bundle version.
 */
export function planStableWorkerResources(input) {
  exactKeys(input, [
    "slot",
    "sourceCommit",
    "sourceTree",
    "sourceVersion",
    "bundleVersion",
    "runNumber",
    "runAttempt",
    "stableConfig",
    "appCargoManifest",
    "appCargoLock",
    "frontendPackage",
    "frontendLock",
    "workerCargoManifest",
    "workerLock",
    "workers",
  ]);
  const { slot } = input;
  assert.ok(typeof slot === "string" && Object.hasOwn(TARGETS, slot));
  const sourceCommit = oid(input.sourceCommit),
    sourceTree = oid(input.sourceTree);
  assert.equal(sourceCommit.length, sourceTree.length);
  const sourceVersion = version(input.sourceVersion),
    bundleVersion = version(input.bundleVersion);
  const [major, minor] = bundleVersion.split(".").map(Number);
  assert.ok(major > 0 || minor >= 15, "Expected fork-stable 0.15.0 or newer");
  assert.equal(
    packageVersion(input.appCargoManifest, "gitdesktop"),
    sourceVersion,
  );
  const frontend = JSON.parse(text(input.frontendPackage));
  assert.ok(
    json(frontend).equals(input.frontendPackage),
    "Expected exact source frontend package JSON",
  );
  assert.equal(frontend.name, "gitdesktop");
  assert.equal(frontend.version, sourceVersion);
  assert.equal(
    packageVersion(input.workerCargoManifest, "ge-plugin-host"),
    "0.1.0",
  );
  positive(input.runNumber);
  positive(input.runAttempt);
  const config = checkedConfig(input.stableConfig, slot, bundleVersion);
  assert.ok(Array.isArray(input.workers));
  assert.equal(input.workers.length, TARGETS[slot].length);
  const byArch = new Map();
  for (const worker of input.workers) {
    exactKeys(worker, ["arch", "expectedSize", "expectedSha256", "bytes"]);
    assert.ok(TARGETS[slot].includes(worker.arch) && !byArch.has(worker.arch));
    const raw = bytes(worker.bytes, MAX_BINARY);
    assert.equal(positive(worker.expectedSize), raw.length);
    assert.equal(sha(worker.expectedSha256), digest(raw));
    assert.ok(
      executableHeader(slot, worker.arch, raw),
      "Worker executable header/architecture mismatch",
    );
    byArch.set(worker.arch, worker);
  }
  // Map all targets first; app identity hashes the FINAL exact overlay
  // config bytes including architecture-specific resource destinations.
  const paths = ["app-identity.json", "worker-manifest.json"];
  for (const arch of TARGETS[slot]) {
    const target = targetKey(slot, arch);
    const relative = [...paths, "workers/" + workerFilename(slot, arch)];
    for (const name of relative) {
      const source = SOURCE_ROOT + "/" + target + "/" + name;
      const destination = RESOURCE_ROOT + "/" + target + "/" + name;
      assert.ok(!Object.hasOwn(config.bundle.resources, source));
      config.bundle.resources[source] = destination;
    }
  }
  const finalConfig = json(config);
  const common = {
    schemaVersion: 1,
    channel: STABLE_CHANNEL,
    sourceSha: sourceCommit,
    sourceTree,
    sourceVersion,
    bundleVersion,
    appIdentifier: STABLE_ID,
    runNumber: input.runNumber,
    runAttempt: input.runAttempt,
  };
  const sourceHashes = {
    appConfigSha256: digest(finalConfig),
    appCargoManifestSha256: digest(bytes(input.appCargoManifest)),
    appCargoLockSha256: digest(bytes(input.appCargoLock)),
    frontendPackageSha256: digest(bytes(input.frontendPackage)),
    frontendLockSha256: digest(bytes(input.frontendLock)),
  };
  const workerLockSha256 = digest(bytes(input.workerLock));
  const files = [];
  const detachedInputs = [];
  for (const arch of TARGETS[slot]) {
    const target = targetKey(slot, arch);
    const worker = byArch.get(arch);
    assert.ok(worker);
    const identity = json({ ...common, platform: slot, arch, ...sourceHashes });
    const relativePath = "workers/" + workerFilename(slot, arch);
    const manifest = json({
      appIdentifier: STABLE_ID,
      bundleVersion,
      sourceVersion,
      appManifestSha256: digest(identity),
      workerVersion: "0.1.0",
      workerLockSha256,
      platform: slot,
      arch,
      abi: "1.0.0",
      requestMagic: "GEWASM1Q",
      responseMagic: "GEWASM1R",
      relativePath,
      bytes: worker.expectedSize,
      binarySha256: worker.expectedSha256,
    });
    files.push(plannedFile(target, "app-identity.json", identity, "0644"));
    files.push(plannedFile(target, "worker-manifest.json", manifest, "0644"));
    files.push(plannedFile(target, relativePath, worker.bytes, "0755"));
    // These are names of separately protected signed inputs NOT stage
    // files or signature placeholders. Never emit them into the bundle.
    detachedInputs.push(...detachedNames(target));
  }
  return {
    channel: STABLE_CHANNEL,
    slot,
    authority: false,
    config: finalConfig,
    configSha256: digest(finalConfig),
    files,
    workerCargoManifestSha256: digest(bytes(input.workerCargoManifest)),
    detachedInputs,
  };
}
function detachedNames(target) {
  return DETACHED_NAMES.map(
    (name) => DETACHED_ROOT + "/" + target + "/" + name,
  );
}

/** Validate observed staged bytes on the original exact build pins. No IO. */
export function verifyStableWorkerResourcePlan(input, observed) {
  const expected = planStableWorkerResources(input);
  exactKeys(observed, Object.keys(expected));
  assert.equal(observed.authority, false);
  assert.equal(observed.channel, expected.channel);
  assert.equal(observed.slot, expected.slot);
  assert.ok(
    Buffer.isBuffer(observed.config) && observed.config.equals(expected.config),
  );
  assert.equal(observed.configSha256, expected.configSha256);
  assert.equal(
    observed.workerCargoManifestSha256,
    expected.workerCargoManifestSha256,
  );
  assert.deepEqual(observed.detachedInputs, expected.detachedInputs);
  assert.ok(Array.isArray(observed.files));
  assert.equal(observed.files.length, expected.files.length);
  const byDestination = new Map();
  for (const file of observed.files) {
    exactKeys(file, [
      "source",
      "destination",
      "mode",
      "size",
      "sha256",
      "bytes",
    ]);
    assert.ok(!byDestination.has(file.destination));
    byDestination.set(file.destination, file);
  }
  for (const expectedFile of expected.files) {
    const actual = byDestination.get(expectedFile.destination);
    assert.ok(actual, "Missing exact stable Worker resource");
    for (const key of ["source", "destination", "mode", "size", "sha256"]) {
      assert.equal(actual[key], expectedFile[key]);
    }
    const raw = bytes(
      actual.bytes,
      expectedFile.mode === "0755" ? MAX_BINARY : MAX_METADATA,
    );
    assert.equal(raw.length, actual.size);
    assert.equal(digest(raw), actual.sha256);
    assert.ok(raw.equals(expectedFile.bytes));
  }
}
