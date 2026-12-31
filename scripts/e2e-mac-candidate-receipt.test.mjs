import assert from "node:assert/strict";
import test from "node:test";
import { verifyMacDmgReceipt } from "./e2e-pr-package-candidate.mjs";

const ctx = { sourceSha: "a".repeat(40), runId: "123", attempt: "1" },
  source = "b".repeat(64),
  config = "c".repeat(64),
  dmg = { bytes: 12345, sha256: "d".repeat(64) };
const receipt = {
  schemaVersion: 1,
  scope: "disposable-pr-candidate-dmg-no-stable-layout-claim",
  recipe: "one-signed-tauri-app-direct-read-only-dmg-v1",
  ...ctx,
  sourceReceiptSha256: source,
  configSha256: config,
  appTreeSha256: "e".repeat(64),
  dmgSha256: dmg.sha256,
  dmgBytes: dmg.bytes,
  appBuildReusedWithinJob: true,
  mountedAppVerified: true,
  ownedMountDetached: true,
  releaseVerified: false,
  caseAdmitted: false,
};
test("exact disposable same-job receipt accepted", () =>
  verifyMacDmgReceipt(receipt, ctx, source, config, dmg));
test("source/config/app/dmg/cleanup/ownership/admission changes rejected", () => {
  for (const mutation of [
    { sourceSha: "f".repeat(40) },
    { runId: "456" },
    { attempt: "2" },
    { sourceReceiptSha256: "f".repeat(64) },
    { configSha256: "f".repeat(64) },
    { appTreeSha256: "invalid" },
    { dmgBytes: 1 },
    { dmgSha256: "f".repeat(64) },
    { mountedAppVerified: false },
    { ownedMountDetached: false },
    { appBuildReusedWithinJob: false },
    { releaseVerified: true },
    { caseAdmitted: true },
    { recipe: "unknown" },
    { extra: true },
  ]) {
    assert.throws(() =>
      verifyMacDmgReceipt(
        { ...receipt, ...mutation },
        ctx,
        source,
        config,
        dmg,
      ),
    );
  }
});
