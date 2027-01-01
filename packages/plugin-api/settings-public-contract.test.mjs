import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  capabilityContractDigest,
  validateCapabilityDeclarations,
  validateCapabilityPayload,
} from "./capability-manifest.mjs";

// Private native contract qualification. It is intentionally absent from the
// SDK exports, active providers and discovery, pending a verified Settings
// owner scope. An inactive descriptor does not grant execution.
const contract = JSON.parse(
  readFileSync(
    new URL(
      "../../src-tauri/src/extensions/broker/capability_registry/settings_public_contract.json",
      import.meta.url,
    ),
    "utf8",
  ),
);
const digest =
  "f7b6a8443ad689aa453cf3154bcc51dc8057c9ea6ff4b80426078806a4a41446";
const keys = [
  "close-to-tray",
  "create-prs-as-draft",
  "show-selection-hint",
  "show-board-selection-hint",
  "show-line-stage-hint",
];

test("Settings private contract pins exact digest and ten per-key read/propose operations", async () => {
  assert.equal(
    contract.capabilityId,
    "giteverything.settings-public-preferences",
  );
  assert.equal(contract.version, "1.0.0");
  assert.equal(contract.schemaDigest, digest);
  assert.equal(await capabilityContractDigest(contract), digest);
  assert.equal(await validateCapabilityDeclarations([contract], []), true);
  assert.deepEqual(
    contract.operations.map((op) => op.name).sort(),
    keys.flatMap((k) => ["read-" + k, "propose-" + k]).sort(),
  );
  assert.ok(contract.operations.every((op) => op.kind === "request"));
});

test("each Settings operation rejects extra keys, nonboolean values and generic writes", () => {
  const rev = "42".repeat(32);
  for (const key of keys) {
    const read = contract.operations.find((o) => o.name === "read-" + key);
    const propose = contract.operations.find(
      (o) => o.name === "propose-" + key,
    );
    assert.equal(validateCapabilityPayload(read.request, null), true);
    assert.equal(
      validateCapabilityPayload(read.request, { key: "mcpServers" }),
      false,
    );
    assert.equal(
      validateCapabilityPayload(read.response, {
        saved: true,
        draft: false,
        revision: rev,
      }),
      true,
    );
    assert.equal(
      validateCapabilityPayload(propose.request, {
        value: true,
        expectedRevision: rev,
      }),
      true,
    );
    assert.equal(
      validateCapabilityPayload(propose.request, {
        value: "true",
        expectedRevision: rev,
      }),
      false,
    );
    assert.equal(
      validateCapabilityPayload(propose.request, {
        value: true,
        expectedRevision: rev,
        key: "mcpServers",
      }),
      false,
    );
    assert.equal(
      validateCapabilityPayload(propose.response, { proposed: true }),
      true,
    );
    assert.equal(
      validateCapabilityPayload(propose.response, {
        proposed: true,
        saved: true,
      }),
      false,
    );
  }
});
