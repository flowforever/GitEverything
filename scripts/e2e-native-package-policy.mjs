// Narrow packaged Windows shell admission. Local report/envelope and immutable
// producer-byte gate only; independent Python live raw archive audit is also
// mandatory. No Explorer physical click, OS signing or updater-install credit.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";

export const WINDOWS_SHELL_CASE = "GE-NAT-001";
const SCOPE =
  "Actual NSIS install/in-place upgrade/uninstall, copied old binary rollback launch and registry/real window; synthetic profile only, no physical Explorer menu or updater install proof";
const SHELL =
  "actual NSIS native shell verb and exact open-folder target, removed on uninstall";
const CHECKS = [
  [
    "GE-NAT-004",
    "actual NSIS installed 0.15.110 and visible WebView2 startup/exit",
  ],
  [
    "GE-NAT-004",
    "actual NSIS installed 0.15.111 and visible WebView2 startup/exit",
  ],
  [
    "GE-NAT-006",
    "actual copied old installed binary starts after upgrade; synthetic Watch Review Session preferences retained on disk",
  ],
  [
    "GE-NAT-006",
    "actual old version records exact synthetic shell checkout; in-place upgrade retains profile",
  ],
  [WINDOWS_SHELL_CASE, SHELL],
];
const WINDOWS_JOB_SHA256 =
  "0fb18dab29155e8c68c71cd31854f06d85f3a2dac72d7575d50dc1f508293166";
const PRODUCERS = Object.freeze({
  "test/e2e/packaged/releases.json":
    "7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7",
  "scripts/e2e-packaged-windows.ps1":
    "e77aa3caf307bb2875b67b85d6a39496c3c5413d80ea40d0d4a59d89b679d9ba",
  "scripts/e2e-packaged-profile.py":
    "99abc55b30aae3d9fc00a697f3e2ae62f1f46573cee112e8e0e582463048f6af",
  "scripts/e2e-packaged-download.mjs":
    "7ad67734c62da77ef27b0d79abfb72d297c458412af26c15022a50e5e4159951",
  "scripts/e2e-packaged-performance.py":
    "4830ae8f92f200516048c43d0a09f262e34c3b292ee6a6b994d514a1e0b07e5b",
});
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

export const isWindowsShellPackagedCase = (caseId, level, platform) =>
  caseId === WINDOWS_SHELL_CASE &&
  level === "packaged" &&
  platform === "windows";

export function verifyWindowsShellPackagedReport(envelope, report) {
  assert.ok(
    isWindowsShellPackagedCase(
      envelope.caseId,
      envelope.level,
      envelope.platform,
    ),
  );
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.platform, "windows");
  assert.equal(report.layer, "packaged");
  assert.equal(report.outcome, "subchecks-passed");
  assert.equal(report.scope, SCOPE);
  assert.ok(!Object.hasOwn(report, "error"), "Failed package report");
  assert.deepEqual(
    report.checks.map((c) => [c.id, c.name]).sort(),
    [...CHECKS].sort(),
    "Wrong exact package checks",
  );
  assert.ok(
    report.checks.every((c) => c.result === "passed"),
    "Failed package check",
  );
  for (const c of report.checks.filter((c) => c.id === "GE-NAT-004")) {
    const version = c.details.version;
    assert.ok(
      ["0.15.110", "0.15.111"].includes(version) && c.name.includes(version),
    );
    assert.ok([version, version + ".0"].includes(c.details.binaryVersion));
    assert.equal(c.details.profileRetained, true);
  }
  const p = envelope.packageEvidence;
  assert.deepEqual(Object.keys(p).sort(), [
    "sourceIdentitySha256",
    "sourceIdentityText",
    "uninstallSha256",
    "uninstallText",
  ]);
  for (const k of ["sourceIdentity", "uninstall"]) {
    assert.equal(typeof p[k + "Text"], "string");
    assert.ok(
      Buffer.byteLength(p[k + "Text"]) < 1024 * 1024,
      "Oversize raw package document",
    );
    assert.match(p[k + "Sha256"], /^[a-f0-9]{64}$/);
    assert.equal(
      sha256(p[k + "Text"]),
      p[k + "Sha256"],
      "Raw package document digest mismatch",
    );
  }
  const uninstall = JSON.parse(p.uninstallText);
  assert.equal(uninstall.binaryRemains, false);
  assert.deepEqual(uninstall.remainingVerbs, []);
  assert.match(uninstall.checkedAt, /(?:Z|[+-]\d{2}:\d{2})$/);
  assert.ok(
    Number.isFinite(Date.parse(uninstall.checkedAt)),
    "Invalid uninstall timestamp",
  );
  return JSON.parse(p.sourceIdentityText);
}

export function verifyWindowsShellProducerBytes(root, landedSha) {
  assert.match(landedSha, /^[a-f0-9]{40}$/);
  for (const [file, expected] of Object.entries(PRODUCERS)) {
    const r = spawnSync("git", ["show", landedSha + ":" + file], {
      cwd: root,
      maxBuffer: 8 * 1024 * 1024,
    });
    assert.equal(r.status, 0, "Exact package producer unavailable");
    assert.equal(
      sha256(r.stdout),
      expected,
      "Unreviewed package producer: " + file,
    );
  }
  const workflow = spawnSync(
    "git",
    ["show", landedSha + ":.github/workflows/e2e-regression.yml"],
    { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
  );
  assert.equal(workflow.status, 0, "Exact package workflow unavailable");
  const match = [
    ...workflow.stdout.matchAll(
      /^  packaged-windows:\n[\s\S]*?(?=^  [a-z][a-z-]+:\n|(?![\s\S]))/gm,
    ),
  ];
  assert.equal(match.length, 1, "Expected one exact Windows package job");
  assert.equal(
    sha256(match[0][0]),
    WINDOWS_JOB_SHA256,
    "Unreviewed Windows package job block",
  );
}
