// The adapter is supplied by the trusted host. No default IPC bridge,
// provider loading, permission issuance, or direct plugin-to-plugin call.
import {
  capabilityVersionMatches,
  validateCapabilityPayload,
  validCapabilityId,
  validCapabilityOperation,
} from "../plugin-api/capability-manifest.mjs";

const plain = (v) =>
  v !== null &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(v));
const exact = (v, keys) =>
  plain(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k)) &&
  Reflect.ownKeys(v).every(
    (k) =>
      typeof k === "string" &&
      Object.getOwnPropertyDescriptor(v, k)?.enumerable &&
      Object.hasOwn(Object.getOwnPropertyDescriptor(v, k), "value"),
  );
const token = (v) =>
  typeof v === "string" &&
  v.length >= 1 &&
  v.length <= 128 &&
  /^[A-Za-z0-9_-]+$/.test(v) &&
  v.trim() === v;
const risk = (v) => ["read", "write", "destructive"].includes(v);
const reason = (v) =>
  ["missing", "version-mismatch", "inactive", "denied", "ambiguous"].includes(
    v,
  );
const copy = (v) => JSON.parse(JSON.stringify(v));
function assert(value, message) {
  if (!value) throw new Error(message);
}
function validReference(o) {
  return (
    exact(o, ["name", "kind"]) &&
    typeof o.name === "string" &&
    o.name.length <= 40 &&
    o.name.trim() === o.name &&
    /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(o.name) &&
    (o.kind === "request" || o.kind === "event")
  );
}
function validRequirement(c) {
  return (
    exact(c, ["capabilityId", "versionRange", "optional", "operations"]) &&
    validCapabilityId(c.capabilityId) &&
    typeof c.versionRange === "string" &&
    capabilityVersionMatches(
      c.versionRange.replace(/^\^/, ""),
      c.versionRange,
    ) &&
    typeof c.optional === "boolean" &&
    Array.isArray(c.operations) &&
    c.operations.length >= 1 &&
    c.operations.length <= 16 &&
    c.operations.every(validReference) &&
    new Set(c.operations.map((o) => o.name)).size === c.operations.length
  );
}
function validCatalogOperation(o) {
  return (
    exact(o, ["operation", "risk"]) &&
    validCapabilityOperation(o.operation) &&
    risk(o.risk)
  );
}
function validCatalogOps(ops) {
  return (
    Array.isArray(ops) &&
    ops.length >= 1 &&
    ops.length <= 16 &&
    ops.every(validCatalogOperation) &&
    new Set(ops.map((o) => o.operation.name)).size === ops.length
  );
}

/**
 * Both plugin and native Agent adapters can use this data-level client. The
 * transport must already be bound by the native host to the authenticated
 * principal, current owner/context, exact contract catalog and permissions.
 * The caller cannot provide a principal, provider ID, role, approval or grant.
 */
export function createCapabilityClient(transport, consumes) {
  assert(
    transport &&
      typeof transport.discover === "function" &&
      typeof transport.invoke === "function" &&
      typeof transport.subscribe === "function",
    "Capability host transport is unavailable.",
  );
  assert(
    Array.isArray(consumes) &&
      consumes.length <= 16 &&
      consumes.every(validRequirement) &&
      new Set(consumes.map((c) => c.capabilityId)).size === consumes.length,
    "Invalid declared capability requirements.",
  );
  const declarations = new Map(consumes.map((c) => [c.capabilityId, copy(c)]));
  const references = new WeakMap();
  function opFor(reference, name, kind) {
    const state = references.get(reference);
    assert(state, "Unknown capability reference.");
    const wanted = state.requirement.operations.find(
      (o) => o.name === name && o.kind === kind,
    );
    const actual = state.operations.find(
      (o) => o.operation.name === name && o.operation.kind === kind,
    );
    assert(wanted && actual, "Operation is outside the declared capability.");
    return { state, actual: actual.operation };
  }
  async function discover(capabilityId, versionRange) {
    const requirement = declarations.get(capabilityId);
    assert(
      requirement && requirement.versionRange === versionRange,
      "Capability discovery must match the declared requirement.",
    );
    const response = await transport.discover({ capabilityId, versionRange });
    if (
      exact(response, ["status", "reason"]) &&
      response.status === "unavailable" &&
      reason(response.reason)
    ) {
      // Both optional and required results stay explicit; never choose a
      // different provider/version or activate one on the caller's behalf.
      return Object.freeze({
        status: "unavailable",
        reason: response.reason,
        optional: requirement.optional,
      });
    }
    assert(
      exact(response, [
        "status",
        "handle",
        "capabilityId",
        "version",
        "operations",
      ]) &&
        response.status === "available" &&
        token(response.handle) &&
        response.capabilityId === capabilityId &&
        capabilityVersionMatches(response.version, versionRange) &&
        validCatalogOps(response.operations),
      "Malformed capability discovery receipt.",
    );
    const operations = copy(response.operations);
    assert(
      requirement.operations.every((o) =>
        operations.some(
          (p) => p.operation.name === o.name && p.operation.kind === o.kind,
        ),
      ),
      "Host capability lacks a declared operation.",
    );
    const selected = operations.filter((p) =>
      requirement.operations.some(
        (o) => o.name === p.operation.name && o.kind === p.operation.kind,
      ),
    );
    const reference = Object.freeze({
      capabilityId,
      version: response.version,
      operations: Object.freeze(
        selected.map((p) =>
          Object.freeze({
            name: p.operation.name,
            kind: p.operation.kind,
            risk: p.risk,
          }),
        ),
      ),
    });
    references.set(reference, {
      handle: response.handle,
      requirement,
      operations: selected,
    });
    return Object.freeze({ status: "available", reference });
  }
  async function invoke(reference, operation, payload) {
    const { state, actual } = opFor(reference, operation, "request");
    assert(
      validateCapabilityPayload(
        actual.request,
        payload,
        actual.maxRequestBytes,
      ),
      "Invalid bounded capability request.",
    );
    const response = await transport.invoke({
      handle: state.handle,
      operation,
      payload: copy(payload),
    });
    assert(
      exact(response, ["value"]) &&
        validateCapabilityPayload(
          actual.response,
          response.value,
          actual.maxResponseBytes,
        ),
      "Invalid bounded capability response.",
    );
    return copy(response.value);
  }
  async function subscribe(reference, operation, filter, onEvent) {
    const { state, actual } = opFor(reference, operation, "event");
    assert(
      typeof onEvent === "function" &&
        validateCapabilityPayload(
          actual.request,
          filter,
          actual.maxRequestBytes,
        ),
      "Invalid bounded capability event filter.",
    );
    let registration = null,
      closed = false,
      invalid = false,
      sequence = 0;
    async function close() {
      if (closed) return;
      closed = true;
      if (registration) await registration.unsubscribe();
    }
    const fail = () => {
      invalid = true;
      if (registration) void close().catch(() => {});
    };
    const accept = (event) => {
      if (closed || invalid) return;
      // Native transport must not emit before the acknowledgement. A stale,
      // foreign, skipped, replayed or malformed frame is never delivered.
      if (
        !registration ||
        !exact(event, ["subscriptionId", "sequence", "value"]) ||
        event.subscriptionId !== registration.subscriptionId ||
        !Number.isSafeInteger(event.sequence) ||
        event.sequence !== sequence + 1 ||
        !validateCapabilityPayload(
          actual.response,
          event.value,
          actual.maxResponseBytes,
        )
      ) {
        fail();
        return;
      }
      sequence = event.sequence;
      try {
        onEvent(copy(event.value));
      } catch {
        fail();
      }
    };
    const result = await transport.subscribe(
      { handle: state.handle, operation, filter: copy(filter) },
      accept,
    );
    if (
      !exact(result, ["subscriptionId", "unsubscribe"]) ||
      !token(result.subscriptionId) ||
      typeof result.unsubscribe !== "function"
    ) {
      // A malformed handle cannot be turned into an unsubscribe command.
      closed = true;
      throw new Error("Malformed capability subscription receipt.");
    }
    registration = result;
    if (invalid) {
      await close();
      throw new Error(
        "Capability event arrived before valid subscription acknowledgement.",
      );
    }
    return Object.freeze({ unsubscribe: close });
  }
  return Object.freeze({ discover, invoke, subscribe });
}
function toolSchema(s) {
  switch (s.type) {
    case "null":
    case "boolean":
      return { type: s.type };
    case "integer":
      return { type: "integer", minimum: s.minimum, maximum: s.maximum };
    case "string":
      return {
        type: "string",
        maxLength: s.maxBytes,
        "x-giteverything-maxBytes": s.maxBytes,
      };
    case "array":
      return {
        type: "array",
        maxItems: s.maxItems,
        items: toolSchema(s.items),
      };
    case "object":
      return {
        type: "object",
        properties: Object.fromEntries(
          Object.entries(s.properties).map(([k, v]) => [k, toolSchema(v)]),
        ),
        required: [...s.required].sort(),
        additionalProperties: false,
      };
    default:
      throw new Error("Unsupported capability payload schema.");
  }
}
/**
 * Pure projection of a host-filtered catalog to MCP/Harness-friendly metadata.
 * It creates no tools, permission, executor or Agent session. Only the native
 * authenticated Agent adapter may expose/execute these metadata entries for
 * its exact account/session/context and current permission/approval.
 */
export function projectCapabilityToolCatalog(entries) {
  assert(
    Array.isArray(entries) && entries.length <= 256,
    "Invalid bounded capability tool catalog.",
  );
  const names = new Set(),
    tools = [],
    events = [];
  for (const entry of entries) {
    assert(
      exact(entry, ["capabilityId", "version", "operation", "risk"]) &&
        validCapabilityId(entry.capabilityId) &&
        capabilityVersionMatches(entry.version, entry.version) &&
        validCapabilityOperation(entry.operation) &&
        risk(entry.risk),
      "Invalid host catalog entry.",
    );
    const op = entry.operation,
      name = entry.capabilityId + "." + op.name;
    assert(
      !names.has(name),
      "Ambiguous capability operation; native provider binding required.",
    );
    names.add(name);
    const metadata = {
      name,
      capabilityId: entry.capabilityId,
      version: entry.version,
      operation: op.name,
      risk: entry.risk,
      inputSchema: {
        type: "object",
        properties: { payload: toolSchema(op.request) },
        required: ["payload"],
        additionalProperties: false,
      },
      outputSchema: {
        type: "object",
        properties: { value: toolSchema(op.response) },
        required: ["value"],
        additionalProperties: false,
      },
      maxRequestBytes: op.maxRequestBytes,
      maxResponseBytes: op.maxResponseBytes,
      timeoutMs: op.timeoutMs,
    };
    if (op.kind === "request") {
      tools.push({
        ...metadata,
        description: "Platform capability " + name,
        annotations: {
          readOnlyHint: entry.risk === "read",
          destructiveHint: entry.risk === "destructive",
        },
      });
    } else events.push(metadata);
  }
  const compare = (a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  return { tools: tools.sort(compare), events: events.sort(compare) };
}
