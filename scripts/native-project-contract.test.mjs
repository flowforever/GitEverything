import assert from "node:assert/strict";
import test from "node:test";
import {
  nativeProjectActivation,
  nativeProjectSnapshot,
  nativeSelectionRequest,
} from "../src/features/project-tools/native-project-contract.ts";

const id = (n) => "12345678-1234-1234-1234-" + String(n).padStart(12, "0");
const activation = {
  registrationId: id(1),
  leaseId: id(2),
  worktreeId: id(3),
  repoPath: "/fixture/project",
};
const snapshot = () => ({
  identity: {
    checkoutId: id(1),
    worktreeId: id(3),
    generation: id(2),
    revision: id(4),
  },
  complete: true,
  files: [
    {
      path: "package.json",
      digest: "a".repeat(64),
      text: '{"scripts":{"test":"fixture"}}',
    },
  ],
});
test("native project selection and activation are exact opaque identities", () => {
  assert.deepEqual(nativeSelectionRequest({ requestId: id(5) }), {
    requestId: id(5),
  });
  assert.equal(
    nativeSelectionRequest({
      requestId: "00000000-0000-0000-0000-000000000000",
    }),
    null,
  );
  assert.deepEqual(
    nativeProjectActivation(activation, activation.repoPath),
    activation,
  );
  assert.equal(nativeProjectActivation(activation, "/other"), null);
  assert.equal(
    nativeProjectActivation(
      { ...activation, worktreeId: activation.leaseId },
      activation.repoPath,
    ),
    null,
  );
});
test("read-only snapshot is bound to current checkout, worktree and lease", () => {
  assert.deepEqual(nativeProjectSnapshot(snapshot(), activation), snapshot());
  for (const [field, value] of [
    ["checkoutId", id(6)],
    ["worktreeId", id(7)],
    ["generation", id(8)],
    ["revision", "HEAD"],
  ]) {
    const changed = snapshot();
    changed.identity[field] = value;
    assert.equal(nativeProjectSnapshot(changed, activation), null);
  }
});
test("rejects duplicate, traversing, invalid, oversized and evidence-only text entries", () => {
  const file = snapshot().files[0];
  for (const files of [
    [file, file],
    [{ ...file, path: "../package.json" }],
    [{ ...file, path: ".git/package.json" }],
    [{ ...file, path: "/package.json" }],
    [{ ...file, path: "x\\package.json" }],
    [{ ...file, path: "yarn.lock" }],
    [{ ...file, path: "secret.env" }],
    [{ ...file, digest: "bad" }],
    [{ ...file, text: "x".repeat(256 * 1024 + 1) }],
  ]) {
    assert.equal(
      nativeProjectSnapshot({ ...snapshot(), files }, activation),
      null,
    );
  }
  const evidence = { path: "yarn.lock", digest: "b".repeat(64) };
  assert.deepEqual(
    nativeProjectSnapshot({ ...snapshot(), files: [evidence] }, activation)
      .files,
    [evidence],
  );
});
