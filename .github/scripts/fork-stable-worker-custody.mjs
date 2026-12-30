// Local build-stage custody, not installed trust or a signer. This helper is
// only for a caller-owned, canonical, isolated build root. It reserves one
// new directory exclusively, materializes fixed paths, and returns a ready
// handoff only after exact readback. It never overwrites/renames an existing
// destination. Node has no portable no-clobber directory rename/openat;
// do not treat a visible, partial staging directory as a ready artifact.
// On Windows the trusted build runner must separately establish a private
// ACL. This helper does not attest OS ownership, platform signing, or sandbox.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import {
  dirname,
  isAbsolute,
  join,
  normalize,
  parse,
  resolve,
} from "node:path";
import { planStableWorkerResources } from "./fork-stable-worker-resources.mjs";

const INPUTS = [
  "stableConfig",
  "appCargoManifest",
  "appCargoLock",
  "frontendPackage",
  "frontendLock",
  "workerCargoManifest",
  "workerLock",
];
const IDENTITY = [
  "slot",
  "sourceCommit",
  "sourceTree",
  "sourceVersion",
  "bundleVersion",
  "runNumber",
  "runAttempt",
];
const STAGE = "fork-stable-worker-v1";
const CONFIG = "fork-stable-config.json"; // not a bundled resource
const MAX_SOURCE = 64 * 1024 * 1024;
const MAX_WORKER = 256 * 1024 * 1024;
const SHA = /^[0-9a-f]{64}$/;
const WINDOWS = process.platform === "win32";
const noFollow = constants.O_NOFOLLOW || 0;
const nonblock = constants.O_NONBLOCK || 0;
const digest = (raw) => createHash("sha256").update(raw).digest("hex");

function exactKeys(value, names) {
  assert.ok(
    value &&
      typeof value === "object" &&
      Object.getPrototypeOf(value) === Object.prototype,
  );
  assert.equal(Reflect.ownKeys(value).length, names.length);
  assert.ok(names.every((name) => Object.hasOwn(value, name)));
}
function matchBytes(raw, pin, max) {
  exactKeys(pin, ["size", "sha256"]);
  assert.ok(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= max);
  assert.ok(Number.isSafeInteger(pin.size) && pin.size === raw.length);
  assert.ok(
    typeof pin.sha256 === "string" &&
      SHA.test(pin.sha256) &&
      !/^0+$/.test(pin.sha256),
  );
  // Copy before checking: the original Buffer may be mutable or shared.
  const held = Buffer.from(raw);
  assert.equal(digest(held), pin.sha256);
  return held;
}
function snapshot(input, pins) {
  exactKeys(input, [...IDENTITY, ...INPUTS, "workers"]);
  exactKeys(pins, [...IDENTITY, "inputs", "workers"]);
  exactKeys(pins.inputs, INPUTS);
  const held = {};
  for (const key of IDENTITY) {
    assert.equal(input[key], pins[key]);
    held[key] = input[key];
  }
  for (const key of INPUTS)
    held[key] = matchBytes(input[key], pins.inputs[key], MAX_SOURCE);
  assert.ok(Array.isArray(input.workers) && Array.isArray(pins.workers));
  assert.equal(input.workers.length, pins.workers.length);
  assert.ok(input.workers.length > 0 && input.workers.length <= 2);
  const byArch = new Map();
  for (const pin of pins.workers) {
    exactKeys(pin, ["arch", "size", "sha256"]);
    assert.ok(typeof pin.arch === "string" && !byArch.has(pin.arch));
    byArch.set(pin.arch, pin);
  }
  held.workers = input.workers.map((worker) => {
    exactKeys(worker, ["arch", "expectedSize", "expectedSha256", "bytes"]);
    const pin = byArch.get(worker.arch);
    assert.ok(pin, "Missing independently pinned Worker target");
    byArch.delete(worker.arch);
    assert.equal(pin.size, worker.expectedSize);
    assert.equal(pin.sha256, worker.expectedSha256);
    return {
      arch: worker.arch,
      expectedSize: pin.size,
      expectedSha256: pin.sha256,
      bytes: matchBytes(
        worker.bytes,
        { size: pin.size, sha256: pin.sha256 },
        MAX_WORKER,
      ),
    };
  });
  assert.equal(byArch.size, 0);
  return held;
}
function samePath(a, b) {
  return WINDOWS
    ? normalize(a).toLowerCase() === normalize(b).toLowerCase()
    : a === b;
}
function identity(stat) {
  assert.ok(stat.ino > 0n, "File identity unavailable");
  return { dev: stat.dev, ino: stat.ino };
}
function sameIdentity(stat, expected) {
  return stat.dev === expected.dev && stat.ino === expected.ino;
}
function dirStat(path, privateRoot = false) {
  const stat = lstatSync(path, { bigint: true });
  assert.ok(
    stat.isDirectory() && !stat.isSymbolicLink(),
    "Directory link or non-directory",
  );
  assert.ok(
    samePath(realpathSync.native(path), path),
    "Noncanonical/reparsed directory",
  );
  if (!WINDOWS) {
    assert.equal(stat.uid, BigInt(process.getuid()), "Wrong directory owner");
    assert.equal(stat.mode & 0o022n, 0n, "Directory is group/other writable");
    if (privateRoot)
      assert.equal(stat.mode & 0o077n, 0n, "Build root must be private");
  }
  return identity(stat);
}
function fileStamp(stat, mode, size) {
  assert.ok(
    stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1n,
    "Nonregular or linked file",
  );
  assert.equal(stat.size, BigInt(size));
  if (!WINDOWS) {
    assert.equal(stat.uid, BigInt(process.getuid()), "Wrong file owner");
    assert.equal(
      stat.mode & 0o777n,
      BigInt(Number.parseInt(mode, 8)),
      "Wrong file mode",
    );
  }
  return {
    ...identity(stat),
    size: stat.size,
    modified: stat.mtimeNs,
    changed: stat.ctimeNs,
  };
}
function sameStamp(a, b) {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.modified === b.modified &&
    a.changed === b.changed
  );
}
function safeSegments(path) {
  assert.ok(typeof path === "string" && !path.includes("\\"));
  const parts = path.split("/");
  assert.ok(
    parts.length > 0 &&
      parts.every(
        (part) =>
          /^[A-Za-z0-9_.-]+$/.test(part) && part !== "." && part !== "..",
      ),
  );
  return parts;
}
function ancestorChain(root) {
  // On Unix, exclude an untrusted parent that could rename our private root.
  // A root/current-user-owned sticky directory (e.g. /tmp) protects its
  // owned immediate child. Privileged or same-UID actors remain outside
  // this build-root custody model; Windows needs a separately private ACL.
  const chain = new Map();
  let child = root;
  for (;;) {
    const parent = dirname(child);
    if (parent === child) break;
    const stat = lstatSync(parent, { bigint: true });
    assert.ok(
      stat.isDirectory() &&
        !stat.isSymbolicLink() &&
        samePath(realpathSync.native(parent), parent),
    );
    if (!WINDOWS) {
      const uid = BigInt(process.getuid());
      assert.ok(
        stat.uid === 0n || stat.uid === uid,
        "Untrusted build ancestor owner",
      );
      if ((stat.mode & 0o022n) !== 0n) {
        const childStat = lstatSync(child, { bigint: true });
        assert.ok(
          (stat.mode & 0o1000n) !== 0n &&
            (childStat.uid === uid || childStat.uid === 0n),
          "Writable build ancestor",
        );
      }
    }
    chain.set(parent, identity(stat));
    child = parent;
  }
  return chain;
}
function privateBuildRoot(root) {
  assert.ok(
    typeof root === "string" &&
      root.length <= 4096 &&
      !root.includes("\0") &&
      isAbsolute(root) &&
      root === resolve(root),
    "Absolute canonical build root required",
  );
  if (WINDOWS) assert.match(parse(root).root, /^[A-Za-z]:\\$/); // no UNC spelling
  // The caller must pass the real canonical path, not a symlink alias.
  assert.ok(samePath(realpathSync.native(root), root));
  const resources = join(root, "resources");
  const rootId = dirStat(root, true);
  const resourcesId = dirStat(resources);
  return {
    root,
    resources,
    rootId,
    resourcesId,
    ancestors: ancestorChain(root),
    stage: join(resources, STAGE),
  };
}
function expectedTree(plan, scope) {
  const files = new Map();
  const dirs = new Map([[scope.stage, new Set()]]);
  function add(relative, raw, mode, bundleDestination) {
    const parts = safeSegments(relative);
    let directory = scope.stage;
    for (const part of parts.slice(0, -1)) {
      dirs.get(directory).add(part);
      directory = join(directory, part);
      if (!dirs.has(directory)) dirs.set(directory, new Set());
    }
    const filename = parts.at(-1);
    dirs.get(directory).add(filename);
    const path = join(directory, filename);
    assert.ok(!files.has(path));
    files.set(path, {
      raw,
      mode,
      sha256: digest(raw),
      size: raw.length,
      bundleDestination,
    });
  }
  for (const file of plan.files) {
    const parts = safeSegments(file.source);
    assert.deepEqual(parts.slice(0, 2), ["resources", STAGE]);
    const relative = parts.slice(2).join("/");
    assert.equal(
      join(scope.stage, ...safeSegments(relative)),
      join(scope.root, ...parts),
    );
    assert.equal(file.sha256, digest(file.bytes));
    assert.equal(file.size, file.bytes.length);
    add(relative, file.bytes, file.mode, file.destination);
  }
  add(CONFIG, plan.config, "0644", null);
  return { files, dirs };
}
function ensureParents(scope, directories, path) {
  assert.deepEqual(
    ancestorChain(scope.root),
    scope.ancestors,
    "Build ancestor identity changed",
  );
  const rootId = dirStat(scope.root, true);
  const resourcesId = dirStat(scope.resources);
  assert.deepEqual(rootId, scope.rootId);
  assert.deepEqual(resourcesId, scope.resourcesId);
  let directory = path;
  while (directory !== scope.resources) {
    assert.ok(directories.has(directory), "Untracked directory");
    assert.deepEqual(
      dirStat(directory),
      directories.get(directory),
      "Directory identity changed",
    );
    const parent = dirname(directory);
    assert.notEqual(parent, directory);
    directory = parent;
  }
}
function verifyOpenFile(fd, path, expected, existingStamp = null) {
  const before = fileStamp(
    fstatSync(fd, { bigint: true }),
    expected.mode,
    expected.size,
  );
  if (existingStamp)
    assert.ok(sameStamp(before, existingStamp), "Held file replaced");
  assert.ok(
    sameStamp(
      fileStamp(
        lstatSync(path, { bigint: true }),
        expected.mode,
        expected.size,
      ),
      before,
    ),
  );
  // Even on Windows, examine identity/path before reading any bytes. A
  // mismatching newly opened handle never reads contents of a foreign file.
  const chunk = Buffer.alloc(Math.min(64 * 1024, expected.size));
  const hash = createHash("sha256");
  let offset = 0;
  while (offset < expected.size) {
    const length = Math.min(chunk.length, expected.size - offset);
    const n = readSync(fd, chunk, 0, length, offset);
    assert.ok(n > 0 && n <= length, "Truncated staged file");
    const actual = chunk.subarray(0, n);
    assert.ok(
      actual.equals(expected.raw.subarray(offset, offset + n)),
      "Staged bytes changed",
    );
    hash.update(actual);
    offset += n;
  }
  const extra = Buffer.alloc(1);
  assert.equal(readSync(fd, extra, 0, 1, expected.size), 0, "Staged file grew");
  assert.equal(hash.digest("hex"), expected.sha256);
  const after = fileStamp(
    fstatSync(fd, { bigint: true }),
    expected.mode,
    expected.size,
  );
  assert.ok(sameStamp(before, after));
  assert.ok(
    sameStamp(
      fileStamp(
        lstatSync(path, { bigint: true }),
        expected.mode,
        expected.size,
      ),
      after,
    ),
  );
  return after;
}
function readback(scope, expected, directories, stamps) {
  for (const [directory, children] of expected.dirs) {
    ensureParents(scope, directories, directory);
    assert.deepEqual(
      readdirSync(directory).sort(),
      [...children].sort(),
      "Unexpected or missing staging child",
    );
  }
  for (const [path, file] of expected.files) {
    ensureParents(scope, directories, dirname(path));
    const stamp = stamps.get(path);
    assert.ok(stamp, "Untracked staged file");
    // lstat and matching known inode first, so replacement by a FIFO/link
    // rejects before open. Unix nonblock/no-follow further bounds the race.
    const current = fileStamp(
      lstatSync(path, { bigint: true }),
      file.mode,
      file.size,
    );
    assert.ok(sameStamp(current, stamp), "Staged identity changed");
    const fd = openSync(path, constants.O_RDONLY | noFollow | nonblock);
    try {
      verifyOpenFile(fd, path, file, stamp);
    } finally {
      closeSync(fd);
    }
    ensureParents(scope, directories, dirname(path));
  }
  // Final complete directory roster and identity, not merely a successful
  // first scan. The next caller must recheck immediately before bundle use.
  for (const [directory, children] of expected.dirs) {
    ensureParents(scope, directories, directory);
    assert.deepEqual(readdirSync(directory).sort(), [...children].sort());
  }
  for (const [path, file] of expected.files) {
    ensureParents(scope, directories, dirname(path));
    const named = fileStamp(
      lstatSync(path, { bigint: true }),
      file.mode,
      file.size,
    );
    const held = stamps.get(path);
    assert.ok(
      held && sameStamp(named, held),
      "Staged identity changed after readback",
    );
  }
}
function cleanupOwned(scope, directories, created) {
  // Best effort only for exact objects created by this call. Never recurse
  // into an unknown/replaced directory or remove an untracked child.
  // If the root/parent changed, leave the uncommitted reservation alone.
  try {
    assert.deepEqual(
      ancestorChain(scope.root),
      scope.ancestors,
      "Build ancestor changed",
    );
    assert.deepEqual(dirStat(scope.root, true), scope.rootId);
    assert.deepEqual(dirStat(scope.resources), scope.resourcesId);
    for (const [path, expectedId] of [...created].reverse()) {
      try {
        ensureParents(scope, directories, dirname(path));
        const current = lstatSync(path, { bigint: true });
        if (
          current.isFile() &&
          !current.isSymbolicLink() &&
          current.nlink === 1n &&
          sameIdentity(current, expectedId)
        )
          unlinkSync(path);
      } catch {
        /* exact identity unavailable; leave uncommitted */
      }
    }
    for (const [path, expectedId] of [...directories].reverse()) {
      try {
        ensureParents(scope, directories, path);
        assert.deepEqual(dirStat(path), expectedId);
        rmdirSync(path); // empty only, never recursive
      } catch {
        /* untracked/changed/nonempty: do not remove */
      }
    }
  } catch {
    /* caller receives no ready handoff */
  }
}

/**
 * Consume explicit independent build metadata pins, not an inferred digest
 * from whichever file happens to exist. Returns only a complete staged-byte
 * handoff and a same-identity recheck closure; no signing/authority, and no
 * readiness file that another process might mistake for success.
 */
export function materializeStableWorkerResources(root, input, pins) {
  const held = snapshot(input, pins);
  const plan = planStableWorkerResources(held);
  return materializePlan(privateBuildRoot(root), plan);
}
function verifyBuildRootScope(scope) {
  assert.deepEqual(
    dirStat(scope.root, true),
    scope.rootId,
    "Target root identity changed",
  );
  assert.deepEqual(
    dirStat(scope.resources),
    scope.resourcesId,
    "Target resources identity changed",
  );
  assert.deepEqual(
    ancestorChain(scope.root),
    scope.ancestors,
    "Target ancestor changed",
  );
}
function materializePlan(scope, plan) {
  const expected = expectedTree(plan, scope);
  const directories = new Map(),
    created = new Map(),
    stamps = new Map();
  // Reservation is exclusive and outside cleanup's catch. An already
  // existing destination is never adopted, replaced, or removed.
  verifyBuildRootScope(scope);
  mkdirSync(scope.stage, { mode: 0o700 });
  try {
    directories.set(scope.stage, dirStat(scope.stage, true));
    for (const directory of expected.dirs.keys()) {
      if (directory === scope.stage) continue;
      ensureParents(scope, directories, dirname(directory));
      mkdirSync(directory, { mode: 0o700 });
      directories.set(directory, dirStat(directory, true));
    }
    for (const [path, file] of expected.files) {
      ensureParents(scope, directories, dirname(path));
      const fd = openSync(
        path,
        constants.O_RDWR |
          constants.O_CREAT |
          constants.O_EXCL |
          noFollow |
          nonblock,
        0o600,
      );
      try {
        const initial = fstatSync(fd, { bigint: true });
        assert.ok(
          initial.isFile() && initial.nlink === 1n && initial.size === 0n,
        );
        created.set(path, identity(initial));
        const named = lstatSync(path, { bigint: true });
        assert.ok(
          named.isFile() &&
            !named.isSymbolicLink() &&
            named.nlink === 1n &&
            sameIdentity(named, created.get(path)),
        );
        writeFileSync(fd, file.raw);
        if (!WINDOWS) fchmodSync(fd, Number.parseInt(file.mode, 8));
        fsyncSync(fd);
        stamps.set(path, verifyOpenFile(fd, path, file));
      } finally {
        closeSync(fd);
      }
      ensureParents(scope, directories, dirname(path));
    }
    readback(scope, expected, directories, stamps);
  } catch (error) {
    cleanupOwned(scope, directories, created);
    throw error;
  }
  const receipt = Object.freeze({
    status: "staged-bytes-only",
    authority: false,
    stage: scope.stage,
    config: join(scope.stage, CONFIG),
    configSha256: plan.configSha256,
    files: Object.freeze(
      [...expected.files].map(([path, file]) =>
        Object.freeze({
          path,
          bundleDestination: file.bundleDestination,
          mode: file.mode,
          size: file.size,
          sha256: file.sha256,
        }),
      ),
    ),
  });
  let retired = false;
  return Object.freeze({
    receipt,
    recheck() {
      assert.ok(!retired, "Staged handoff retired");
      try {
        readback(scope, expected, directories, stamps);
        return receipt;
      } catch (error) {
        retired = true; // observed custody loss cannot be silently repaired
        throw error;
      }
    },
  });
}

// Fixed pre-bundle input spool. The protected CI caller supplies independent
// authenticated source/build pins out-of-band (not a file in this spool).
// It must populate the private spool from its verified immutable checkout,
// generated config and exact thin Worker build outputs. Windows requires the
// same independently private ACL as staging. No installer or trust receipt
// can exist yet; never infer authority from this unsigned file handoff.
const SPOOL_INPUTS = Object.freeze({
  stableConfig: "stable-config.json",
  appCargoManifest: "app-Cargo.toml",
  appCargoLock: "app-Cargo.lock",
  frontendPackage: "frontend-package.json",
  frontendLock: "frontend-lock.yaml",
  workerCargoManifest: "worker-Cargo.toml",
  workerLock: "worker-Cargo.lock",
});
const SPOOL_ARCHES = Object.freeze({
  linux: Object.freeze(["x86_64"]),
  windows: Object.freeze(["x86_64"]),
  macos: Object.freeze(["aarch64", "x86_64"]),
});
function spoolPin(pin, max) {
  exactKeys(pin, ["size", "sha256"]);
  assert.ok(Number.isSafeInteger(pin.size) && pin.size > 0 && pin.size <= max);
  assert.ok(
    typeof pin.sha256 === "string" &&
      SHA.test(pin.sha256) &&
      !/^0+$/.test(pin.sha256),
  );
}
function spoolScope(root, spool, names) {
  assert.ok(
    typeof spool === "string" &&
      spool.length <= 4096 &&
      !spool.includes("\0") &&
      isAbsolute(spool) &&
      spool === resolve(spool),
    "Absolute canonical input spool required",
  );
  if (WINDOWS) assert.match(parse(spool).root, /^[A-Za-z]:\\$/);
  const scope = privateBuildRoot(root);
  const id = dirStat(spool, true),
    ancestors = ancestorChain(spool);
  assert.ok(
    !samePath(root, spool) &&
      !sameIdentity(id, scope.rootId) &&
      !sameIdentity(id, scope.resourcesId),
  );
  assert.ok(![...ancestors.keys()].some((p) => samePath(p, root)));
  assert.ok(![...scope.ancestors.keys()].some((p) => samePath(p, spool)));
  // Compare actual root/ancestor identities as well as lexical nesting.
  assert.ok(
    ![...ancestors.values()].some(
      (a) =>
        sameIdentity(a, scope.rootId) || sameIdentity(a, scope.resourcesId),
    ),
  );
  assert.ok(![...scope.ancestors.values()].some((a) => sameIdentity(a, id)));
  function check() {
    verifyBuildRootScope(scope);
    assert.deepEqual(dirStat(spool, true), id, "Input spool identity changed");
    assert.deepEqual(
      ancestorChain(spool),
      ancestors,
      "Input spool ancestor changed",
    );
    assert.deepEqual(
      readdirSync(spool).sort(),
      names,
      "Unexpected or missing input spool file",
    );
  }
  check();
  return { check, target: scope };
}
function inputStamp(path, pin) {
  const info = lstatSync(path, { bigint: true });
  // Source file permissions need not be executable; they must remain
  // private-owner/non-group-writable and must not be privileged files.
  if (!WINDOWS) assert.equal(info.mode & 0o7022n, 0n, "Unsafe input file mode");
  const mode = (info.mode & 0o777n).toString(8);
  return { stamp: fileStamp(info, mode, pin.size), mode };
}
function readPinnedInput(path, pin, scope) {
  scope.check();
  const before = inputStamp(path, pin);
  const fd = openSync(path, constants.O_RDONLY | noFollow | nonblock);
  try {
    // Bound allocation only after exact held/named identity and size check.
    assert.ok(
      sameStamp(
        fileStamp(fstatSync(fd, { bigint: true }), before.mode, pin.size),
        before.stamp,
      ),
    );
    assert.ok(sameStamp(inputStamp(path, pin).stamp, before.stamp));
    const raw = Buffer.alloc(pin.size);
    let offset = 0;
    while (offset < raw.length) {
      const n = readSync(fd, raw, offset, raw.length - offset, offset);
      assert.ok(n > 0, "Input spool file truncated");
      offset += n;
    }
    assert.equal(digest(raw), pin.sha256, "Input spool digest mismatch");
    // Existing held-file verifier checks hash, whole bytes, mode, size,
    // named identity and EOF before returning a stable file stamp.
    const stamp = verifyOpenFile(
      fd,
      path,
      { raw, sha256: pin.sha256, size: pin.size, mode: before.mode },
      before.stamp,
    );
    scope.check();
    return { raw, stamp, mode: before.mode };
  } finally {
    closeSync(fd);
  }
}

/** Materialize from fixed input files using independently authenticated CI
 * pins. This is a same-process unsigned build custody handoff, not a
 * signature/release/installer/activation authorization. The caller must keep
 * the returned object and recheck immediately before bundling; a serialized
 * receipt alone is not a valid handoff. No arbitrary filename or plug-in
 * executable is accepted and no file from the spool is ever executed.
 */
export function materializeStableWorkerResourcesFromBuildFiles(
  root,
  spool,
  trustedPins,
) {
  exactKeys(trustedPins, [...IDENTITY, "inputs", "workers"]);
  exactKeys(trustedPins.inputs, INPUTS);
  assert.ok(
    typeof trustedPins.slot === "string" &&
      Object.hasOwn(SPOOL_ARCHES, trustedPins.slot),
  );
  const arches = SPOOL_ARCHES[trustedPins.slot];
  assert.ok(
    Array.isArray(trustedPins.workers) &&
      trustedPins.workers.length === arches.length,
  );
  const byArch = new Map();
  for (const pin of trustedPins.workers) {
    exactKeys(pin, ["arch", "size", "sha256"]);
    assert.ok(arches.includes(pin.arch) && !byArch.has(pin.arch));
    const bytesPin = { size: pin.size, sha256: pin.sha256 };
    spoolPin(bytesPin, MAX_WORKER);
    byArch.set(pin.arch, bytesPin);
  }
  for (const key of INPUTS) spoolPin(trustedPins.inputs[key], MAX_SOURCE);
  const names = [
    ...Object.values(SPOOL_INPUTS),
    ...arches.map((arch) => "worker-" + arch + ".bin"),
  ].sort();
  const scope = spoolScope(root, spool, names);
  const records = [];
  function read(name, pin) {
    const path = join(spool, name);
    const held = readPinnedInput(path, pin, scope);
    records.push({ path, pin, ...held });
    return held.raw;
  }
  const input = Object.fromEntries(
    IDENTITY.map((key) => [key, trustedPins[key]]),
  );
  for (const key of INPUTS)
    input[key] = read(SPOOL_INPUTS[key], trustedPins.inputs[key]);
  input.workers = arches.map((arch) => {
    const pin = byArch.get(arch);
    return {
      arch,
      expectedSize: pin.size,
      expectedSha256: pin.sha256,
      bytes: read("worker-" + arch + ".bin", pin),
    };
  });
  scope.check();
  for (const { path, pin, stamp, mode } of records) {
    const current = inputStamp(path, pin);
    assert.ok(
      current.mode === mode && sameStamp(current.stamp, stamp),
      "Input spool file changed after read",
    );
  }
  scope.check();
  // The held buffers are already independent of input names. Reuse the
  // original observed destination identity; do not recapture a new target
  // if it is replaced during the source-to-stage transition.
  const plan = planStableWorkerResources(snapshot(input, trustedPins));
  scope.check();
  return materializePlan(scope.target, plan);
}
