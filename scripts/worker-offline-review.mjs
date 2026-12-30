// Offline artifact review only. Never starts a process, reads a private key,
// installs a package, provisions a trust service, or issues an execution grant.
import { createHash, createPublicKey, verify } from "node:crypto";
import {
  openSync,
  closeSync,
  fstatSync,
  readSync,
  constants,
  lstatSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const MAX_JSON = 16 * 1024;
const MAX_WORKER = 256 * 1024 * 1024;
const MAX_COMPONENT = 1024 * 1024;
const DOMAINS = Object.freeze({
  receipt: "GitEverything Worker Deployment Receipt V1\0",
  policy: "GitEverything Installed Worker Trust Policy V1\0",
  abi2: "GitEverything executable ABI2 compatibility catalog v1\0",
  harness: "GitEverything External Adapter Release Catalog V1\0",
});
const CORE = "giteverything:extension/authorized-transform@1.0.0";
const IMPORT = "giteverything:extension/authorized-snapshot@1.0.0";
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const fail = (name) => {
  throw new Error(name);
};
const need = (value, name) => {
  if (!value) fail(name);
};
const hex = (v) =>
  typeof v === "string" && /^[0-9a-f]{64}$/.test(v) && !/^0+$/.test(v);
const git = (v) =>
  typeof v === "string" &&
  /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(v) &&
  !/^0+$/.test(v);
const label = (v) =>
  typeof v === "string" && /^[A-Za-z0-9._+-]{1,128}$/.test(v);
const stable = (v) =>
  typeof v === "string" &&
  /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/.test(v) &&
  v.length <= 128 &&
  v.split(".").every((n) => Number(n) <= 0xffffffff);
const int = (v) => Number.isSafeInteger(v) && v >= 0;
const segment = (v) =>
  typeof v === "string" &&
  /^[a-z0-9][a-z0-9-]{0,62}$/.test(v) &&
  !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/.test(v);
const pluginId = (v) =>
  typeof v === "string" &&
  v.split(".").length === 2 &&
  v.split(".").every(segment);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function fields(obj, names, label) {
  need(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      Object.keys(obj).length === names.length &&
      names.every((key) => Object.hasOwn(obj, key)),
    label,
  );
}
function checks(a, b, keys, what) {
  for (const key of keys) need(a[key] === b[key], what + ":" + key);
}
function bounded(raw, max, why) {
  need(Buffer.isBuffer(raw) && raw.length > 0 && raw.length <= max, why);
  return raw;
}
// Strict limited parser: rejects duplicate keys (including escaped spelling),
// non-integer/non-safe numbers, invalid UTF-8 and excessive depth. This review
// intentionally accepts a strict subset of native u64 JSON, never more.
export function strictJson(raw) {
  bounded(raw, MAX_JSON, "JSON bounds");
  const s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    raw,
  );
  let i = 0,
    count = 0;
  const ws = () => {
    while (i < s.length && /[ \t\r\n]/.test(s[i])) i++;
  };
  function str() {
    need(s[i] === '"', "JSON string");
    const start = i++;
    while (i < s.length) {
      const c = s[i++];
      if (c === '"') {
        const decoded = JSON.parse(s.slice(start, i));
        need(decoded.isWellFormed(), "JSON invalid Unicode");
        return decoded;
      }
      if (c === "\\") {
        need(i < s.length, "JSON escape");
        i++;
      } else need(c.charCodeAt(0) >= 32, "JSON control");
    }
    fail("JSON string termination");
  }
  function value(depth) {
    need(depth <= 16 && ++count <= 4096, "JSON complexity");
    ws();
    if (s[i] === '"') return str();
    if (s[i] === "{") {
      i++;
      ws();
      const out = Object.create(null);
      if (s[i] === "}") {
        i++;
        return out;
      }
      for (;;) {
        ws();
        const k = str();
        need(!Object.hasOwn(out, k), "JSON duplicate field");
        ws();
        need(s[i++] === ":", "JSON colon");
        out[k] = value(depth + 1);
        ws();
        if (s[i] === "}") {
          i++;
          return out;
        }
        need(s[i++] === ",", "JSON object delimiter");
      }
    }
    if (s[i] === "[") {
      i++;
      ws();
      const out = [];
      if (s[i] === "]") {
        i++;
        return out;
      }
      for (;;) {
        out.push(value(depth + 1));
        ws();
        if (s[i] === "]") {
          i++;
          return out;
        }
        need(s[i++] === ",", "JSON array delimiter");
      }
    }
    for (const [literal, v] of [
      ["true", true],
      ["false", false],
      ["null", null],
    ]) {
      if (s.startsWith(literal, i)) {
        i += literal.length;
        return v;
      }
    }
    const n = /^(?:0|[1-9][0-9]*)/.exec(s.slice(i));
    need(n, "JSON scalar");
    i += n[0].length;
    const v = Number(n[0]);
    need(int(v), "JSON integer range");
    return v;
  }
  const out = value(0);
  ws();
  need(i === s.length, "JSON trailing content");
  return out;
}
export function signingMessage(kind, raw) {
  need(Object.hasOwn(DOMAINS, kind), "record kind");
  bounded(raw, MAX_JSON, "record bounds");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(raw.length);
  return Buffer.concat([Buffer.from(DOMAINS[kind], "utf8"), len, raw]);
}
function verified(kind, raw, sig, key) {
  need(
    hex(key) && Buffer.isBuffer(sig) && sig.length === 64,
    "public key or signature",
  );
  const der = Buffer.concat([
    Buffer.from("302a300506032b6570032100", "hex"),
    Buffer.from(key, "hex"),
  ]);
  need(
    verify(
      null,
      signingMessage(kind, raw),
      createPublicKey({ key: der, format: "der", type: "spki" }),
      sig,
    ),
    "signature mismatch:" + kind,
  );
  return strictJson(raw);
}
const INST = [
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
const RECEIPT = [
  "schemaVersion",
  "signerId",
  "sourceCommit",
  "sourceTree",
  "applicationIdentifier",
  "sourceVersion",
  "bundleVersion",
  "appIdentitySha256",
  "installerSha256",
  "installerInspectorSha256",
  "workerManifestSha256",
  "workerLockSha256",
  "workerBinarySha256",
  "workerBytes",
  "workerVersion",
  "platform",
  "arch",
  "abi",
  "requestMagic",
  "responseMagic",
];
const WORKER = [
  "appIdentifier",
  "bundleVersion",
  "sourceVersion",
  "appManifestSha256",
  "workerVersion",
  "workerLockSha256",
  "platform",
  "arch",
  "abi",
  "requestMagic",
  "responseMagic",
  "relativePath",
  "bytes",
  "binarySha256",
];
const POLICY = [
  "schemaVersion",
  "sequence",
  "notBefore",
  "expires",
  "enabled",
  "installed",
  "workerSignerId",
  "workerSignerPublicKey",
  "catalogSignerPublicKey",
  "deploymentReceiptSha256",
  "revokedSignerSha256",
];
const APP = [
  "schemaVersion",
  "channel",
  "sourceSha",
  "sourceTree",
  "sourceVersion",
  "bundleVersion",
  "appIdentifier",
  "runNumber",
  "runAttempt",
  "platform",
  "arch",
  "appConfigSha256",
  "appCargoManifestSha256",
  "appCargoLockSha256",
  "frontendPackageSha256",
  "frontendLockSha256",
];
const LOCK = [
  "schemaVersion",
  "sourceKind",
  "sourceLocatorSha256",
  "resolvedMaterialSha256",
  "pluginId",
  "publisher",
  "pluginVersion",
  "pluginApiVersion",
  "appSourceVersion",
  "appBundleVersion",
  "manifestSha256",
  "componentSha256",
  "packageSha256",
];
const CAT = [
  "schemaVersion",
  "purpose",
  "pluginApiVersion",
  "abi",
  "world",
  "requiredImport",
  "id",
  "publisher",
  "version",
  "sourceKind",
  "sourceLocatorSha256",
  "resolvedMaterialSha256",
  "manifestSha256",
  "componentSha256",
  "packageSha256",
  "sourceLockSha256",
  "appSourceVersion",
  "appBundleVersion",
  "worker",
];
const CATW = [
  "abi",
  "requestMagic",
  "responseMagic",
  "receiptSha256",
  "signerSha256",
  "binarySha256",
  "appSourceVersion",
  "appBundleVersion",
];
const MAN = [
  "schemaVersion",
  "id",
  "publisher",
  "version",
  "pluginApiVersion",
  "runtime",
  "permissions",
  "activationEvents",
];
const RUNTIME = [
  "kind",
  "abi",
  "world",
  "entry",
  "componentBytes",
  "componentSha256",
  "imports",
  "exports",
];
const PIN = [
  "appIdentifier",
  "sourceVersion",
  "bundleVersion",
  "sourceCommit",
  "sourceTree",
  "platform",
  "arch",
  "workerSignerId",
  "workerSignerPublicKey",
  "releaseRootPublicKey",
  "installerRootPublicKey",
  "ownerRootPublicKey",
  "stateRootPublicKey",
  "abi1CatalogPublicKey",
  "abi2CatalogPublicKey",
  "ownerConsentPublicKey",
  "expectedPolicySha256",
  "expectedReceiptSha256",
  "expectedCatalogSha256",
  "appIdentitySha256",
  "workerManifestSha256",
  "workerLockSha256",
  "workerBinarySha256",
  "installerSha256",
  "installerInspectorSha256",
  "pluginManifestSha256",
  "pluginComponentSha256",
  "pluginSourceLockSha256",
];
function distinct(values) {
  return values.every(hex) && new Set(values).size === values.length;
}
function digest(buffer, expected, max, what) {
  need(hex(expected) && sha(bounded(buffer, max, what)) === expected, what);
}
function pkgDigest(manifest, component) {
  const h = createHash("sha256").update(
    "GitEverything executable component package v3\0",
  );
  for (const [name, bytes] of [
    ["manifest.json", manifest],
    ["component.wasm", component],
  ]) {
    const nameLen = Buffer.alloc(8),
      dataLen = Buffer.alloc(8);
    nameLen.writeBigUInt64BE(BigInt(Buffer.byteLength(name)));
    dataLen.writeBigUInt64BE(BigInt(bytes.length));
    h.update(nameLen).update(name).update(dataLen).update(bytes);
  }
  return h.digest("hex");
}
// Independent review pins are supplied by maintainer out of band, not inferred
// from any signed record. Their trust is not verified or imported into app.
export function reviewBundle(input, now) {
  const observed = sha(
    bounded(input.installer, 2 * 1024 * 1024 * 1024, "installer bytes"),
  );
  return reviewWithObserved(input, now, observed);
}
function reviewWithObserved(input, now, installerObservedSha256) {
  const p = strictJson(input.pins);
  fields(p, PIN, "review pin fields");
  for (const k of PIN.filter((k) => k.endsWith("Sha256")))
    need(hex(p[k]), "review pin:" + k);
  need(
    distinct([
      p.workerSignerPublicKey,
      p.releaseRootPublicKey,
      p.installerRootPublicKey,
      p.ownerRootPublicKey,
      p.stateRootPublicKey,
      p.abi1CatalogPublicKey,
      p.abi2CatalogPublicKey,
      p.ownerConsentPublicKey,
    ]),
    "independent role keys",
  );
  need(
    label(p.appIdentifier) &&
      stable(p.sourceVersion) &&
      stable(p.bundleVersion) &&
      git(p.sourceCommit) &&
      git(p.sourceTree) &&
      p.sourceCommit.length === p.sourceTree.length &&
      label(p.workerSignerId),
    "review identity",
  );
  need(
    ["linux", "macos", "windows"].includes(p.platform) &&
      ["x86_64", "aarch64"].includes(p.arch) &&
      int(now) &&
      now > 0,
    "review target/time",
  );
  const list = [
    ["policy", p.expectedPolicySha256, MAX_JSON],
    ["receipt", p.expectedReceiptSha256, MAX_JSON],
    ["catalog", p.expectedCatalogSha256, MAX_JSON],
    ["appIdentity", p.appIdentitySha256, MAX_JSON],
    ["workerManifest", p.workerManifestSha256, MAX_JSON],
    ["workerLock", p.workerLockSha256, 4 * 1024 * 1024],
    ["worker", p.workerBinarySha256, MAX_WORKER],
    ["installerInspector", p.installerInspectorSha256, MAX_JSON],
    ["pluginManifest", p.pluginManifestSha256, MAX_JSON],
    ["component", p.pluginComponentSha256, MAX_COMPONENT],
    ["sourceLock", p.pluginSourceLockSha256, MAX_JSON],
  ];
  for (const [k, h, max] of list) digest(input[k], h, max, k);
  // Both entry points actually hash installer bytes. Neither authenticates
  // the OS installer or attests that these bytes were deployed.
  need(installerObservedSha256 === p.installerSha256, "installer bytes digest");
  const r = verified(
    "receipt",
    input.receipt,
    input.receiptSig,
    p.workerSignerPublicKey,
  );
  const policy = verified(
    "policy",
    input.policy,
    input.policySig,
    p.releaseRootPublicKey,
  );
  const c = verified(
    "abi2",
    input.catalog,
    input.catalogSig,
    p.abi2CatalogPublicKey,
  );
  fields(r, RECEIPT, "receipt fields");
  fields(policy, POLICY, "policy fields");
  fields(policy.installed, INST, "policy installed fields");
  fields(c, CAT, "ABI2 catalog fields");
  fields(c.worker, CATW, "ABI2 Worker fields");
  checks(policy.installed, p, INST, "policy installation pin");
  need(
    policy.schemaVersion === 1 &&
      int(policy.sequence) &&
      policy.sequence > 0 &&
      int(policy.notBefore) &&
      policy.notBefore > 0 &&
      int(policy.expires) &&
      policy.expires > policy.notBefore &&
      policy.expires - policy.notBefore <= 86400 &&
      now >= policy.notBefore &&
      now < policy.expires &&
      policy.enabled === true,
    "policy validity",
  );
  checks(
    policy,
    p,
    ["workerSignerId", "workerSignerPublicKey"],
    "policy signer",
  );
  need(
    policy.catalogSignerPublicKey === p.abi1CatalogPublicKey &&
      policy.deploymentReceiptSha256 === sha(input.receipt),
    "policy catalog/receipt",
  );
  const revoked = policy.revokedSignerSha256;
  need(
    Array.isArray(revoked) &&
      revoked.length <= 64 &&
      revoked.every((v, i) => hex(v) && (i === 0 || revoked[i - 1] < v)),
    "revocation list",
  );
  for (const key of [
    p.releaseRootPublicKey,
    p.workerSignerPublicKey,
    p.abi1CatalogPublicKey,
    p.abi2CatalogPublicKey,
  ])
    need(!revoked.includes(sha(Buffer.from(key, "hex"))), "revoked signer");
  need(
    r.schemaVersion === 1 &&
      r.signerId === p.workerSignerId &&
      r.applicationIdentifier === p.appIdentifier,
    "receipt identity",
  );
  checks(
    r,
    p,
    INST.filter((k) => k !== "appIdentifier"),
    "receipt pin",
  );
  const w = strictJson(input.workerManifest);
  fields(w, WORKER, "Worker manifest fields");
  checks(
    w,
    p,
    [
      "appIdentifier",
      "bundleVersion",
      "sourceVersion",
      "workerLockSha256",
      "platform",
      "arch",
    ],
    "Worker manifest identity",
  );
  const workerName =
    "workers/ge-plugin-host-" +
    p.platform +
    "-" +
    p.arch +
    (p.platform === "windows" ? ".exe" : "");
  need(
    w.appManifestSha256 === p.appIdentitySha256 &&
      w.workerVersion === "0.1.0" &&
      w.abi === "1.0.0" &&
      w.requestMagic === "GEWASM1Q" &&
      w.responseMagic === "GEWASM1R" &&
      w.relativePath === workerName &&
      w.bytes === input.worker.length &&
      w.binarySha256 === sha(input.worker),
    "Worker manifest exact bytes/wire",
  );
  need(
    r.workerBinarySha256 === w.binarySha256 && r.workerBytes === w.bytes,
    "receipt Worker bytes",
  );
  checks(
    r,
    w,
    ["workerVersion", "abi", "requestMagic", "responseMagic"],
    "receipt Worker wire",
  );
  const a = strictJson(input.appIdentity);
  fields(a, APP, "app identity fields");
  checks(
    a,
    p,
    [
      "appIdentifier",
      "sourceVersion",
      "bundleVersion",
      "platform",
      "arch",
      "sourceTree",
    ],
    "app identity",
  );
  need(
    a.schemaVersion === 1 &&
      a.channel === "refactor-preview" &&
      p.appIdentifier ===
        "io.github.flowforever.giteverything.refactor-preview" &&
      a.sourceSha === p.sourceCommit &&
      int(a.runNumber) &&
      a.runNumber > 0 &&
      int(a.runAttempt) &&
      a.runAttempt > 0 &&
      APP.filter((k) => k.endsWith("Sha256")).every((k) => hex(a[k])),
    "Preview app identity",
  );
  need(
    c.schemaVersion === 1 &&
      c.purpose === "inactive-authorized-snapshot-abi2" &&
      c.pluginApiVersion === "1.0.0" &&
      c.abi === "2.0.0" &&
      c.world === CORE &&
      c.requiredImport === IMPORT &&
      c.appSourceVersion === p.sourceVersion &&
      c.appBundleVersion === p.bundleVersion &&
      ["github", "npm", "local-directory"].includes(c.sourceKind) &&
      hex(c.sourceLocatorSha256) &&
      hex(c.resolvedMaterialSha256) &&
      stable(c.version) &&
      pluginId(c.id) &&
      c.publisher === c.id.split(".")[0] &&
      c.publisher !== "giteverything",
    "ABI2 catalog identity",
  );
  need(
    c.manifestSha256 === sha(input.pluginManifest) &&
      c.componentSha256 === sha(input.component) &&
      c.sourceLockSha256 === sha(input.sourceLock) &&
      c.packageSha256 === pkgDigest(input.pluginManifest, input.component),
    "ABI2 catalog package",
  );
  const cw = c.worker;
  need(
    cw.abi === "2.0.0" &&
      cw.requestMagic === "GEWASM2Q" &&
      cw.responseMagic === "GEWASM2R" &&
      cw.receiptSha256 === sha(input.receipt) &&
      cw.signerSha256 === sha(Buffer.from(p.workerSignerPublicKey, "hex")) &&
      cw.binarySha256 === w.binarySha256 &&
      cw.appSourceVersion === p.sourceVersion &&
      cw.appBundleVersion === p.bundleVersion,
    "ABI2 Worker binding",
  );
  const m = strictJson(input.pluginManifest);
  fields(m, MAN, "plugin fields");
  fields(m.runtime, RUNTIME, "plugin runtime fields");
  checks(
    m,
    c,
    ["id", "publisher", "version", "pluginApiVersion"],
    "plugin catalog pin",
  );
  const mr = m.runtime;
  need(
    m.schemaVersion === 3 &&
      same(m.permissions, []) &&
      same(m.activationEvents, []) &&
      mr.kind === "wasm-component" &&
      mr.abi === "2.0.0" &&
      mr.world === CORE &&
      mr.entry === "component.wasm" &&
      mr.componentBytes === input.component.length &&
      mr.componentSha256 === sha(input.component) &&
      same(mr.imports, [IMPORT]) &&
      same(mr.exports, ["abi-version", "run"]) &&
      input.component
        .subarray(0, 8)
        .equals(Buffer.from([0, 97, 115, 109, 13, 0, 1, 0])),
    "ABI2 manifest/wire",
  );
  const l = strictJson(input.sourceLock);
  fields(l, LOCK, "source lock fields");
  need(
    l.schemaVersion === 3 &&
      l.pluginId === c.id &&
      l.pluginVersion === c.version,
    "source lock identity",
  );
  checks(
    l,
    c,
    LOCK.filter(
      (k) => !["schemaVersion", "pluginId", "pluginVersion"].includes(k),
    ),
    "source lock pin",
  );
  return {
    kind: "offline-artifact-review-only",
    schemaVersion: 1,
    signedBytesMatched: true,
    activationAuthorized: false,
    installedIdentityAuthenticated: false,
    ownerAttested: false,
    protectedStateVerified: false,
    platformContainmentVerified: false,
    componentTypeValidated: false,
    policySha256: sha(input.policy),
    receiptSha256: sha(input.receipt),
    catalogSha256: sha(input.catalog),
    packageSha256: c.packageSha256,
    workerSha256: w.binarySha256,
    installerSha256: installerObservedSha256,
    sourceCommit: p.sourceCommit,
    sourceTree: p.sourceTree,
    platform: p.platform,
    arch: p.arch,
    reviewPinSha256: sha(input.pins),
  };
}
// Offline CLI reads only fixed names from an explicit review directory. No
// symlink/linked files, shell execution, write, network, keys or settings.
const FILES = {
  pins: ["review-pins.json", MAX_JSON],
  policy: ["release-policy.json", MAX_JSON],
  policySig: ["release-policy.sig", 64],
  receipt: ["deployment-receipt.json", MAX_JSON],
  receiptSig: ["deployment-receipt.sig", 64],
  catalog: ["abi2-catalog.json", MAX_JSON],
  catalogSig: ["abi2-catalog.sig", 64],
  appIdentity: ["app-identity.json", MAX_JSON],
  workerManifest: ["worker-manifest.json", MAX_JSON],
  workerLock: ["worker-Cargo.lock", 4 * 1024 * 1024],
  worker: ["worker.bin", MAX_WORKER],
  installerInspector: ["installer-inspector.json", MAX_JSON],
  pluginManifest: ["manifest.json", MAX_JSON],
  component: ["component.wasm", MAX_COMPONENT],
  sourceLock: ["source-lock.json", MAX_JSON],
};
function openPlain(path, max, consume) {
  const start = lstatSync(path, { bigint: true });
  need(
    start.isFile() &&
      start.nlink === 1n &&
      start.size > 0 &&
      start.size <= BigInt(max),
    "review file type/size",
  );
  // A raced replacement with a FIFO must not block before fstat.
  // Platforms without O_NONBLOCK keep the prior fixed no-follow/identity checks.
  const fd = openSync(
    path,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW || 0) |
      (constants.O_NONBLOCK || 0),
  );
  try {
    const before = fstatSync(fd, { bigint: true });
    const keys = ["dev", "ino", "size", "mtimeNs", "ctimeNs", "nlink", "mode"];
    const equal = (a, b) => keys.every((k) => a[k] === b[k]);
    need(equal(start, before), "review file replaced");
    const out = consume(fd, Number(before.size));
    need(
      equal(before, fstatSync(fd, { bigint: true })) &&
        equal(before, lstatSync(path, { bigint: true })),
      "review file changed",
    );
    return out;
  } finally {
    closeSync(fd);
  }
}
function readExact(fd, len) {
  const out = Buffer.alloc(len);
  let pos = 0;
  while (pos < len) {
    const n = readSync(fd, out, pos, len - pos, null);
    need(n > 0, "short review read");
    pos += n;
  }
  return out;
}
function hashExact(fd, len) {
  const h = createHash("sha256");
  const b = Buffer.alloc(1024 * 1024);
  let total = 0;
  while (total < len) {
    const n = readSync(fd, b, 0, Math.min(b.length, len - total), null);
    need(n > 0, "short installer read");
    h.update(b.subarray(0, n));
    total += n;
  }
  return h.digest("hex");
}
export function reviewDirectory(root, now) {
  const dir = resolve(root);
  need(lstatSync(dir).isDirectory(), "review directory");
  const input = {};
  for (const [k, [name, max]] of Object.entries(FILES))
    input[k] = openPlain(join(dir, name), max, readExact);
  const observed = openPlain(
    join(dir, "installer.bin"),
    2 * 1024 * 1024 * 1024,
    hashExact,
  );
  return reviewWithObserved(input, now, observed);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    need(
      process.argv.length === 3,
      "usage: node worker-offline-review.mjs <review-directory>",
    );
    const result = reviewDirectory(
      process.argv[2],
      Math.floor(Date.now() / 1000),
    );
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  } catch {
    process.stderr.write(
      "Offline review refused: invalid, missing, mismatched, expired or unsigned material. No authority issued.\n",
    );
    process.exitCode = 1;
  }
}
