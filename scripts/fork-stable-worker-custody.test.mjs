import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  linkSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  materializeStableWorkerResources,
  materializeStableWorkerResourcesFromBuildFiles,
} from "../.github/scripts/fork-stable-worker-custody.mjs";
import { planStableWorkerResources } from "../.github/scripts/fork-stable-worker-resources.mjs";

const WINDOWS = process.platform === "win32";
const hash = (b) => createHash("sha256").update(b).digest("hex");
const json = (v) => Buffer.from(JSON.stringify(v, null, 2) + "\n");
const pin = (b) => ({ size: b.length, sha256: hash(b) });
const INPUTS = [
  "stableConfig",
  "appCargoManifest",
  "appCargoLock",
  "frontendPackage",
  "frontendLock",
  "workerCargoManifest",
  "workerLock",
];
function binary(slot, arch) {
  if (slot === "macos") {
    const b = Buffer.alloc(32);
    b.writeUInt32LE(0xfeedfacf, 0);
    b.writeUInt32LE(arch === "aarch64" ? 0x0100000c : 0x01000007, 4);
    b.writeUInt32LE(2, 12);
    return b;
  }
  if (slot === "linux") {
    const b = Buffer.alloc(64);
    Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]).copy(b);
    b.writeUInt16LE(2, 16);
    b.writeUInt16LE(62, 18);
    b.writeUInt32LE(1, 20);
    return b;
  }
  const b = Buffer.alloc(128);
  b.write("MZ");
  b.writeUInt32LE(64, 0x3c);
  Buffer.from([0x50, 0x45, 0, 0]).copy(b, 64);
  b.writeUInt16LE(0x8664, 68);
  b.writeUInt16LE(2, 84);
  b.writeUInt16LE(2, 86);
  b.writeUInt16LE(0x20b, 88);
  return b;
}
function fixture(slot = "macos") {
  const config = {
    productName:
      slot === "windows" ? "GitDesktop Flowforever" : "GitEverything",
    identifier: "io.github.flowforever.gitdesktop",
    mainBinaryName: "gitdesktop-flowforever",
    version: "0.15.112",
    app: { windows: [{ label: "main" }] },
    bundle: {
      createUpdaterArtifacts: slot !== "macos",
      resources: { "../LICENSE": "LICENSE", "../NOTICE": "NOTICE" },
      ...(slot === "macos"
        ? { macOS: { bundleVersion: "0.15.112", signingIdentity: "-" } }
        : {}),
    },
    plugins: {
      updater: {
        endpoints: [
          "https://github.com/flowforever/GitDesktop/releases/latest/download/fork-stable.json",
        ],
        pubkey: "synthetic-public-not-key",
        requireSignedVersion: true,
      },
    },
  };
  const common = {
    slot,
    sourceCommit: "a".repeat(40),
    sourceTree: "b".repeat(40),
    sourceVersion: "0.14.0",
    bundleVersion: "0.15.112",
    runNumber: 17,
    runAttempt: 1,
  };
  const input = {
    ...common,
    stableConfig: json(config),
    appCargoManifest: Buffer.from(
      '[package]\nname = "gitdesktop"\nversion = "0.14.0"\n[lib]\n',
    ),
    appCargoLock: Buffer.from("synthetic app lock"),
    frontendPackage: json({ name: "gitdesktop", version: "0.14.0" }),
    frontendLock: Buffer.from("synthetic frontend lock"),
    workerCargoManifest: Buffer.from(
      '[package]\nname = "ge-plugin-host"\nversion = "0.1.0"\n[workspace]\n',
    ),
    workerLock: Buffer.from("synthetic worker lock"),
    workers: (slot === "macos" ? ["x86_64", "aarch64"] : ["x86_64"]).map(
      (arch) => {
        const bytes = binary(slot, arch);
        return {
          arch,
          bytes,
          expectedSize: bytes.length,
          expectedSha256: hash(bytes),
        };
      },
    ),
  };
  // Synthetic independent fixture pins only; this does not simulate signing
  // or grant installed execution authority.
  const pins = {
    ...common,
    inputs: Object.fromEntries(
      INPUTS.map((key) => [key, pin(Buffer.from(input[key]))]),
    ),
    workers: input.workers.map((w) => ({
      arch: w.arch,
      size: w.expectedSize,
      sha256: w.expectedSha256,
    })),
  };
  return { input, pins };
}
function privateRoot(t, resources = true) {
  const root = realpathSync.native(
    mkdtempSync(
      join(realpathSync.native(tmpdir()), "ge-stable-worker-custody-"),
    ),
  );
  if (!WINDOWS) chmodSync(root, 0o700);
  t.after(() => rmSync(root, { recursive: true, force: true }));
  if (resources) mkdirSync(join(root, "resources"), { mode: 0o700 });
  return root;
}
function stagePath(root) {
  return join(root, "resources", "fork-stable-worker-v1");
}
test("stable custody materializes and rechecks exact synthetic Worker resources on every slot", (t) => {
  for (const slot of ["linux", "windows", "macos"]) {
    const root = privateRoot(t),
      { input, pins } = fixture(slot),
      plan = planStableWorkerResources(input);
    const handoff = materializeStableWorkerResources(root, input, pins);
    const r = handoff.receipt;
    assert.equal(r.authority, false);
    assert.equal(r.status, "staged-bytes-only");
    assert.equal(r.stage, stagePath(root));
    assert.equal(r.configSha256, hash(plan.config));
    assert.deepEqual(readFileSync(r.config), plan.config);
    assert.equal(r.files.length, plan.files.length + 1);
    for (const f of plan.files) {
      const path = join(root, ...f.source.split("/"));
      const observed = readFileSync(path);
      assert.deepEqual(observed, f.bytes);
      assert.equal(hash(observed), f.sha256);
      const meta = lstatSync(path);
      assert.ok(meta.isFile() && !meta.isSymbolicLink());
      assert.equal(meta.nlink, 1);
      if (!WINDOWS) assert.equal(meta.mode & 0o777, Number.parseInt(f.mode, 8));
      const record = r.files.find((v) => v.path === path);
      assert.equal(record.bundleDestination, f.destination);
      assert.equal(record.sha256, f.sha256);
    }
    assert.equal(handoff.recheck(), r);
    // No detached signing material or standalone ready marker written.
    assert.ok(!existsSync(join(r.stage, "worker-trust-input-v1")));
    assert.ok(!existsSync(join(r.stage, "ready.json")));
    assert.throws(() => materializeStableWorkerResources(root, input, pins));
    assert.equal(handoff.recheck(), r);
  }
});
test("stable custody refuses preexisting destination without replacing or removing it", (t) => {
  const root = privateRoot(t),
    { input, pins } = fixture();
  const existing = stagePath(root);
  mkdirSync(existing, { mode: 0o700 });
  const sentinel = join(existing, "keep");
  writeFileSync(sentinel, "original");
  assert.throws(() => materializeStableWorkerResources(root, input, pins));
  assert.equal(readFileSync(sentinel, "utf8"), "original");
  assert.deepEqual(readdirSync(existing), ["keep"]);
});
test("stable custody denies input/target pins before any destination reservation", (t) => {
  const root = privateRoot(t),
    { input, pins } = fixture();
  for (const changed of [
    { ...input, sourceCommit: "c".repeat(40) },
    { ...input, appCargoLock: Buffer.from("different") },
    { ...input, stableConfig: Buffer.from("{}") },
    {
      ...input,
      workers: [
        { ...input.workers[0], expectedSha256: "c".repeat(64) },
        input.workers[1],
      ],
    },
  ]) {
    assert.throws(() => materializeStableWorkerResources(root, changed, pins));
    assert.ok(!existsSync(stagePath(root)));
  }
  assert.throws(() =>
    materializeStableWorkerResources(root, input, {
      ...pins,
      inputs: {
        ...pins.inputs,
        workerLock: { size: 1, sha256: "c".repeat(64) },
      },
    }),
  );
  assert.deepEqual(readdirSync(join(root, "resources")), []);
});
test("stable custody rejects symlink or junction root/resource path", (t) => {
  const outer = privateRoot(t, false),
    { input, pins } = fixture();
  const foreign = join(outer, "foreign");
  mkdirSync(foreign, { mode: 0o700 });
  const actual = join(outer, "actual");
  mkdirSync(actual, { mode: 0o700 });
  const alias = join(outer, "alias");
  symlinkSync(actual, alias, WINDOWS ? "junction" : "dir");
  assert.throws(() => materializeStableWorkerResources(alias, input, pins));
  symlinkSync(foreign, join(actual, "resources"), WINDOWS ? "junction" : "dir");
  assert.throws(() => materializeStableWorkerResources(actual, input, pins));
  assert.deepEqual(readdirSync(foreign), []);
});
test("stable custody rejects same-byte inode replacement and hard-linked foreign file", (t) => {
  for (const cause of ["replacement", "hardlink"]) {
    const root = privateRoot(t),
      { input, pins } = fixture("linux");
    const handoff = materializeStableWorkerResources(root, input, pins);
    const config = handoff.receipt.config;
    const old = join(root, "old-config");
    renameSync(config, old);
    const raw = readFileSync(old);
    if (cause === "replacement") {
      writeFileSync(config, raw, { mode: 0o644 });
      if (!WINDOWS) chmodSync(config, 0o644);
    } else linkSync(old, config);
    assert.throws(() => handoff.recheck());
    assert.deepEqual(readFileSync(old), raw);
  }
});
test("stable custody rejects changed bytes, mode, extra child and linked subtree", (t) => {
  for (const cause of [
    "bytes",
    "extra",
    "link",
    ...(WINDOWS ? [] : ["mode"]),
  ]) {
    const root = privateRoot(t),
      { input, pins } = fixture("linux");
    const handoff = materializeStableWorkerResources(root, input, pins);
    const stage = handoff.receipt.stage;
    const target = join(stage, "linux-x86_64");
    if (cause === "bytes") {
      const config = handoff.receipt.config;
      const raw = readFileSync(config);
      raw[0] ^= 1;
      writeFileSync(config, raw);
    } else if (cause === "extra")
      writeFileSync(join(target, "foreign"), "unexpected");
    else if (cause === "mode") chmodSync(handoff.receipt.config, 0o600);
    else {
      const moved = join(root, "moved-workers");
      const workers = join(target, "workers");
      renameSync(workers, moved);
      symlinkSync(moved, workers, WINDOWS ? "junction" : "dir");
    }
    assert.throws(() => handoff.recheck());
  }
});
test("stable custody observed roster loss permanently retires the handoff", (t) => {
  const root = privateRoot(t),
    { input, pins } = fixture("linux");
  const handoff = materializeStableWorkerResources(root, input, pins);
  const extra = join(handoff.receipt.stage, "transient");
  writeFileSync(extra, "unexpected");
  assert.throws(() => handoff.recheck());
  unlinkSync(extra);
  assert.throws(() => handoff.recheck(), /retired/);
});
test("stable custody only accepts a private Unix root and trusted non-writable ancestors", {
  skip: WINDOWS,
}, (t) => {
  const parent = privateRoot(t, false),
    root = join(parent, "root");
  mkdirSync(root, { mode: 0o700 });
  mkdirSync(join(root, "resources"), { mode: 0o700 });
  const { input, pins } = fixture("linux");
  chmodSync(root, 0o755);
  assert.throws(() => materializeStableWorkerResources(root, input, pins));
  chmodSync(root, 0o700);
  chmodSync(parent, 0o777);
  try {
    assert.throws(() => materializeStableWorkerResources(root, input, pins));
  } finally {
    chmodSync(parent, 0o700);
  }
  assert.ok(!existsSync(stagePath(root)));
});
test("stable custody input preflight fails before touching a nonexistent root", () => {
  const { input, pins } = fixture("linux");
  assert.throws(
    () =>
      materializeStableWorkerResources(
        "not-a-canonical-path",
        { ...input, sourceCommit: "c".repeat(40) },
        pins,
      ),
    (e) => !String(e.message).includes("Absolute canonical build root"),
  );
});

const SPOOL_INPUTS = {
  stableConfig: "stable-config.json",
  appCargoManifest: "app-Cargo.toml",
  appCargoLock: "app-Cargo.lock",
  frontendPackage: "frontend-package.json",
  frontendLock: "frontend-lock.yaml",
  workerCargoManifest: "worker-Cargo.toml",
  workerLock: "worker-Cargo.lock",
};
function buildSpool(t, input) {
  const path = privateRoot(t, false);
  for (const key of INPUTS)
    writeFileSync(join(path, SPOOL_INPUTS[key]), input[key], { mode: 0o600 });
  for (const w of input.workers)
    writeFileSync(join(path, "worker-" + w.arch + ".bin"), w.bytes, {
      mode: 0o600,
    });
  return path;
}
test("fixed pre-bundle caller reads exact private files and returns only a recheckable staging handoff", (t) => {
  for (const slot of ["linux", "windows", "macos"]) {
    const root = privateRoot(t),
      { input, pins } = fixture(slot);
    const spool = buildSpool(t, input);
    const plan = planStableWorkerResources(input);
    const handoff = materializeStableWorkerResourcesFromBuildFiles(
      root,
      spool,
      pins,
    );
    assert.equal(handoff.receipt.authority, false);
    assert.equal(handoff.receipt.configSha256, hash(plan.config));
    assert.deepEqual(readFileSync(handoff.receipt.config), plan.config);
    for (const file of plan.files)
      assert.deepEqual(
        readFileSync(join(root, ...file.source.split("/"))),
        file.bytes,
      );
    assert.equal(handoff.recheck(), handoff.receipt);
    // Input bytes remain immutable from the caller's perspective.
    for (const key of INPUTS)
      assert.deepEqual(
        readFileSync(join(spool, SPOOL_INPUTS[key])),
        input[key],
      );
  }
});
test("fixed pre-bundle caller rejects tamper, extra input, missing file, hard link, alias and wrong target pins before staging", (t) => {
  for (const cause of [
    "bytes",
    "extra",
    "missing",
    "link",
    "alias",
    "nest",
    "target",
  ]) {
    const root = privateRoot(t),
      { input, pins } = fixture("macos");
    let spool = buildSpool(t, input);
    const config = join(spool, SPOOL_INPUTS.stableConfig);
    if (cause === "bytes") {
      const raw = Buffer.from(input.stableConfig);
      raw[0] ^= 1;
      writeFileSync(config, raw);
    } else if (cause === "extra") {
      writeFileSync(join(spool, "extra"), "foreign");
    } else if (cause === "missing") {
      unlinkSync(config);
    } else if (cause === "link") {
      const sibling = privateRoot(t, false);
      const external = join(sibling, "foreign");
      renameSync(config, external);
      linkSync(external, config);
    } else if (cause === "alias") {
      const sibling = privateRoot(t, false);
      const alias = join(sibling, "alias");
      symlinkSync(spool, alias, WINDOWS ? "junction" : "dir");
      spool = alias;
    } else if (cause === "nest") {
      const nested = join(root, "spool");
      renameSync(spool, nested);
      spool = nested;
    } else {
      pins.workers[0].arch = "unsupported";
    }
    assert.throws(() =>
      materializeStableWorkerResourcesFromBuildFiles(root, spool, pins),
    );
    assert.ok(!existsSync(stagePath(root)));
  }
});
test("fixed pre-bundle caller rejects unbounded or malformed pins before filesystem read", () => {
  const { pins } = fixture("macos");
  pins.inputs.stableConfig.size = Number.MAX_SAFE_INTEGER;
  assert.throws(
    () =>
      materializeStableWorkerResourcesFromBuildFiles(
        "no-root",
        "no-spool",
        pins,
      ),
    (e) =>
      !String(e.message).includes("Absolute canonical input spool required"),
  );
});

test("fixed pre-bundle caller rejects destination identity replacement at source-to-stage handoff", (t) => {
  const parent = privateRoot(t, false),
    root = join(parent, "target");
  mkdirSync(root, { mode: 0o700 });
  mkdirSync(join(root, "resources"), { mode: 0o700 });
  const { input, pins } = fixture("linux");
  const spool = buildSpool(t, input),
    original = pins.sourceCommit;
  const old = join(parent, "old-target");
  let reads = 0;
  // Synthetic synchronous race trigger, not an accepted provenance source.
  // The second identity access occurs during snapshot after spool custody;
  // any newly captured destination would wrongly adopt the replacement.
  Object.defineProperty(pins, "sourceCommit", {
    enumerable: true,
    get() {
      if (++reads === 2) {
        renameSync(root, old);
        mkdirSync(root, { mode: 0o700 });
        mkdirSync(join(root, "resources"), { mode: 0o700 });
      }
      return original;
    },
  });
  assert.throws(
    () => materializeStableWorkerResourcesFromBuildFiles(root, spool, pins),
    /Target root identity changed/,
  );
  assert.equal(reads, 2);
  assert.ok(!existsSync(stagePath(root)));
  assert.ok(!existsSync(stagePath(old)));
});
