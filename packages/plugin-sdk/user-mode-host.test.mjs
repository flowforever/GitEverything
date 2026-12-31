import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { capabilityContractDigest } from "../plugin-api/capability-manifest.mjs";
import {
  decodeUserModeActionContext,
  encodeUserModeActionResult,
  encodeUserModeHostOperation,
  listUserModeCoreContracts,
  USER_MODE_ABI,
  USER_MODE_IMPORT,
  USER_MODE_WORLD,
  validateUserModeActionDeclarations,
  validateUserModeHostManifest,
} from "./user-mode-host.mjs";

const component = Uint8Array.from([0, 97, 115, 109, 13, 0, 1, 0]);
const sample = () => ({
  schemaVersion: 5,
  id: "example.host",
  publisher: "example",
  displayName: "Host example",
  version: "1.0.0",
  pluginApiVersion: "1.0.0",
  runtime: {
    kind: "user-mode-wasm",
    abi: USER_MODE_ABI,
    world: USER_MODE_WORLD,
    entry: "component.wasm",
    componentBytes: 8,
    componentSha256: createHash("sha256").update(component).digest("hex"),
    imports: [USER_MODE_IMPORT],
    exports: ["abi-version", "run"],
  },
  permissions: [
    { capability: "snapshot.read", scope: "selected-immutable-files" },
  ],
  activationEvents: [],
});
test("schema5 exact typed manifest validates bytes without issuing authority", async () => {
  const v = sample(),
    source = JSON.stringify(v),
    ok = await validateUserModeHostManifest(source, component);
  assert.equal(ok.ok, true);
  assert.equal(ok.executionAuthorized, false);
  assert.equal(ok.componentSha256, v.runtime.componentSha256);
  for (const bad of [
    { ...v, schemaVersion: 2 },
    { ...v, publisher: "other" },
    { ...v, version: "latest" },
    { ...v, permissions: [] },
    { ...v, permissions: [{ capability: "process.launch", scope: "all" }] },
    { ...v, permissions: [{ capability: "snapshot.read", scope: "all" }] },
    { ...v, permissions: [...v.permissions, ...v.permissions] },
    { ...v, runtime: { ...v.runtime, imports: [] } },
    { ...v, runtime: { ...v.runtime, world: "other" } },
    { ...v, provides: null },
  ]) {
    assert.equal(
      (await validateUserModeHostManifest(JSON.stringify(bad), component)).ok,
      false,
    );
  }
  assert.equal(
    (
      await validateUserModeHostManifest(
        source,
        Uint8Array.from([...component, 0]),
      )
    ).ok,
    false,
  );
  assert.equal(
    (
      await validateUserModeHostManifest(
        source.replace(
          '"schemaVersion":5',
          '"schemaVersion":5,"schemaVersion":5',
        ),
        component,
      )
    ).ok,
    false,
  );
});
test("typed canonical request encodes opaque selectors and explicit fixed contract, not paths or run tokens", () => {
  const selection = "a0000000-0000-4000-8000-000000000001";
  const output = encodeUserModeHostOperation({
    op: "snapshot",
    selection,
    side: "head",
  });
  assert.equal(
    new TextDecoder().decode(output),
    JSON.stringify({ op: "snapshot", selection, side: "head" }),
  );
  assert.equal(
    new TextDecoder().decode(
      encodeUserModeHostOperation({
        op: "storage-set",
        schema: 1,
        key: "k",
        value: { z: 1, a: "x" },
      }),
    ),
    '{"op":"storage-set","schema":1,"key":"k","value":{"a":"x","z":1}}',
  );
  assert.equal(
    new TextDecoder().decode(
      encodeUserModeHostOperation({
        op: "capability-invoke",
        capabilityId: "example.repo-summary",
        version: "1.0.0",
        operation: "read-summary",
        payload: { z: 1, a: true },
      }),
    ),
    '{"op":"capability-invoke","capabilityId":"example.repo-summary","version":"1.0.0","operation":"read-summary","payload":{"a":true,"z":1}}',
  );
  for (const bad of [
    {
      op: "capability-invoke",
      capabilityId: "example.repo-summary",
      version: "1.0.0",
      operation: "read-summary",
      payload: null,
      providerId: "other",
    },
    { op: "snapshot", path: "../../secret", side: "head" },
    { op: "context", runNonce: selection },
    { op: "storage-get", schema: 0, key: "x" },
    { op: "storage-set", schema: 1, key: "safe", value: "a".repeat(16 * 1024) },
    {
      op: "capability-invoke",
      capabilityId: "giteverything.repo-context",
      version: "1.0.0",
      operation: "write",
      payload: null,
    },
  ]) {
    assert.throws(() => encodeUserModeHostOperation(bad));
  }
});

test("native-selected on-demand provider and consumer declarations share exact contract digest without granting authority", async () => {
  const service = {
    capabilityId: "example.summary",
    version: "1.0.0",
    schemaDigest: "0".repeat(64),
    operations: [
      {
        name: "read-summary",
        kind: "request",
        request: { type: "null" },
        response: { type: "boolean" },
        maxRequestBytes: 32,
        maxResponseBytes: 32,
        timeoutMs: 2000,
      },
    ],
  };
  service.schemaDigest = await capabilityContractDigest(service);
  const p = {
    ...sample(),
    permissions: [
      {
        capability: "platform.capability",
        scope: "approved-platform-contracts",
      },
    ],
    provides: [service],
  };
  const result = await validateUserModeHostManifest(
    JSON.stringify(p),
    component,
  );
  assert.equal(result.ok, true);
  assert.equal(result.executionAuthorized, false);
  const consumer = {
    ...sample(),
    id: "other.consumer",
    publisher: "other",
    permissions: p.permissions,
    consumes: [
      {
        capabilityId: service.capabilityId,
        versionRange: "1.0.0",
        optional: false,
        operations: [{ name: "read-summary", kind: "request" }],
      },
    ],
  };
  assert.equal(
    (await validateUserModeHostManifest(JSON.stringify(consumer), component))
      .ok,
    true,
  );
  for (const bad of [
    { ...p, permissions: sample().permissions },
    { ...p, id: "other.provider", publisher: "other" },
    { ...p, provides: [{ ...service, schemaDigest: "a".repeat(64) }] },
  ]) {
    assert.equal(
      (await validateUserModeHostManifest(JSON.stringify(bad), component)).ok,
      false,
    );
  }
});

const action = () => ({
  id: "inspect",
  title: "Inspect",
  surfaces: [
    "form",
    "palette",
    "repo",
    "mr",
    "myWork",
    "settings",
    "contextMenu",
  ],
  shortcut: "alt+1",
  fields: [
    { id: "note", label: "Note", kind: "text", maxBytes: 16 },
    { id: "details", label: "Details", kind: "textarea", maxBytes: 64 },
    { id: "count", label: "Count", kind: "integer", minimum: 1, maximum: 5 },
    { id: "include", label: "Include", kind: "boolean" },
    { id: "mode", label: "Mode", kind: "choice", options: ["quick", "deep"] },
  ],
});
const revision = "a".repeat(40);
const context = () => ({
  actionId: "inspect",
  revision,
  input: {
    note: "hello",
    details: "one\ntwo",
    count: 3,
    include: true,
    mode: "quick",
  },
});
const view = () => ({
  title: "Result",
  summary: "Local result",
  tone: "info",
  rows: [{ label: "Count", value: "3" }],
  table: {
    columns: [
      { id: "item", title: "Item" },
      { id: "status", title: "Status" },
    ],
    rows: [
      { id: "a", cells: ["First", ""] },
      { id: "b", cells: ["Second", "Done"] },
    ],
  },
});
test("schema5 action-only declaration valid, provider/action and ambient/duplicate declarations denied", async () => {
  const a = action(),
    v = { ...sample(), permissions: [], actions: [a] };
  assert.equal(validateUserModeActionDeclarations([a]), true);
  assert.equal(
    (await validateUserModeHostManifest(JSON.stringify(v), component)).ok,
    true,
  );
  assert.equal(
    (
      await validateUserModeHostManifest(
        JSON.stringify({ ...sample(), actions: [a] }),
        component,
      )
    ).ok,
    true,
  );
  const bad = [
    { ...v, actions: null },
    { ...v, actions: [] },
    { ...v, actions: [a, a] },
    { ...v, actions: [{ ...a, surfaces: ["palette"] }] },
    { ...v, actions: [{ ...a, surfaces: ["form", "form"] }] },
    { ...v, actions: [{ ...a, shortcut: "cmd+1" }] },
    { ...v, actions: [{ ...a, shortcut: "alt+shift+1" }] },
    { ...v, actions: [{ ...a, command: "shell" }] },
    { ...v, actions: [{ ...a, fields: [...a.fields, a.fields[0]] }] },
    { ...v, actions: [{ ...a, fields: [{ ...a.fields[0], maxBytes: 257 }] }] },
    { ...v, actions: [{ ...a, fields: [{ ...a.fields[1], maxBytes: 1025 }] }] },
    {
      ...v,
      actions: [
        { ...a, fields: [{ ...a.fields[4], options: ["same", "same"] }] },
      ],
    },
    { ...v, actions: [a, { ...a, id: "other" }] },
    { ...v, provides: [{}] },
  ];
  for (const candidate of bad)
    assert.equal(
      (await validateUserModeHostManifest(JSON.stringify(candidate), component))
        .ok,
      false,
    );
});
test("native action context exact typed fields and plain bounded LF-only form input", () => {
  const enc = new TextEncoder(),
    a = action(),
    v = context();
  assert.deepEqual(
    decodeUserModeActionContext(enc.encode(JSON.stringify(v)), a),
    v,
  );
  for (const input of [
    { ...v.input, details: "line\r\nnext" },
    { ...v.input, details: "line\tnext" },
    { ...v.input, details: "\u202eunsafe" },
    { ...v.input, note: "x".repeat(17) },
    { ...v.input, count: 2.5 },
    { ...v.input, count: 6 },
    { ...v.input, include: "true" },
    { ...v.input, mode: "other" },
    { ...v.input, path: "../foreign" },
  ])
    assert.equal(
      decodeUserModeActionContext(
        enc.encode(JSON.stringify({ ...v, input })),
        a,
      ),
      null,
    );
  assert.equal(
    decodeUserModeActionContext(
      enc.encode(JSON.stringify({ ...v, actionId: "foreign" })),
      a,
    ),
    null,
  );
  assert.equal(
    decodeUserModeActionContext(
      enc.encode(JSON.stringify({ ...v, revision: "path" })),
      a,
    ),
    null,
  );
  assert.equal(
    decodeUserModeActionContext(
      enc.encode(JSON.stringify(v).replace('"count":3', '"count":3,"count":4')),
      a,
    ),
    null,
  );
});
test("action result encoder exact identity and bounded read-only table", () => {
  const a = action(),
    v = view();
  const out = JSON.parse(
    new TextDecoder().decode(encodeUserModeActionResult(a, revision, v)),
  );
  assert.deepEqual(out, { schemaVersion: 1, actionId: a.id, revision, ...v });
  assert.equal(
    encodeUserModeActionResult(a, revision, {
      ...v,
      table: { columns: [{ id: "item", title: "Item" }], rows: [] },
    }) instanceof Uint8Array,
    true,
  );
  for (const bad of [
    { ...v, tone: "execute" },
    { ...v, command: "shell" },
    { ...v, summary: "\u202eunsafe" },
    { ...v, table: null },
    {
      ...v,
      table: { ...v.table, columns: [v.table.columns[0], v.table.columns[0]] },
    },
    { ...v, table: { ...v.table, rows: [v.table.rows[0], v.table.rows[0]] } },
    { ...v, table: { ...v.table, rows: [{ id: "x", cells: ["one"] }] } },
    {
      ...v,
      table: { ...v.table, rows: [{ id: "x", cells: ["x".repeat(257), ""] }] },
    },
    {
      ...v,
      table: {
        ...v.table,
        rows: Array.from({ length: 64 }, (_, i) => ({
          id: "row-" + i,
          cells: ["x".repeat(256), "x".repeat(256)],
        })),
      },
    },
  ])
    assert.throws(() => encodeUserModeActionResult(a, revision, bad));
});

test("compiled Core contracts pin exact schemas and bounded scoped operations", async () => {
  const services = await listUserModeCoreContracts();
  assert.deepEqual(
    Object.fromEntries(services.map((s) => [s.capabilityId, s.schemaDigest])),
    {
      "giteverything.repo-context":
        "fc335c28ca9327f210af431c6d75a421299dbfe82662a9a89d31b1c7b8662de6",
      "giteverything.worktree-status":
        "453aa9ef99ed2c47d0704b753150a8d54c15a1f1e359dd2fc4d039ca77bb519a",
      "giteverything.commit-history":
        "28a849ecbf93b1a3de9e4a9108d288ac15e1ec236db4e6419ca07fc06e90fd77",
      "giteverything.review-note":
        "cc90050049abc43aa6e51e6e5230048124ae487ee1779da15bbbc511ce38d490",
    },
  );
  const invoke = (capabilityId, operation, payload) => ({
    op: "capability-invoke",
    capabilityId,
    version: "1.0.0",
    operation,
    payload,
  });
  const status = invoke("giteverything.worktree-status", "read-status", null);
  const history = invoke(
    "giteverything.commit-history",
    "read-first-parent-history",
    { limit: 8 },
  );
  const note = invoke("giteverything.review-note", "propose-create", {
    body: "A note\nfor review",
  });
  const subscription = "fe2d542e-facd-4d42-b91d-2f0b23de9d88";
  const subscribe = {
    op: "capability-subscribe",
    capabilityId: "giteverything.worktree-status",
    version: "1.0.0",
    operation: "status-changed",
    filter: null,
  };
  for (const row of [
    status,
    history,
    note,
    subscribe,
    { op: "capability-next", subscription },
    { op: "capability-unsubscribe", subscription },
  ])
    assert.deepEqual(
      JSON.parse(new TextDecoder().decode(encodeUserModeHostOperation(row))),
      row,
    );
  for (const row of [
    { ...status, providerId: "evil" },
    { ...history, payload: { limit: 9 } },
    { ...history, payload: { limit: 1, ref: "HEAD" } },
    { ...note, payload: { body: "\u0000" } },
    { ...subscribe, filter: { path: "a" } },
    { ...subscribe, capabilityId: "example.event" },
    { op: "capability-next", subscription: "not-a-handle" },
  ])
    assert.throws(() => encodeUserModeHostOperation(row));
});
