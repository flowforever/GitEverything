import assert from "node:assert/strict";
import { test } from "vitest";
import {
  decodeExecutablePackageInspection,
  sameDisabledExecutable,
} from "@/lib/extensions/executable-quarantine-inspection";

const exact = {
  identity: {
    id: "fixture.transform",
    publisher: "fixture",
    version: "1.0.0",
    packageSha256: "a".repeat(64),
    sourceLockSha256: "b".repeat(64),
    originSha256: "c".repeat(64),
    appSourceVersion: "0.14.0",
    appBundleVersion: "3.44.1",
    enabled: false as const,
  },
  incarnation: "10000000-0000-4000-8000-000000000001",
  epoch: "20000000-0000-4000-8000-000000000001",
};
const report = {
  exact,
  package: {
    identity: exact.identity,
    sourceKind: "npm",
    schemaVersion: 2,
    pluginApiVersion: "1.0.0",
    runtimeKind: "wasm-component",
    abi: "1.0.0",
    world: "giteverything:plugin-transform/isolated-transform@1.0.0",
    componentEntry: "component.wasm",
    manifestBytes: 123,
    componentBytes: 8,
    manifestSha256: "d".repeat(64),
    componentSha256: "e".repeat(64),
    declaredImports: [],
    declaredExports: ["abi-version", "run"],
    declaredPermissions: [],
    declaredActivationEvents: [],
    appVersionMatches: true,
    materialVerified: true,
    componentValidation: "header-only",
    publisherVerified: false,
    executionEnabled: false,
  },
};
test("exact material metadata is accepted but old app version still disabled", () => {
  const observed = decodeExecutablePackageInspection(report, exact);
  assert.equal(observed?.package.materialVerified, true);
  assert.equal(observed?.package.executionEnabled, false);
  assert.equal(observed?.package.componentValidation, "header-only");
  assert.equal(observed?.package.publisherVerified, false);
  const old = decodeExecutablePackageInspection(
    { ...report, package: { ...report.package, appVersionMatches: false } },
    exact,
  );
  assert.equal(old?.package.appVersionMatches, false);
});
test("same package reinstalled at new incarnation or epoch, foreign identity never accepted", () => {
  const other = {
    ...exact,
    incarnation: "10000000-0000-4000-8000-000000000002",
  };
  const newer = { ...exact, epoch: "20000000-0000-4000-8000-000000000002" };
  assert.equal(sameDisabledExecutable(exact, other), false);
  assert.equal(sameDisabledExecutable(exact, newer), false);
  for (const wrong of [
    other,
    newer,
    {
      ...exact,
      identity: { ...exact.identity, packageSha256: "f".repeat(64) },
    },
  ]) {
    assert.equal(
      decodeExecutablePackageInspection({ ...report, exact: wrong }, exact),
      null,
    );
    assert.equal(decodeExecutablePackageInspection(report, wrong), null);
  }
  assert.equal(
    decodeExecutablePackageInspection(
      {
        ...report,
        package: {
          ...report.package,
          identity: { ...exact.identity, id: "foreign.transform" },
        },
      },
      exact,
    ),
    null,
  );
});
test("rejects undeclared source paths, raw package bytes, trust and runtime claims", () => {
  for (const patch of [
    { sourcePath: "/private", rawPackage: "base64" },
    { publisherVerified: true },
    { executionEnabled: true },
    { componentValidation: "compiled" },
    { materialVerified: false },
    { componentBytes: 1024 * 1024 + 1 },
    { manifestBytes: 0 },
    { componentSha256: "not-sha" },
    { declaredImports: ["wasi:filesystem"] },
    { declaredPermissions: ["network"] },
    { declaredActivationEvents: ["onStartup"] },
    { declaredExports: ["run"] },
  ]) {
    assert.equal(
      decodeExecutablePackageInspection(
        { ...report, package: { ...report.package, ...patch } },
        exact,
      ),
      null,
    );
  }
  assert.equal(
    decodeExecutablePackageInspection(
      { ...report, sourceLockB64: "hidden" },
      exact,
    ),
    null,
  );
});
