// Schema 4 capability metadata is separate from ordinary v1/v2 manifests.
// No parser or declaration grants a provider, consumer or Agent any authority.
export const CAPABILITY_MANIFEST_SCHEMA = 4;
export const CAPABILITY_MAX_PAYLOAD_BYTES = 65536;
const MAX_MANIFEST_BYTES = 128 * 1024;
const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const DOMAIN = "giteverything.capability-contract.v1\u0000";
const enc = new TextEncoder();
const bytes = (value) => enc.encode(value).length;
const reserved = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/;
const segment = (s) =>
  typeof s === "string" &&
  s.trim() === s &&
  /^[a-z0-9][a-z0-9-]{0,62}$/.test(s) &&
  !reserved.test(s);
const pluginId = (s) =>
  typeof s === "string" &&
  s.split(".").length === 2 &&
  s.split(".").every(segment);
const operationName = (s) =>
  typeof s === "string" &&
  s.trim() === s &&
  s.length <= 40 &&
  /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(s);
export const validCapabilityId = (s) =>
  typeof s === "string" &&
  s.split(".").length === 2 &&
  segment(s.split(".")[0]) &&
  operationName(s.split(".")[1]);
const keyName = (s) =>
  s.trim() === s &&
  /^[a-z][a-zA-Z0-9_]{0,63}$/.test(s) &&
  !["constructor", "prototype", "__proto__"].includes(s);
const own = (v, k) => Object.hasOwn(v, k);
const pureObject = (v) => {
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(v))
  )
    return false;
  const keys = Reflect.ownKeys(v);
  if (keys.length > 64) return false;
  return keys.every(
    (k) =>
      typeof k === "string" &&
      Object.getOwnPropertyDescriptor(v, k)?.enumerable &&
      own(Object.getOwnPropertyDescriptor(v, k), "value"),
  );
};
const denseArray = (v) =>
  Array.isArray(v) &&
  v.length <= 64 &&
  Object.getPrototypeOf(v) === Array.prototype &&
  Reflect.ownKeys(v).length === v.length + 1 &&
  Array.from({ length: v.length }, (_, i) =>
    Object.getOwnPropertyDescriptor(v, String(i)),
  ).every((d) => d?.enumerable && own(d, "value"));
const exact = (v, required, optional = []) =>
  pureObject(v) &&
  required.every((k) => own(v, k)) &&
  Object.keys(v).every((k) => required.includes(k) || optional.includes(k));
const boundedInt = (v, min, max) =>
  Number.isSafeInteger(v) && v >= min && v <= max;
function version(s) {
  if (
    typeof s !== "string" ||
    s.trim() !== s ||
    s.length > 64 ||
    !/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(s)
  )
    return null;
  const p = s.split(".").map(Number);
  return p.every((n) => boundedInt(n, 0, 0xffffffff)) ? p : null;
}
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
function versionRange(s) {
  if (typeof s !== "string" || s.length > 64) return null;
  if (!s.startsWith("^")) {
    const v = version(s);
    return v ? [v, null] : null;
  }
  const lo = version(s.slice(1));
  if (!lo) return null;
  const hi = lo[0]
    ? [lo[0] + 1, 0, 0]
    : lo[1]
      ? [0, lo[1] + 1, 0]
      : [0, 0, lo[2] + 1];
  return hi.every((n) => boundedInt(n, 0, 0xffffffff)) ? [lo, hi] : null;
}
export function capabilityVersionMatches(current, range) {
  const v = version(current),
    r = versionRange(range);
  return (
    !!v &&
    !!r &&
    (r[1] ? cmp(v, r[0]) >= 0 && cmp(v, r[1]) < 0 : cmp(v, r[0]) === 0)
  );
}
export function validCapabilityPayloadSchema(s, depth = 1) {
  if (depth > 4 || !pureObject(s)) return false;
  switch (s.type) {
    case "null":
    case "boolean":
      return exact(s, ["type"]);
    case "integer":
      return (
        exact(s, ["type", "minimum", "maximum"]) &&
        boundedInt(s.minimum, -MAX_SAFE, MAX_SAFE) &&
        boundedInt(s.maximum, s.minimum, MAX_SAFE)
      );
    case "string":
      return (
        exact(s, ["type", "maxBytes"]) &&
        boundedInt(s.maxBytes, 0, CAPABILITY_MAX_PAYLOAD_BYTES)
      );
    case "array":
      return (
        exact(s, ["type", "items", "maxItems"]) &&
        boundedInt(s.maxItems, 0, 64) &&
        validCapabilityPayloadSchema(s.items, depth + 1)
      );
    case "object":
      return (
        exact(s, ["type", "properties", "required"]) &&
        pureObject(s.properties) &&
        Object.keys(s.properties).length <= 16 &&
        denseArray(s.required) &&
        s.required.length <= 16 &&
        new Set(s.required).size === s.required.length &&
        s.required.every(
          (k) => typeof k === "string" && own(s.properties, k),
        ) &&
        Object.entries(s.properties).every(
          ([k, v]) => keyName(k) && validCapabilityPayloadSchema(v, depth + 1),
        )
      );
    default:
      return false;
  }
}
function validValue(s, v, depth) {
  if (depth > 4) return false;
  switch (s.type) {
    case "null":
      return v === null;
    case "boolean":
      return typeof v === "boolean";
    case "integer":
      return boundedInt(v, s.minimum, s.maximum);
    case "string":
      return (
        typeof v === "string" && v.isWellFormed() && bytes(v) <= s.maxBytes
      );
    case "array":
      return (
        denseArray(v) &&
        v.length <= s.maxItems &&
        v.every((x) => validValue(s.items, x, depth + 1))
      );
    case "object":
      return (
        pureObject(v) &&
        s.required.every((k) => own(v, k)) &&
        Object.entries(v).every(
          ([k, x]) =>
            own(s.properties, k) && validValue(s.properties[k], x, depth + 1),
        )
      );
    default:
      return false;
  }
}
export function validateCapabilityPayload(
  schema,
  value,
  maxBytes = CAPABILITY_MAX_PAYLOAD_BYTES,
) {
  if (
    !boundedInt(maxBytes, 1, CAPABILITY_MAX_PAYLOAD_BYTES) ||
    !validCapabilityPayloadSchema(schema) ||
    !validValue(schema, value, 1)
  )
    return false;
  // JSON serialization follows strict closed plain values, without getters,
  // symbols, custom prototypes, holes or toJSON hooks.
  return bytes(JSON.stringify(value)) <= maxBytes;
}
const operationKind = (k) => k === "request" || k === "event";
export function validCapabilityOperation(o) {
  return (
    exact(o, [
      "name",
      "kind",
      "request",
      "response",
      "maxRequestBytes",
      "maxResponseBytes",
      "timeoutMs",
    ]) &&
    operationName(o.name) &&
    operationKind(o.kind) &&
    validCapabilityPayloadSchema(o.request) &&
    validCapabilityPayloadSchema(o.response) &&
    boundedInt(o.maxRequestBytes, 1, CAPABILITY_MAX_PAYLOAD_BYTES) &&
    boundedInt(o.maxResponseBytes, 1, CAPABILITY_MAX_PAYLOAD_BYTES) &&
    boundedInt(o.timeoutMs, 1, 10000)
  );
}
function uniqueOperations(ops, valid) {
  return (
    denseArray(ops) &&
    ops.length >= 1 &&
    ops.length <= 16 &&
    ops.every(valid) &&
    new Set(ops.map((o) => o.name)).size === ops.length
  );
}
function normalizeSchema(s) {
  if (s.type === "array") return { ...s, items: normalizeSchema(s.items) };
  if (s.type === "object")
    return {
      ...s,
      properties: Object.fromEntries(
        Object.entries(s.properties).map(([k, v]) => [k, normalizeSchema(v)]),
      ),
      required: [...s.required].sort(),
    };
  return { ...s };
}
function canonical(v) {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (pureObject(v))
    return (
      "{" +
      Object.keys(v)
        .sort()
        .map((k) => JSON.stringify(k) + ":" + canonical(v[k]))
        .join(",") +
      "}"
    );
  return JSON.stringify(v);
}
export async function capabilityContractDigest(p) {
  if (
    !exact(p, ["capabilityId", "version", "operations"], ["schemaDigest"]) ||
    !validCapabilityId(p.capabilityId) ||
    !version(p.version) ||
    !uniqueOperations(p.operations, validCapabilityOperation)
  )
    throw new TypeError("Invalid capability contract.");
  const operations = p.operations
    .map((o) => ({
      ...o,
      request: normalizeSchema(o.request),
      response: normalizeSchema(o.response),
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const body = canonical({
    capabilityId: p.capabilityId,
    version: p.version,
    operations,
  });
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    enc.encode(DOMAIN + body),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
export async function validateCapabilityDeclarations(provides, consumes) {
  if (
    !denseArray(provides) ||
    !denseArray(consumes) ||
    provides.length > 16 ||
    consumes.length > 16 ||
    !(provides.length || consumes.length)
  )
    return false;
  const seenP = new Set(),
    seenC = new Set();
  for (const p of provides) {
    if (
      !exact(p, ["capabilityId", "version", "schemaDigest", "operations"]) ||
      !validCapabilityId(p.capabilityId) ||
      !version(p.version) ||
      seenP.has(p.capabilityId) ||
      typeof p.schemaDigest !== "string" ||
      p.schemaDigest.length !== 64 ||
      !/^[a-f0-9]{64}$/.test(p.schemaDigest) ||
      !uniqueOperations(p.operations, validCapabilityOperation) ||
      (await capabilityContractDigest(p)) !== p.schemaDigest
    )
      return false;
    seenP.add(p.capabilityId);
  }
  for (const c of consumes) {
    if (
      !exact(c, ["capabilityId", "versionRange", "optional", "operations"]) ||
      !validCapabilityId(c.capabilityId) ||
      !versionRange(c.versionRange) ||
      typeof c.optional !== "boolean" ||
      seenP.has(c.capabilityId) ||
      seenC.has(c.capabilityId) ||
      !uniqueOperations(
        c.operations,
        (o) =>
          exact(o, ["name", "kind"]) &&
          operationName(o.name) &&
          operationKind(o.kind),
      )
    )
      return false;
    seenC.add(c.capabilityId);
  }
  return true;
}
// Duplicate keys are rejected in raw text, including dynamic schema property
// maps. JSON.parse alone would silently discard conflicting declarations.
function assertUniqueKeys(source) {
  let i = 0;
  const ws = () => {
    while (/[ \t\r\n]/.test(source[i] ?? "")) i++;
  };
  function string() {
    const start = i++;
    while (i < source.length) {
      if (source[i] === "\\") i += 2;
      else if (source[i++] === '"') return JSON.parse(source.slice(start, i));
    }
    throw new Error("invalid-json");
  }
  function value(depth) {
    if (depth > 32) throw new Error("nesting-limit");
    ws();
    if (source[i] === '"') {
      string();
      return;
    }
    if (source[i] === "{" || source[i] === "[") {
      const object = source[i++] === "{",
        close = object ? "}" : "]",
        keys = new Set();
      ws();
      if (source[i] === close) {
        i++;
        return;
      }
      while (i < source.length) {
        ws();
        if (object) {
          if (source[i] !== '"') throw new Error("invalid-json");
          const k = string();
          if (keys.has(k)) throw new Error("duplicate-key");
          keys.add(k);
          ws();
          if (source[i++] !== ":") throw new Error("invalid-json");
        }
        value(depth + 1);
        ws();
        const c = source[i++];
        if (c === close) return;
        if (c !== ",") throw new Error("invalid-json");
      }
      throw new Error("invalid-json");
    }
    const m =
      /^(?:true|false|null|-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)/.exec(
        source.slice(i),
      );
    if (!m) throw new Error("invalid-json");
    i += m[0].length;
  }
  value(0);
  ws();
  if (i !== source.length) throw new Error("invalid-json");
}
export async function validateCapabilityManifestText(source, options) {
  const reject = (code) => ({ ok: false, issues: [{ path: "$", code }] });
  if (
    typeof source !== "string" ||
    !source.isWellFormed() ||
    bytes(source) > MAX_MANIFEST_BYTES
  )
    return reject("manifest-size");
  let m;
  try {
    assertUniqueKeys(source);
    m = JSON.parse(source);
  } catch (error) {
    return reject(
      ["duplicate-key", "nesting-limit"].includes(error?.message)
        ? error.message
        : "invalid-json",
    );
  }
  if (
    !exact(
      m,
      [
        "schemaVersion",
        "id",
        "displayName",
        "publisher",
        "version",
        "engines",
        "runtime",
        "activationEvents",
        "permissions",
        "contributes",
      ],
      ["provides", "consumes"],
    ) ||
    m.schemaVersion !== CAPABILITY_MANIFEST_SCHEMA ||
    !pluginId(m.id) ||
    m.id.split(".")[0] !== m.publisher ||
    m.publisher === "giteverything" ||
    typeof m.displayName !== "string" ||
    !m.displayName.isWellFormed() ||
    !m.displayName.trim() ||
    bytes(m.displayName) > 120 ||
    /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(m.displayName) ||
    !version(m.version) ||
    !exact(m.engines, ["gitEverything", "pluginApi"]) ||
    !versionRange(m.engines.gitEverything) ||
    !capabilityVersionMatches("1.0.0", m.engines.pluginApi) ||
    !exact(m.runtime, ["kind"]) ||
    m.runtime.kind !== "capability-descriptor" ||
    !denseArray(m.activationEvents) ||
    m.activationEvents.length ||
    !denseArray(m.permissions) ||
    m.permissions.length ||
    !exact(m.contributes, []) ||
    !(await validateCapabilityDeclarations(
      own(m, "provides") ? m.provides : [],
      own(m, "consumes") ? m.consumes : [],
    ))
  )
    return reject("invalid-capability-descriptor");
  const host =
    typeof options?.appVersion === "string"
      ? options.appVersion.split(/[-+]/)[0]
      : "";
  if (!capabilityVersionMatches(host, m.engines.gitEverything))
    return reject("incompatible-engine");
  return { ok: true, manifest: m, enableEligible: false };
}
