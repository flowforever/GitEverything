import assert from "node:assert/strict";
import test from "node:test";
import alternate from "../examples/capability-platform/alternate-provider/manifest.json" with {
  type: "json",
};
import consumer from "../examples/capability-platform/consumer/manifest.json" with {
  type: "json",
};
import provider from "../examples/capability-platform/provider/manifest.json" with {
  type: "json",
};
import {
  capabilityContractDigest,
  capabilityVersionMatches,
  validateCapabilityDeclarations,
  validateCapabilityManifestText,
  validateCapabilityPayload,
  validCapabilityPayloadSchema,
} from "../packages/plugin-api/capability-manifest.mjs";
import {
  createCapabilityClient,
  projectCapabilityToolCatalog,
} from "../packages/plugin-sdk/capability-services.mjs";

const options = { appVersion: "3.44.1-preview" };
const contract = provider.provides[0];
const [request, event] = contract.operations;
const requirement = consumer.consumes[0];
const clone = (x) => structuredClone(x);
const riskOps = [
  { operation: request, risk: "read" },
  { operation: event, risk: "read" },
];
const golden =
  "aad6753d40e609e0c1a610fa683087db8b708c009da927eade6f7b07e1a4e1e5";

test("schema 4 examples validate as inactive metadata; legacy/runtime/permission/direct dependency rejected", async () => {
  for (const m of [provider, alternate, consumer]) {
    const r = await validateCapabilityManifestText(JSON.stringify(m), options);
    assert.equal(r.ok, true);
    assert.equal(r.enableEligible, false);
  }
  assert.equal(
    provider.provides[0].schemaDigest,
    alternate.provides[0].schemaDigest,
  );
  assert.equal(
    await capabilityContractDigest(contract),
    "e17a4514e0efda43a9412ec5eb1f28680756ed95a7d6ca5d54e00ef1818a7ff3",
  );
  for (const alter of [
    (m) => {
      m.schemaVersion = 1;
    },
    (m) => {
      m.runtime.kind = "declarative";
    },
    (m) => {
      m.permissions = [{}];
    },
    (m) => {
      m.activationEvents = ["startup"];
    },
    (m) => {
      m.contributes = { views: [] };
    },
    (m) => {
      m.provides = null;
    },
    (m) => {
      m.provides = [];
    },
    (m) => {
      m.publisher = "other";
    },
    (m) => {
      m.provides[0].schemaDigest = "0".repeat(64);
    },
  ]) {
    const m = clone(provider);
    alter(m);
    assert.equal(
      (await validateCapabilityManifestText(JSON.stringify(m), options)).ok,
      false,
    );
  }
  const direct = clone(consumer);
  direct.consumes[0].providerId = provider.id;
  assert.equal(
    (await validateCapabilityManifestText(JSON.stringify(direct), options)).ok,
    false,
  );
  assert.equal(
    (
      await validateCapabilityManifestText(JSON.stringify(consumer), {
        appVersion: "4.0.0",
      })
    ).ok,
    false,
  );
});
test("canonical digest matches Rust golden and is insensitive only to schema key/required/operation order", async () => {
  const one = {
    capabilityId: contract.capabilityId,
    version: contract.version,
    operations: [request],
  };
  assert.equal(await capabilityContractDigest(one), golden);
  const ordered = clone(contract);
  ordered.operations.reverse();
  ordered.operations[1].response.required.reverse();
  ordered.operations[1].response.properties = {
    total: ordered.operations[1].response.properties.total,
    hasChanges: { type: "boolean" },
  };
  assert.equal(await capabilityContractDigest(ordered), contract.schemaDigest);
  ordered.operations[1].maxResponseBytes += 1;
  assert.notEqual(
    await capabilityContractDigest(ordered),
    contract.schemaDigest,
  );
  const duplicate = clone(contract);
  duplicate.operations.push(duplicate.operations[0]);
  await assert.rejects(() => capabilityContractDigest(duplicate));
  assert.equal(
    await validateCapabilityDeclarations([contract], [requirement]),
    false,
  );
  for (const value of [
    "*",
    "^01.0.0",
    "1.0.0-beta",
    "1.0.0\n",
    ">=1.0.0 <2.0.0",
  ])
    assert.equal(capabilityVersionMatches("1.0.0", value), false);
  assert.equal(capabilityVersionMatches("1.9.0", "^1.0.0"), true);
  assert.equal(capabilityVersionMatches("2.0.0", "^1.0.0"), false);
});
test("strict duplicate raw schema property, closed payload, safe integer, byte/depth and object hardening", async () => {
  const raw = JSON.stringify(provider);
  const dup = raw.replace(
    '"hasChanges":{"type":"boolean"}',
    '"hasChanges":{"type":"boolean"},"hasChanges":{"type":"boolean"}',
  );
  assert.notEqual(dup, raw);
  assert.equal((await validateCapabilityManifestText(dup, options)).ok, false);
  const schema = request.response;
  assert.equal(
    validateCapabilityPayload(schema, { hasChanges: true, total: 5 }, 1024),
    true,
  );
  for (const value of [
    { hasChanges: true, total: 5, extra: true },
    { total: 5 },
    { hasChanges: true, total: 101 },
    { hasChanges: true, total: 1.5 },
    { hasChanges: true, total: Number.MAX_SAFE_INTEGER + 1 },
    Object.create({ hasChanges: true, total: 5 }),
    {
      hasChanges: true,
      get total() {
        throw Error("never call getter");
      },
    },
  ]) {
    assert.equal(validateCapabilityPayload(schema, value, 1024), false);
  }
  assert.equal(
    validateCapabilityPayload({ type: "string", maxBytes: 4 }, "😀", 6),
    true,
  );
  assert.equal(
    validateCapabilityPayload({ type: "string", maxBytes: 3 }, "😀", 10),
    false,
  );
  assert.equal(
    validateCapabilityPayload({ type: "string", maxBytes: 4 }, "😀", 5),
    false,
  );
  assert.equal(
    validCapabilityPayloadSchema({
      type: "object",
      properties: { constructor: { type: "null" } },
      required: [],
    }),
    false,
  );
  assert.equal(
    validCapabilityPayloadSchema({
      type: "object",
      properties: { a: { type: "null" } },
      required: ["b"],
    }),
    false,
  );
  let nested = { type: "null" };
  for (let i = 0; i < 4; i++)
    nested = { type: "array", items: nested, maxItems: 1 };
  assert.equal(validCapabilityPayloadSchema(nested), false);
  assert.equal(
    validateCapabilityPayload(
      { type: "array", items: { type: "null" }, maxItems: 2 },
      Array(2),
      20,
    ),
    false,
  );
});
function fixtureHost(principal) {
  let active = null,
    generation = 0,
    eventCallback = null,
    unsubscribed = 0,
    invokes = 0,
    early = false;
  const seen = [];
  const binding = (choice) => {
    active = choice;
    generation++;
  };
  const transport = {
    async discover(input) {
      seen.push({ principal, input: clone(input) });
      if (active === "ambiguous")
        return { status: "unavailable", reason: "ambiguous" };
      if (active === null) return { status: "unavailable", reason: "missing" };
      if (input.capabilityId !== contract.capabilityId)
        return { status: "unavailable", reason: "denied" };
      return {
        status: "available",
        handle: "bound-" + generation,
        capabilityId: contract.capabilityId,
        version: contract.version,
        operations: clone(riskOps),
      };
    },
    async invoke(input) {
      seen.push({ principal, input: clone(input) });
      invokes++;
      if (input.handle !== "bound-" + generation || !active)
        throw Error("stale host binding");
      assert.equal(input.operation, "read-summary");
      assert.equal(input.payload, null);
      return {
        value: { hasChanges: true, total: active === "provider-a" ? 1 : 2 },
      };
    },
    async subscribe(input, onEvent) {
      seen.push({ principal, input: clone(input) });
      if (input.handle !== "bound-" + generation || !active)
        throw Error("stale host binding");
      eventCallback = onEvent;
      const subscriptionId = "sub-" + generation;
      if (early) onEvent({ subscriptionId, sequence: 1, value: { count: 1 } });
      return {
        subscriptionId,
        async unsubscribe() {
          unsubscribed++;
        },
      };
    },
  };
  return {
    transport,
    binding,
    seen,
    event: (e) => eventCallback?.(e),
    early: () => {
      early = true;
    },
    state: () => ({ unsubscribed, invokes, generation }),
  };
}
test("interchangeable provider choice is host-only, ambiguity/optional/no silent fallback; opaque reference", async () => {
  const host = fixtureHost("native-bound-plugin"),
    client = createCapabilityClient(host.transport, consumer.consumes);
  assert.deepEqual(
    await client.discover(requirement.capabilityId, requirement.versionRange),
    { status: "unavailable", reason: "missing", optional: true },
  );
  host.binding("ambiguous");
  assert.equal(
    (await client.discover(requirement.capabilityId, requirement.versionRange))
      .reason,
    "ambiguous",
  );
  host.binding("provider-a");
  const a = await client.discover(
    requirement.capabilityId,
    requirement.versionRange,
  );
  assert.equal(a.status, "available");
  assert.equal(Object.hasOwn(a.reference, "handle"), false);
  assert.deepEqual(await client.invoke(a.reference, "read-summary", null), {
    hasChanges: true,
    total: 1,
  });
  await assert.rejects(
    () => client.invoke({ ...a.reference }, "read-summary", null),
    /Unknown capability reference/,
  );
  await assert.rejects(
    () => client.invoke(a.reference, "read-summary", {}),
    /Invalid bounded/,
  );
  await assert.rejects(
    () => client.discover(requirement.capabilityId, "2.0.0"),
    /declared requirement/,
  );
  host.binding("provider-b");
  await assert.rejects(
    () => client.invoke(a.reference, "read-summary", null),
    /stale host binding/,
  );
  const b = await client.discover(
    requirement.capabilityId,
    requirement.versionRange,
  );
  assert.deepEqual(await client.invoke(b.reference, "read-summary", null), {
    hasChanges: true,
    total: 2,
  });
  assert.ok(
    host.seen.every(
      (e) =>
        !Object.hasOwn(e.input, "providerId") &&
        !Object.hasOwn(e.input, "principal") &&
        !Object.hasOwn(e.input, "approval"),
    ),
  );
});
test("event subscription is exact host ID and contiguous sequence, revoke on replay, reject pre-ack delivery", async () => {
  const h = fixtureHost("native-bound-plugin");
  h.binding("provider-a");
  const c = createCapabilityClient(h.transport, consumer.consumes),
    a = await c.discover(requirement.capabilityId, requirement.versionRange);
  const got = [];
  const sub = await c.subscribe(a.reference, "changes", null, (v) =>
    got.push(v),
  );
  h.event({ subscriptionId: "sub-1", sequence: 1, value: { count: 1 } });
  h.event({ subscriptionId: "sub-1", sequence: 2, value: { count: 2 } });
  h.event({ subscriptionId: "sub-1", sequence: 2, value: { count: 99 } });
  h.event({ subscriptionId: "sub-1", sequence: 3, value: { count: 3 } });
  await Promise.resolve();
  await sub.unsubscribe();
  assert.deepEqual(got, [{ count: 1 }, { count: 2 }]);
  assert.equal(h.state().unsubscribed, 1);
  h.early();
  await assert.rejects(
    () => c.subscribe(a.reference, "changes", null, (v) => got.push(v)),
    /before valid subscription/,
  );
  assert.equal(h.state().unsubscribed, 2);
});
test("host-filtered Agent MCP/Harness metadata shares typed contract and never supplies principal or grant", async () => {
  const catalog = [
    {
      capabilityId: contract.capabilityId,
      version: contract.version,
      operation: event,
      risk: "read",
    },
    {
      capabilityId: contract.capabilityId,
      version: contract.version,
      operation: request,
      risk: "write",
    },
  ];
  const projected = projectCapabilityToolCatalog(catalog);
  assert.equal(projected.tools[0].name, "example.repo-summary.read-summary");
  assert.deepEqual(projected.tools[0].inputSchema, {
    type: "object",
    properties: { payload: { type: "null" } },
    required: ["payload"],
    additionalProperties: false,
  });
  assert.deepEqual(projected.tools[0].annotations, {
    readOnlyHint: false,
    destructiveHint: false,
  });
  assert.equal(projected.events[0].operation, "changes");
  assert.throws(
    () => projectCapabilityToolCatalog([catalog[1], catalog[1]]),
    /Ambiguous/,
  );
  const agent = fixtureHost("native-bound-agent-session");
  agent.binding("provider-a");
  const client = createCapabilityClient(agent.transport, consumer.consumes),
    a = await client.discover(
      requirement.capabilityId,
      requirement.versionRange,
    );
  assert.deepEqual(await client.invoke(a.reference, "read-summary", null), {
    hasChanges: true,
    total: 1,
  });
  assert.ok(
    agent.seen.every(
      (e) =>
        e.principal === "native-bound-agent-session" &&
        !Object.hasOwn(e.input, "principal") &&
        !Object.hasOwn(e.input, "providerId"),
    ),
  );
});
