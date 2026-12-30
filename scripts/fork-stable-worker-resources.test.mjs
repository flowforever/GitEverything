import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import {
  planStableWorkerResources,
  verifyStableWorkerResourcePlan,
} from "../.github/scripts/fork-stable-worker-resources.mjs";

const STABLE_ID = "io.github.flowforever.gitdesktop";
const ENDPOINT =
  "https://github.com/flowforever/GitDesktop/releases/latest/download/fork-stable.json";
const sha = (raw) => createHash("sha256").update(raw).digest("hex");
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + "\n");
function elf(arch) {
  const b = Buffer.alloc(64);
  Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1]).copy(b);
  b.writeUInt16LE(2, 16);
  b.writeUInt16LE(arch === "x86_64" ? 62 : 183, 18);
  b.writeUInt32LE(1, 20);
  return b;
}
function macho(arch) {
  const b = Buffer.alloc(32);
  b.writeUInt32LE(0xfeedfacf, 0);
  b.writeUInt32LE(arch === "x86_64" ? 0x01000007 : 0x0100000c, 4);
  b.writeUInt32LE(2, 12);
  return b;
}
function pe(arch) {
  const b = Buffer.alloc(128);
  b.write("MZ", 0, "ascii");
  b.writeUInt32LE(64, 0x3c);
  Buffer.from([0x50, 0x45, 0, 0]).copy(b, 64);
  b.writeUInt16LE(arch === "x86_64" ? 0x8664 : 0xaa64, 68);
  b.writeUInt16LE(2, 84);
  b.writeUInt16LE(2, 86);
  b.writeUInt16LE(0x20b, 88);
  return b;
}
function worker(arch, bytes) {
  return {
    arch,
    expectedSize: bytes.length,
    expectedSha256: sha(bytes),
    bytes,
  };
}
function fixture(slot) {
  const config = {
    productName:
      slot === "windows" ? "GitDesktop Flowforever" : "GitEverything",
    mainBinaryName: "gitdesktop-flowforever",
    identifier: STABLE_ID,
    version: "0.15.112",
    app: { windows: [{ label: "main", title: "GitEverything" }] },
    bundle: {
      createUpdaterArtifacts: slot !== "macos",
      resources: { "../LICENSE": "LICENSE", "../NOTICE": "NOTICE" },
      ...(slot === "macos"
        ? {
            macOS: {
              bundleVersion: "0.15.112",
              signingIdentity: "-",
              infoPlist: "native/FinderInfo.plist",
            },
          }
        : {}),
      ...(slot === "windows"
        ? { windows: { nsis: { installerHooks: "windows/folder-menu.nsh" } } }
        : {}),
    },
    plugins: {
      updater: {
        endpoints: [ENDPOINT],
        pubkey: "synthetic-public-fixture-not-a-key",
        requireSignedVersion: true,
      },
    },
  };
  return {
    slot,
    sourceCommit: "a".repeat(40),
    sourceTree: "b".repeat(40),
    sourceVersion: "0.14.0",
    bundleVersion: "0.15.112",
    runNumber: 17,
    runAttempt: 1,
    stableConfig: json(config),
    appCargoManifest: Buffer.from(
      '[package]\nname = "gitdesktop"\nversion = "0.14.0"\n\n[lib]\n',
    ),
    appCargoLock: Buffer.from("synthetic app lock"),
    frontendPackage: json({ name: "gitdesktop", version: "0.14.0" }),
    frontendLock: Buffer.from("synthetic frontend lock"),
    workerCargoManifest: Buffer.from(
      '[package]\nname = "ge-plugin-host"\nversion = "0.1.0"\n[workspace]\n',
    ),
    workerLock: Buffer.from("synthetic worker lock"),
    workers:
      slot === "macos"
        ? [
            worker("x86_64", macho("x86_64")),
            worker("aarch64", macho("aarch64")),
          ]
        : [worker("x86_64", slot === "linux" ? elf("x86_64") : pe("x86_64"))],
  };
}
function find(plan, target, relative) {
  return plan.files.find(
    (f) => f.destination === "worker-resources-v1/" + target + "/" + relative,
  );
}
function inspectTarget(input, plan, arch) {
  const target = input.slot + "-" + arch;
  const suffix = input.slot === "windows" ? ".exe" : "";
  const name = "ge-plugin-host-" + target + suffix;
  const identityFile = find(plan, target, "app-identity.json");
  const manifestFile = find(plan, target, "worker-manifest.json");
  const binaryFile = find(plan, target, "workers/" + name);
  const identity = JSON.parse(identityFile.bytes),
    manifest = JSON.parse(manifestFile.bytes);
  const w = input.workers.find((row) => row.arch === arch);
  assert.deepEqual(identity, {
    schemaVersion: 1,
    channel: "fork-stable",
    sourceSha: input.sourceCommit,
    sourceTree: input.sourceTree,
    sourceVersion: "0.14.0",
    bundleVersion: "0.15.112",
    appIdentifier: STABLE_ID,
    runNumber: 17,
    runAttempt: 1,
    platform: input.slot,
    arch,
    appConfigSha256: sha(plan.config),
    appCargoManifestSha256: sha(input.appCargoManifest),
    appCargoLockSha256: sha(input.appCargoLock),
    frontendPackageSha256: sha(input.frontendPackage),
    frontendLockSha256: sha(input.frontendLock),
  });
  assert.deepEqual(manifest, {
    appIdentifier: STABLE_ID,
    bundleVersion: "0.15.112",
    sourceVersion: "0.14.0",
    appManifestSha256: sha(identityFile.bytes),
    workerVersion: "0.1.0",
    workerLockSha256: sha(input.workerLock),
    platform: input.slot,
    arch,
    abi: "1.0.0",
    requestMagic: "GEWASM1Q",
    responseMagic: "GEWASM1R",
    relativePath: "workers/" + name,
    bytes: w.expectedSize,
    binarySha256: w.expectedSha256,
  });
  assert.equal(binaryFile.mode, "0755");
  assert.equal(binaryFile.sha256, w.expectedSha256);
  assert.equal(sha(binaryFile.bytes), w.expectedSha256);
  assert.equal(identityFile.mode, "0644");
  assert.equal(manifestFile.mode, "0644");
  for (const file of [identityFile, manifestFile, binaryFile]) {
    assert.equal(
      file.source,
      "resources/fork-stable-worker-v1/" +
        file.destination.slice("worker-resources-v1/".length),
    );
    assert.equal(
      JSON.parse(plan.config).bundle.resources[file.source],
      file.destination,
    );
  }
  assert.ok(
    plan.detachedInputs.includes(
      "worker-trust-input-v1/" + target + "/release-policy.sig",
    ),
  );
  assert.ok(
    !plan.files.some(
      (f) =>
        f.destination.includes("worker-trust-input") ||
        f.destination.endsWith(".sig"),
    ),
  );
}
test("stable Linux and Windows exact native identity and manifest fields", () => {
  for (const slot of ["linux", "windows"]) {
    const input = fixture(slot),
      plan = planStableWorkerResources(input);
    assert.equal(plan.authority, false);
    assert.equal(plan.files.length, 3);
    assert.equal(plan.detachedInputs.length, 4);
    inspectTarget(input, plan, "x86_64");
    verifyStableWorkerResourcePlan(input, plan);
  }
});
test("universal macOS selects both thin targets with deterministic config and separate receipts", () => {
  const input = fixture("macos"),
    plan = planStableWorkerResources(input);
  assert.equal(plan.files.length, 6);
  assert.equal(plan.detachedInputs.length, 8);
  inspectTarget(input, plan, "x86_64");
  inspectTarget(input, plan, "aarch64");
  const x = find(plan, "macos-x86_64", "app-identity.json"),
    a = find(plan, "macos-aarch64", "app-identity.json");
  assert.notEqual(x.sha256, a.sha256);
  const reverse = planStableWorkerResources({
    ...input,
    workers: [...input.workers].reverse(),
  });
  assert.deepEqual(reverse, plan);
  const original = JSON.parse(input.stableConfig),
    merged = JSON.parse(plan.config);
  const { resources, ...bundle } = merged.bundle;
  assert.deepEqual(
    { ...merged, bundle: { ...bundle, resources: original.bundle.resources } },
    original,
  );
  assert.equal(Object.keys(resources).length, 8);
  assert.equal(plan.configSha256, sha(plan.config));
  verifyStableWorkerResourcePlan(input, plan);
});
test("missing, duplicate, foreign, fat or incorrect Worker target is denied", () => {
  const i = fixture("macos");
  for (const workers of [
    [i.workers[0]],
    [i.workers[0], i.workers[0]],
    [worker("aarch64", macho("x86_64")), i.workers[0]],
    [worker("aarch64", Buffer.from("fat or non-Mach-O")), i.workers[0]],
    [
      worker("aarch64", macho("aarch64")),
      worker("linux-x86_64", elf("x86_64")),
    ],
  ]) {
    assert.throws(() => planStableWorkerResources({ ...i, workers }));
  }
  for (const slot of ["linux", "windows"]) {
    const input = fixture(slot),
      w = input.workers[0];
    const wrong = slot === "linux" ? elf("aarch64") : pe("aarch64");
    assert.throws(() =>
      planStableWorkerResources({
        ...input,
        workers: [worker("x86_64", wrong)],
      }),
    );
    assert.throws(() =>
      planStableWorkerResources({
        ...input,
        workers: [{ ...w, expectedSize: w.expectedSize + 1 }],
      }),
    );
    assert.throws(() =>
      planStableWorkerResources({
        ...input,
        workers: [{ ...w, expectedSha256: "c".repeat(64) }],
      }),
    );
  }
});
test("exact fork stable config and source/channel pins required", () => {
  const input = fixture("macos");
  for (const mutate of [
    (c) => {
      c.identifier = "io.github.flowforever.giteverything.refactor-preview";
    },
    (c) => {
      c.identifier = "com.thebguy.gitdesktop";
    },
    (c) => {
      c.version = "0.15.113";
    },
    (c) => {
      c.bundle.macOS.bundleVersion = "0.15.113";
    },
    (c) => {
      c.bundle.resources.test =
        "worker-resources-v1/macos-x86_64/app-identity.json";
    },
    (c) => {
      c.bundle.createUpdaterArtifacts = true;
    },
    (c) => {
      c.plugins.updater.endpoints = ["https://example.invalid/preview"];
    },
    (c) => {
      c.plugins.updater.requireSignedVersion = false;
    },
  ]) {
    const c = JSON.parse(input.stableConfig);
    mutate(c);
    assert.throws(() =>
      planStableWorkerResources({ ...input, stableConfig: json(c) }),
    );
  }
  const duplicate = Buffer.from(
    input.stableConfig
      .toString()
      .replace('"identifier":', '"identifier":"foreign.app",\n  "identifier":'),
  );
  assert.throws(() =>
    planStableWorkerResources({ ...input, stableConfig: duplicate }),
  );
  for (const delta of [
    { sourceCommit: "0".repeat(40) },
    { sourceTree: "b".repeat(64) },
    { sourceVersion: "0.15.112" },
    { runAttempt: 0 },
    { bundleVersion: "0.14.0" },
    {
      workerCargoManifest: Buffer.from(
        '[package]\nname = "ge-plugin-host"\nversion = "0.2.0"\n',
      ),
    },
    { frontendPackage: json({ name: "gitdesktop", version: "0.15.112" }) },
    {
      frontendPackage: Buffer.from(
        '{"name":"gitdesktop","version":"0.15.112","version":"0.14.0"}\n',
      ),
    },
    { authority: true },
  ])
    assert.throws(() => planStableWorkerResources({ ...input, ...delta }));
});
test("observed staging refuses missing, unexpected, swapped or modified resource/config bytes", () => {
  const input = fixture("macos");
  function reject(mutate) {
    const plan = planStableWorkerResources(input);
    mutate(plan);
    assert.throws(() => verifyStableWorkerResourcePlan(input, plan));
  }
  reject((p) => p.files.pop());
  reject((p) => p.files.push({ ...p.files[0] }));
  reject((p) => {
    p.files[0] = {
      ...p.files[0],
      destination: "worker-resources-v1/macos-x86_64/../../app-identity.json",
    };
  });
  reject((p) => {
    p.files[0] = { ...p.files[0], source: "../../foreign" };
  });
  reject((p) => {
    p.files[0] = { ...p.files[0], mode: "0755" };
  });
  reject((p) => {
    p.files[0] = { ...p.files[0], bytes: Buffer.from("{}") };
  });
  reject((p) => {
    p.files[1] = { ...p.files[1], sha256: "c".repeat(64) };
  });
  reject((p) => {
    const b = Buffer.from(p.files[2].bytes);
    b[0] ^= 1;
    p.files[2] = { ...p.files[2], bytes: b };
  });
  reject((p) => {
    p.config = Buffer.from("{}");
  });
  reject((p) => {
    p.detachedInputs[0] = "release-policy.sig";
  });
  reject((p) => {
    p.authority = true;
  });
});
test("same-shape unsigned bytes cannot substitute a separately pinned Worker", () => {
  const input = fixture("linux"),
    plan = planStableWorkerResources(input);
  const changed = Buffer.from(input.workers[0].bytes);
  changed[63] = 1;
  // Header unchanged, but the independent expected whole-file digest fails.
  assert.throws(() =>
    planStableWorkerResources({
      ...input,
      workers: [{ ...input.workers[0], bytes: changed }],
    }),
  );
  const observed = {
    ...plan,
    files: plan.files.map((row) =>
      row.destination.endsWith("ge-plugin-host-linux-x86_64")
        ? { ...row, bytes: changed, sha256: sha(changed) }
        : row,
    ),
  };
  assert.throws(() => verifyStableWorkerResourcePlan(input, observed));
});
