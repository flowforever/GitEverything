/** Offline schema5 validator/typed request encoder. No installation, permission,
 * native invocation, runtime authority or transport is constructed here. */
import { createHash } from "node:crypto";
import {
  capabilityContractDigest,
  capabilityVersionMatches,
  validateCapabilityDeclarations,
  validCapabilityId,
} from "../plugin-api/capability-manifest.mjs";
import { assertUniqueKeys } from "./index.mjs";

export const USER_MODE_WORLD = "giteverything:extension/user-mode-host@1.0.0";
export const USER_MODE_IMPORT = "giteverything:extension/host-operations@1.0.0";
export const USER_MODE_ABI = "user-mode-host-v1";
export const USER_MODE_PERMISSIONS = Object.freeze({
  "snapshot.read": "selected-immutable-files",
  "diff.read": "selected-immutable-comparison",
  "storage.own": "own-install-provenance",
  "platform.capability": "approved-platform-contracts",
});
/** Exact compiled read-only Core contract metadata for declarations. This
 * returns fresh descriptors, never current availability or an approval. */
export async function listUserModeCoreContracts() {
  const string = (maxBytes) => ({ type: "string", maxBytes });
  const integer = (minimum, maximum) => ({ type: "integer", minimum, maximum });
  const object = (properties) => ({
    type: "object",
    properties,
    required: Object.keys(properties),
  });
  const array = (items, maxItems) => ({ type: "array", items, maxItems });
  const nil = { type: "null" };
  const op = (
    name,
    kind,
    request,
    response,
    maxRequestBytes,
    maxResponseBytes,
    timeoutMs,
  ) => ({
    name,
    kind,
    request,
    response,
    maxRequestBytes,
    maxResponseBytes,
    timeoutMs,
  });
  const context = object({
    repository: string(128),
    worktree: string(128),
    base: string(64),
    head: string(64),
    generation: string(20),
  });
  const status = object({
    revision: string(64),
    staged: integer(0, 4096),
    unstaged: integer(0, 4096),
    untracked: integer(0, 4096),
    conflicted: integer(0, 4096),
  });
  const history = array(
    object({
      revision: string(64),
      parents: array(string(64), 16),
      committerTime: integer(0, 253402300799),
      subject: string(256),
      subjectTruncated: { type: "boolean" },
    }),
    8,
  );
  const rows = [
    [
      "giteverything.repo-context",
      [op("read-context", "request", nil, context, 16, 1024, 5000)],
    ],
    [
      "giteverything.worktree-status",
      [
        op("read-status", "request", nil, status, 16, 1024, 5000),
        op("status-changed", "event", nil, status, 16, 1024, 10000),
      ],
    ],
    [
      "giteverything.commit-history",
      [
        op(
          "read-first-parent-history",
          "request",
          object({ limit: integer(1, 8) }),
          history,
          64,
          32768,
          8000,
        ),
      ],
    ],
    [
      "giteverything.review-note",
      [
        op(
          "read-note",
          "request",
          nil,
          object({ present: { type: "boolean" }, body: string(4096) }),
          16,
          8192,
          5000,
        ),
        op(
          "propose-create",
          "request",
          object({ body: string(4096) }),
          object({ proposed: { type: "boolean" } }),
          8192,
          128,
          5000,
        ),
      ],
    ],
  ];
  return Promise.all(
    rows.map(async ([capabilityId, operations]) => {
      const service = {
        capabilityId,
        version: "1.0.0",
        schemaDigest: "0".repeat(64),
        operations,
      };
      service.schemaDigest = await capabilityContractDigest(service);
      return service;
    }),
  );
}
const enc = new TextEncoder();
const bytes = (s) => enc.encode(s).length;
const reserved = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/;
const segment = (s) =>
  typeof s === "string" &&
  /^[a-z0-9][a-z0-9-]{0,62}$/.test(s) &&
  !reserved.test(s) &&
  s.trim() === s;
const own = (value, k) => Object.hasOwn(value, k);
const exact = (v, required, optional = []) =>
  v !== null &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  required.every((k) => own(v, k)) &&
  Object.keys(v).every((k) => required.includes(k) || optional.includes(k));
const sha = (b) => createHash("sha256").update(b).digest("hex");
const text = (s, max) =>
  typeof s === "string" &&
  s.isWellFormed() &&
  s.trim().length > 0 &&
  bytes(s) <= max &&
  !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufeff\u061c\u200e\u200f]/u.test(
    s,
  );
const actionId = (value) =>
  typeof value === "string" &&
  value.length <= 40 &&
  /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(value);
const surfaces = new Set([
  "form",
  "palette",
  "repo",
  "mr",
  "myWork",
  "settings",
  "contextMenu",
]);
const shortcut = (value) =>
  typeof value === "string" && /^alt\+[1-9]$/.test(value);
const unique = (items) => new Set(items).size === items.length;
const boundedInteger = (value, min, max) =>
  Number.isSafeInteger(value) && value >= min && value <= max;
const paragraph = (value, max) =>
  typeof value === "string" &&
  value.isWellFormed() &&
  value.trim().length > 0 &&
  bytes(value) <= max &&
  !/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufeff\u061c\u200e\u200f]/u.test(
    value,
  );
function validField(field) {
  if (!field || !actionId(field.id) || !text(field.label, 80)) return false;
  const base = ["id", "label", "kind"];
  switch (field.kind) {
    case "text":
      return (
        exact(field, [...base, "maxBytes"]) &&
        boundedInteger(field.maxBytes, 1, 256)
      );
    case "textarea":
      return (
        exact(field, [...base, "maxBytes"]) &&
        boundedInteger(field.maxBytes, 1, 1024)
      );
    case "boolean":
      return exact(field, base);
    case "integer":
      return (
        exact(field, [...base, "minimum", "maximum"]) &&
        boundedInteger(field.minimum, -1000000, 1000000) &&
        boundedInteger(field.maximum, field.minimum, 1000000)
      );
    case "choice":
      return (
        exact(field, [...base, "options"]) &&
        Array.isArray(field.options) &&
        field.options.length >= 2 &&
        field.options.length <= 8 &&
        unique(field.options) &&
        field.options.every((v) => text(v, 64))
      );
    default:
      return false;
  }
}
export function validateUserModeActionDeclarations(actions) {
  if (!Array.isArray(actions) || actions.length > 8) return false;
  const ids = new Set(),
    shortcuts = new Set();
  for (const action of actions) {
    if (
      !exact(action, ["id", "title", "surfaces", "fields"], ["shortcut"]) ||
      !actionId(action.id) ||
      ids.has(action.id) ||
      !text(action.title, 80) ||
      !Array.isArray(action.surfaces) ||
      action.surfaces.length < 1 ||
      !unique(action.surfaces) ||
      !action.surfaces.every((v) => surfaces.has(v)) ||
      !Array.isArray(action.fields) ||
      action.fields.length > 8 ||
      action.fields.some((f) => !validField(f)) ||
      !unique(action.fields.map((f) => f.id)) ||
      (action.fields.length > 0 && !action.surfaces.includes("form"))
    )
      return false;
    if (own(action, "shortcut")) {
      if (
        !shortcut(action.shortcut) ||
        !action.surfaces.includes("form") ||
        shortcuts.has(action.shortcut)
      )
        return false;
      shortcuts.add(action.shortcut);
    }
    ids.add(action.id);
  }
  return true;
}
function fieldAccepts(field, value) {
  switch (field.kind) {
    case "text":
      return text(value, field.maxBytes);
    case "textarea":
      return paragraph(value, field.maxBytes);
    case "boolean":
      return typeof value === "boolean";
    case "integer":
      return boundedInteger(value, field.minimum, field.maximum);
    case "choice":
      return field.options.includes(value);
    default:
      return false;
  }
}
const revisionValid = (value) =>
  typeof value === "string" && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
function parseExactBytes(raw, max) {
  if (!(raw instanceof Uint8Array) || !raw.byteLength || raw.byteLength > max)
    return null;
  try {
    const input = new TextDecoder("utf-8", { fatal: true }).decode(raw);
    assertUniqueKeys(input);
    return JSON.parse(input);
  } catch {
    return null;
  }
}
/** Decode only the action-only Host context returned by an approved invocation.
 * No authority is issued; the Host independently validates action and context. */
export function decodeUserModeActionContext(raw, action) {
  if (!validateUserModeActionDeclarations([action])) return null;
  const v = parseExactBytes(raw, 8192);
  if (
    !exact(v, ["actionId", "revision", "input"]) ||
    v.actionId !== action.id ||
    !revisionValid(v.revision) ||
    !exact(
      v.input,
      action.fields.map((f) => f.id),
    ) ||
    !action.fields.every((f) => fieldAccepts(f, v.input[f.id])) ||
    bytes(canonicalValue(v.input)) > 4096
  )
    return null;
  return v;
}
/** Encode the bounded read-only action result. The native host rechecks the
 * exact action/revision, current owner and consent before rendering it. */
export function encodeUserModeActionResult(action, revision, view) {
  const bad = () => {
    throw new Error("invalid user-mode action result");
  };
  if (
    !validateUserModeActionDeclarations([action]) ||
    !revisionValid(revision) ||
    !exact(view, ["title", "summary", "tone", "rows"], ["table"]) ||
    !text(view.title, 80) ||
    !text(view.summary, 512) ||
    !["info", "success", "warning"].includes(view.tone) ||
    !Array.isArray(view.rows) ||
    view.rows.length > 8 ||
    view.rows.some(
      (row) =>
        !exact(row, ["label", "value"]) ||
        !text(row.label, 80) ||
        !text(row.value, 512),
    )
  )
    bad();
  if (own(view, "table")) {
    const table = view.table;
    if (
      !exact(table, ["columns", "rows"]) ||
      !Array.isArray(table.columns) ||
      table.columns.length < 1 ||
      table.columns.length > 8 ||
      !table.columns.every(
        (c) => exact(c, ["id", "title"]) && actionId(c.id) && text(c.title, 80),
      ) ||
      !unique(table.columns.map((c) => c.id)) ||
      !Array.isArray(table.rows) ||
      table.rows.length > 64 ||
      !table.rows.every(
        (row) =>
          exact(row, ["id", "cells"]) &&
          actionId(row.id) &&
          Array.isArray(row.cells) &&
          row.cells.length === table.columns.length &&
          row.cells.every((cell) => cell === "" || text(cell, 256)),
      ) ||
      !unique(table.rows.map((row) => row.id))
    )
      bad();
  }
  const value = { schemaVersion: 1, actionId: action.id, revision, ...view };
  const raw = enc.encode(canonicalValue(value));
  if (raw.byteLength > 8192) bad();
  return raw;
}
function packageDigest(source, component) {
  let d = createHash("sha256");
  d.update("GitEverything user-mode executable package v1\0");
  for (const [name, material] of [
    ["manifest.json", source],
    ["component.wasm", component],
  ]) {
    const length = Buffer.alloc(8);
    length.writeBigUInt64BE(BigInt(bytes(name)));
    d.update(length);
    d.update(name);
    const size = Buffer.alloc(8);
    size.writeBigUInt64BE(BigInt(material.byteLength));
    d.update(size);
    d.update(material);
  }
  return d.digest("hex");
}
export async function validateUserModeHostManifest(source, component) {
  const fail = (code) => ({ ok: false, issues: [{ path: "$", code }] });
  if (
    typeof source !== "string" ||
    !source.isWellFormed() ||
    bytes(source) > 16 * 1024 ||
    !(component instanceof Uint8Array) ||
    component.byteLength > 1048576 ||
    component.byteLength < 8 ||
    !Buffer.from(component.subarray(0, 8)).equals(
      Buffer.from([0, 97, 115, 109, 13, 0, 1, 0]),
    )
  )
    return fail("invalid-material");
  let m;
  try {
    assertUniqueKeys(source);
    m = JSON.parse(source);
  } catch {
    return fail("invalid-json");
  }
  if (
    !exact(
      m,
      [
        "schemaVersion",
        "id",
        "publisher",
        "displayName",
        "version",
        "pluginApiVersion",
        "runtime",
        "permissions",
        "activationEvents",
      ],
      ["provides", "consumes", "actions"],
    ) ||
    m.schemaVersion !== 5 ||
    typeof m.id !== "string" ||
    m.id.split(".").length !== 2 ||
    !m.id.split(".").every(segment) ||
    m.id.split(".")[0] !== m.publisher ||
    m.publisher === "giteverything" ||
    !text(m.displayName, 120) ||
    !capabilityVersionMatches(m.version, m.version) ||
    m.pluginApiVersion !== "1.0.0" ||
    !Array.isArray(m.activationEvents) ||
    m.activationEvents.length
  )
    return fail("invalid-identity");
  const r = m.runtime,
    digest = sha(component);
  if (
    !exact(r, [
      "kind",
      "abi",
      "world",
      "entry",
      "componentBytes",
      "componentSha256",
      "imports",
      "exports",
    ]) ||
    r.kind !== "user-mode-wasm" ||
    r.abi !== USER_MODE_ABI ||
    r.world !== USER_MODE_WORLD ||
    r.entry !== "component.wasm" ||
    r.componentBytes !== component.byteLength ||
    r.componentSha256 !== digest ||
    JSON.stringify(r.imports) !== JSON.stringify([USER_MODE_IMPORT]) ||
    JSON.stringify(r.exports) !== JSON.stringify(["abi-version", "run"])
  )
    return fail("invalid-abi");
  if (!Array.isArray(m.permissions) || m.permissions.length > 4)
    return fail("invalid-permissions");
  const seen = new Set();
  for (const p of m.permissions) {
    if (
      !exact(p, ["capability", "scope"]) ||
      typeof p.capability !== "string" ||
      !own(USER_MODE_PERMISSIONS, p.capability) ||
      USER_MODE_PERMISSIONS[p.capability] !== p.scope ||
      seen.has(p.capability)
    )
      return fail("invalid-permissions");
    seen.add(p.capability);
  }
  if (
    (own(m, "provides") && !Array.isArray(m.provides)) ||
    (own(m, "consumes") && !Array.isArray(m.consumes)) ||
    (own(m, "actions") && !Array.isArray(m.actions))
  )
    return fail("invalid-contract");
  const provides = m.provides ?? [],
    consumes = m.consumes ?? [],
    actions = m.actions ?? [];
  if (
    !validateUserModeActionDeclarations(actions) ||
    (actions.length && provides.length) ||
    (!m.permissions.length &&
      (!actions.length || provides.length || consumes.length))
  )
    return fail("invalid-actions");
  if (provides.length || consumes.length) {
    if (
      !seen.has("platform.capability") ||
      !(await validateCapabilityDeclarations(provides, consumes)) ||
      provides.some((p) => !p.capabilityId.startsWith(m.publisher + "."))
    )
      return fail("invalid-contract");
  } else if (seen.has("platform.capability")) return fail("invalid-contract");
  return {
    ok: true,
    manifest: m,
    manifestSha256: sha(enc.encode(source)),
    componentSha256: digest,
    packageSha256: packageDigest(enc.encode(source), component),
    executionAuthorized: false,
  };
}
const validUuid = (s) =>
  typeof s === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
    s,
  );
const schemaValue = (s) => Number.isInteger(s) && s >= 1 && s <= 1000000;
const storageKey = (s) =>
  typeof s === "string" &&
  s.length > 0 &&
  s.length <= 128 &&
  s !== "." &&
  s !== ".." &&
  /^[A-Za-z0-9._-]+$/.test(s) &&
  s.trim() === s;
function canonicalValue(v, depth = 0) {
  if (depth > 16) throw new Error("Host value nesting limit");
  if (
    v === null ||
    typeof v === "boolean" ||
    (typeof v === "string" && v.isWellFormed())
  )
    return JSON.stringify(v);
  if (Number.isSafeInteger(v)) return JSON.stringify(v);
  if (
    Array.isArray(v) &&
    v.length <= 1024 &&
    Object.keys(v).length === v.length
  )
    return "[" + v.map((x) => canonicalValue(x, depth + 1)).join(",") + "]";
  if (
    v &&
    typeof v === "object" &&
    Object.getPrototypeOf(v) === Object.prototype
  ) {
    const keys = Object.keys(v);
    if (
      keys.length > 1024 ||
      Reflect.ownKeys(v).length !== keys.length ||
      keys.some(
        (k) =>
          !k.isWellFormed() ||
          !own(Object.getOwnPropertyDescriptor(v, k), "value"),
      )
    )
      throw new Error("invalid Host value");
    keys.sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
    return (
      "{" +
      keys
        .map((k) => JSON.stringify(k) + ":" + canonicalValue(v[k], depth + 1))
        .join(",") +
      "}"
    );
  }
  throw new Error("invalid Host value");
}
/** Encodes the typed JSON payload for the WIT call. The native Core independently
 * checks the exact active permission and selector. No run token is an argument. */
export function encodeUserModeHostOperation(request) {
  const bad = () => {
    throw new Error("invalid user-mode Host operation");
  };
  if (!request || typeof request.op !== "string") bad();
  let value;
  switch (request.op) {
    case "context":
      if (!exact(request, ["op"])) bad();
      value = { op: "context" };
      break;
    case "snapshot":
      if (
        !exact(request, ["op", "selection", "side"]) ||
        !validUuid(request.selection) ||
        !["base", "head"].includes(request.side)
      )
        bad();
      value = {
        op: request.op,
        selection: request.selection,
        side: request.side,
      };
      break;
    case "diff":
      if (!exact(request, ["op", "selection"]) || !validUuid(request.selection))
        bad();
      value = { op: request.op, selection: request.selection };
      break;
    case "storage-get":
    case "storage-delete":
      if (
        !exact(request, ["op", "schema", "key"]) ||
        !schemaValue(request.schema) ||
        !storageKey(request.key)
      )
        bad();
      value = { op: request.op, schema: request.schema, key: request.key };
      break;
    case "storage-set": {
      if (
        !exact(request, ["op", "schema", "key", "value"]) ||
        !schemaValue(request.schema) ||
        !storageKey(request.key)
      )
        bad();
      const raw = canonicalValue(request.value);
      if (bytes(raw) > 16 * 1024) bad();
      return enc.encode(
        JSON.stringify({
          op: request.op,
          schema: request.schema,
          key: request.key,
        }).slice(0, -1) +
          ',"value":' +
          raw +
          "}",
      );
    }
    case "capability-invoke": {
      if (
        !exact(request, [
          "op",
          "capabilityId",
          "version",
          "operation",
          "payload",
        ]) ||
        !validCapabilityId(request.capabilityId) ||
        !capabilityVersionMatches(request.version, request.version) ||
        typeof request.operation !== "string" ||
        request.operation.length > 40 ||
        !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(request.operation)
      )
        bad();
      if (
        request.capabilityId === "giteverything.repo-context" &&
        (request.version !== "1.0.0" ||
          request.operation !== "read-context" ||
          request.payload !== null)
      )
        bad();
      if (
        request.capabilityId === "giteverything.worktree-status" &&
        (request.version !== "1.0.0" ||
          request.operation !== "read-status" ||
          request.payload !== null)
      )
        bad();
      if (
        request.capabilityId === "giteverything.commit-history" &&
        (request.version !== "1.0.0" ||
          request.operation !== "read-first-parent-history" ||
          !exact(request.payload, ["limit"]) ||
          !boundedInteger(request.payload.limit, 1, 8))
      )
        bad();
      if (request.capabilityId === "giteverything.review-note") {
        if (
          request.version !== "1.0.0" ||
          !["read-note", "propose-create"].includes(request.operation) ||
          (request.operation === "read-note"
            ? request.payload !== null
            : !exact(request.payload, ["body"]) ||
              !paragraph(request.payload.body, 4096))
        )
          bad();
      }
      const payload = canonicalValue(request.payload);
      const encoded =
        JSON.stringify({
          op: request.op,
          capabilityId: request.capabilityId,
          version: request.version,
          operation: request.operation,
        }).slice(0, -1) +
        ',"payload":' +
        payload +
        "}";
      if (bytes(encoded) > 64 * 1024) bad();
      return enc.encode(encoded);
    }
    case "capability-subscribe":
      if (
        !exact(request, [
          "op",
          "capabilityId",
          "version",
          "operation",
          "filter",
        ]) ||
        request.capabilityId !== "giteverything.worktree-status" ||
        request.version !== "1.0.0" ||
        request.operation !== "status-changed" ||
        request.filter !== null
      )
        bad();
      value = {
        op: request.op,
        capabilityId: request.capabilityId,
        version: request.version,
        operation: request.operation,
        filter: null,
      };
      break;
    case "capability-next":
    case "capability-unsubscribe":
      if (
        !exact(request, ["op", "subscription"]) ||
        !validUuid(request.subscription)
      )
        bad();
      value = { op: request.op, subscription: request.subscription };
      break;
    default:
      bad();
  }
  return enc.encode(JSON.stringify(value));
}
