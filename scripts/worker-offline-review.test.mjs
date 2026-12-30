import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createPrivateKey,
  createPublicKey,
  sign,
  createHash,
} from "node:crypto";
import {
  reviewBundle,
  signingMessage,
  strictJson,
} from "./worker-offline-review.mjs";
const hash = (v) => createHash("sha256").update(v).digest("hex");
const raw = (v) => Buffer.from(JSON.stringify(v), "utf8");
// Deterministic synthetic test-only Ed25519 seeds. Never real signing keys.
function fixtureKey(n) {
  const key = createPrivateKey({
    key: Buffer.concat([
      Buffer.from("302e020100300506032b657004220420", "hex"),
      Buffer.alloc(32, n),
    ]),
    format: "der",
    type: "pkcs8",
  });
  return {
    key,
    pub: createPublicKey(key)
      .export({ type: "spki", format: "der" })
      .subarray(-32)
      .toString("hex"),
  };
}
const keys = Array.from({ length: 8 }, (_, i) => fixtureKey(i + 1));
const world = "giteverything:extension/authorized-transform@1.0.0";
const imp = "giteverything:extension/authorized-snapshot@1.0.0";
const now = 100000;
function fixture() {
  const input = {
    worker: Buffer.from("inert test Worker bytes"),
    workerLock: Buffer.from("synthetic lock"),
    installerInspector: raw({ fixture: true }),
    component: Buffer.from([0, 97, 115, 109, 13, 0, 1, 0, 42]),
    installer: Buffer.from("inert installer"),
  };
  const p = {
    appIdentifier: "io.github.flowforever.giteverything.refactor-preview",
    sourceVersion: "3.44.0",
    bundleVersion: "3.44.1",
    sourceCommit: "a".repeat(40),
    sourceTree: "b".repeat(40),
    platform: "linux",
    arch: "x86_64",
    workerSignerId: "fixture-worker",
    workerSignerPublicKey: keys[0].pub,
    releaseRootPublicKey: keys[1].pub,
    installerRootPublicKey: keys[2].pub,
    ownerRootPublicKey: keys[3].pub,
    stateRootPublicKey: keys[4].pub,
    abi1CatalogPublicKey: keys[5].pub,
    abi2CatalogPublicKey: keys[6].pub,
    ownerConsentPublicKey: keys[7].pub,
  };
  input.appIdentity = raw({
    schemaVersion: 1,
    channel: "refactor-preview",
    sourceSha: p.sourceCommit,
    sourceTree: p.sourceTree,
    sourceVersion: p.sourceVersion,
    bundleVersion: p.bundleVersion,
    appIdentifier: p.appIdentifier,
    runNumber: 1,
    runAttempt: 1,
    platform: p.platform,
    arch: p.arch,
    appConfigSha256: "1".repeat(64),
    appCargoManifestSha256: "2".repeat(64),
    appCargoLockSha256: "3".repeat(64),
    frontendPackageSha256: "4".repeat(64),
    frontendLockSha256: "5".repeat(64),
  });
  p.appIdentitySha256 = hash(input.appIdentity);
  p.workerLockSha256 = hash(input.workerLock);
  p.workerBinarySha256 = hash(input.worker);
  p.installerSha256 = hash(input.installer);
  p.installerInspectorSha256 = hash(input.installerInspector);
  const w = {
    appIdentifier: p.appIdentifier,
    bundleVersion: p.bundleVersion,
    sourceVersion: p.sourceVersion,
    appManifestSha256: p.appIdentitySha256,
    workerVersion: "0.1.0",
    workerLockSha256: p.workerLockSha256,
    platform: p.platform,
    arch: p.arch,
    abi: "1.0.0",
    requestMagic: "GEWASM1Q",
    responseMagic: "GEWASM1R",
    relativePath: "workers/ge-plugin-host-linux-x86_64",
    bytes: input.worker.length,
    binarySha256: p.workerBinarySha256,
  };
  input.workerManifest = raw(w);
  p.workerManifestSha256 = hash(input.workerManifest);
  const fields = [
    "appIdentifier",
    "sourceVersion",
    "bundleVersion",
    "sourceCommit",
    "sourceTree",
    "appIdentitySha256",
    "installerSha256",
    "installerInspectorSha256",
    "workerManifestSha256",
    "workerLockSha256",
    "platform",
    "arch",
  ];
  const installed = Object.fromEntries(fields.map((k) => [k, p[k]]));
  const r = {
    schemaVersion: 1,
    signerId: p.workerSignerId,
    ...installed,
    applicationIdentifier: p.appIdentifier,
    workerBinarySha256: p.workerBinarySha256,
    workerBytes: w.bytes,
    workerVersion: w.workerVersion,
    abi: w.abi,
    requestMagic: w.requestMagic,
    responseMagic: w.responseMagic,
  };
  delete r.appIdentifier;
  const pol = {
    schemaVersion: 1,
    sequence: 7,
    notBefore: now - 1,
    expires: now + 10,
    enabled: true,
    installed,
    workerSignerId: p.workerSignerId,
    workerSignerPublicKey: keys[0].pub,
    catalogSignerPublicKey: keys[5].pub,
    revokedSignerSha256: [],
  };
  const m = {
    schemaVersion: 3,
    id: "example.demo",
    publisher: "example",
    version: "1.0.0",
    pluginApiVersion: "1.0.0",
    runtime: {
      kind: "wasm-component",
      abi: "2.0.0",
      world,
      entry: "component.wasm",
      componentBytes: input.component.length,
      componentSha256: hash(input.component),
      imports: [imp],
      exports: ["abi-version", "run"],
    },
    permissions: [],
    activationEvents: [],
  };
  input.pluginManifest = raw(m);
  p.pluginManifestSha256 = hash(input.pluginManifest);
  p.pluginComponentSha256 = hash(input.component);
  const ph = createHash("sha256").update(
    "GitEverything executable component package v3\0",
  );
  for (const [name, data] of [
    ["manifest.json", input.pluginManifest],
    ["component.wasm", input.component],
  ]) {
    const l = Buffer.alloc(8),
      n = Buffer.alloc(8);
    l.writeBigUInt64BE(BigInt(name.length));
    n.writeBigUInt64BE(BigInt(data.length));
    ph.update(l).update(name).update(n).update(data);
  }
  const c = {
    schemaVersion: 1,
    purpose: "inactive-authorized-snapshot-abi2",
    pluginApiVersion: "1.0.0",
    abi: "2.0.0",
    world,
    requiredImport: imp,
    id: m.id,
    publisher: m.publisher,
    version: m.version,
    sourceKind: "local-directory",
    sourceLocatorSha256: "6".repeat(64),
    resolvedMaterialSha256: "7".repeat(64),
    manifestSha256: p.pluginManifestSha256,
    componentSha256: p.pluginComponentSha256,
    packageSha256: ph.digest("hex"),
    appSourceVersion: p.sourceVersion,
    appBundleVersion: p.bundleVersion,
    worker: {
      abi: "2.0.0",
      requestMagic: "GEWASM2Q",
      responseMagic: "GEWASM2R",
      signerSha256: hash(Buffer.from(keys[0].pub, "hex")),
      binarySha256: p.workerBinarySha256,
      appSourceVersion: p.sourceVersion,
      appBundleVersion: p.bundleVersion,
    },
  };
  const lock = {
    schemaVersion: 3,
    sourceKind: c.sourceKind,
    sourceLocatorSha256: c.sourceLocatorSha256,
    resolvedMaterialSha256: c.resolvedMaterialSha256,
    pluginId: c.id,
    publisher: c.publisher,
    pluginVersion: c.version,
    pluginApiVersion: c.pluginApiVersion,
    appSourceVersion: c.appSourceVersion,
    appBundleVersion: c.appBundleVersion,
    manifestSha256: c.manifestSha256,
    componentSha256: c.componentSha256,
    packageSha256: c.packageSha256,
  };
  input.sourceLock = raw(lock);
  p.pluginSourceLockSha256 = hash(input.sourceLock);
  c.sourceLockSha256 = p.pluginSourceLockSha256;
  function seal() {
    input.receipt = raw(r);
    input.receiptSig = sign(
      null,
      signingMessage("receipt", input.receipt),
      keys[0].key,
    );
    p.expectedReceiptSha256 = hash(input.receipt);
    pol.deploymentReceiptSha256 = p.expectedReceiptSha256;
    c.worker.receiptSha256 = p.expectedReceiptSha256;
    input.policy = raw(pol);
    input.policySig = sign(
      null,
      signingMessage("policy", input.policy),
      keys[1].key,
    );
    p.expectedPolicySha256 = hash(input.policy);
    input.catalog = raw(c);
    input.catalogSig = sign(
      null,
      signingMessage("abi2", input.catalog),
      keys[6].key,
    );
    p.expectedCatalogSha256 = hash(input.catalog);
    input.pins = raw(p);
    return input;
  }
  return { seal, p, r, pol, c, input };
}
test("exact detached review grants nothing, synthetic only", () => {
  const f = fixture();
  const result = reviewBundle(f.seal(), now);
  assert.equal(result.signedBytesMatched, true);
  for (const k of [
    "activationAuthorized",
    "installedIdentityAuthenticated",
    "ownerAttested",
    "protectedStateVerified",
    "platformContainmentVerified",
    "componentTypeValidated",
  ])
    assert.equal(result[k], false);
});
test("missing, tampered bytes, wrong role and wrong domain refused", () => {
  for (const kind of ["receipt", "policy", "catalog"]) {
    const f = fixture();
    const i = f.seal();
    i[kind + "Sig"] = Buffer.alloc(0);
    assert.throws(() => reviewBundle(i, now));
    f.seal();
    i[kind + "Sig"] = sign(
      null,
      signingMessage("harness", i[kind]),
      keys[{ receipt: 0, policy: 1, catalog: 6 }[kind]].key,
    );
    assert.throws(() => reviewBundle(i, now));
    f.seal();
    i[kind + "Sig"] = sign(
      null,
      signingMessage(kind === "catalog" ? "abi2" : kind, i[kind]),
      keys[7].key,
    );
    assert.throws(() => reviewBundle(i, now));
  }
  const f = fixture();
  const i = f.seal();
  i.worker = Buffer.from("other");
  assert.throws(() => reviewBundle(i, now));
});
test("correctly signed wrong source, receipt, policy or catalog still refused", () => {
  for (const mutate of [
    (f) => (f.r.sourceTree = "c".repeat(40)),
    (f) => (f.pol.installed.appIdentifier = "other.app"),
    (f) => (f.pol.enabled = false),
    (f) => (f.pol.sequence = 0),
    (f) =>
      (f.pol.revokedSignerSha256 = [hash(Buffer.from(keys[0].pub, "hex"))]),
    (f) => (f.c.worker.binarySha256 = "d".repeat(64)),
    (f) => (f.c.abi = "1.0.0"),
    (f) => (f.c.packageSha256 = "e".repeat(64)),
    (f) => (f.c.extra = true),
  ]) {
    const f = fixture();
    mutate(f);
    assert.throws(() => reviewBundle(f.seal(), now));
  }
});
test("expired, foreign role collision, and unsigned installer mismatch denied", () => {
  const f = fixture();
  const i = f.seal();
  assert.throws(() => reviewBundle(i, now + 11));
  f.p.ownerConsentPublicKey = f.p.releaseRootPublicKey;
  assert.throws(() => reviewBundle(f.seal(), now));
  const g = fixture();
  g.input.installer = Buffer.from("tampered installer");
  assert.throws(() => reviewBundle(g.seal(), now));
});
test("strict JSON duplicate escaped keys and malformed integer refused", () => {
  for (const s of [
    '{"a":1,"\\u0061":2}',
    '{"x":1.0}',
    '{"x":9007199254740992}',
    '{"x":1}garbage',
    '{"x":true,}',
    "[1,]",
    '{"x":"\\ud800"}',
    '{"\\udc00":1}',
  ])
    assert.throws(() => strictJson(Buffer.from(s)));
  assert.equal(strictJson(Buffer.from('{"a":1}')).a, 1);
});
test("raw domain and big-endian length exact, no private key I/O", () => {
  const x = Buffer.from('{"a":1}');
  const h = Buffer.from("GitEverything Worker Deployment Receipt V1\0");
  assert.deepEqual(
    signingMessage("receipt", x),
    Buffer.concat([h, Buffer.from([0, 0, 0, x.length]), x]),
  );
});

test("embedded NUL field cannot alias exact native field membership", () => {
  const f = fixture();
  const i = f.seal();
  // Merging two adjacent sorted field names with NUL collides under
  // delimiter-join equality, but is not the exact native set.
  const p = JSON.parse(i.pins);
  delete p.appIdentifier;
  delete p.appIdentitySha256;
  p["appIdentifier\0appIdentitySha256"] = "combined";
  i.pins = raw(p);
  assert.throws(() => reviewBundle(i, now), /review pin fields/);
  const g = fixture();
  delete g.pol.installed.appIdentifier;
  delete g.pol.installed.appIdentitySha256;
  g.pol.installed["appIdentifier\0appIdentitySha256"] = "combined";
  assert.throws(() => reviewBundle(g.seal(), now), /policy installed fields/);
});
