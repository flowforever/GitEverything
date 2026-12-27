import assert from "node:assert/strict";
import { test } from "node:test";
import { isTestOnlyDelta } from "./e2e-source-identity.mjs";
test("only reviewed E2E test-only paths qualify as an equivalent product",()=>{
  assert.ok(isTestOnlyDelta(["test/e2e/catalog/cases.json","scripts/run-e2e-contract.mjs","scripts/e2e-native-windows.ps1","scripts/e2e-native-picker-windows.ps1","scripts/e2e-native-macos-input-preflight.swift","scripts/e2e-native-macos-context-target.swift","test/theme-surface-probe.mjs","test/theme-surface-probe.d.mts","scripts/e2e-sec002-contract-policy.mjs","scripts/e2e-sec002-contract-policy.test.py","docs/quality/baseline/manifest.json",".github/workflows/e2e-regression.yml","src/test/checkout.test.tsx","test/apple-review-browser/check.mjs","scripts/e2e-git-003-contract-policy.mjs","scripts/e2e-wt-001-contract-policy.test.py"]));
  for(const file of ["src/features/pulls/PrContinuousFiles.tsx","src-tauri/src/git/worktree.rs","package.json","pnpm-lock.yaml",".github/workflows/fork-stable-release.yml","scripts/production.js","scripts/install.ps1","scripts/e2e-native-other.swift","scripts/e2e-sec999-contract-policy.mjs","scripts/e2e-sec002-production.mjs","src-tauri/native-input.swift","test/theme-surface-product.mjs","test/theme-surface-probe.ts","src-tauri/src/production.ps1","scripts/e2e-git-999-contract-policy.mjs","scripts/e2e-git-003-product.mjs","scripts/e2e-wt-001-contract-policy.exe"])
    assert.equal(isTestOnlyDelta(["test/e2e/catalog/cases.json",file]),false);
});
