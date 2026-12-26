import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  checkDownloadUrl,
  validateBuild,
  validateReleasePins,
} from "./e2e-packaged-download.mjs";

const pins = JSON.parse(
  readFileSync("test/e2e/packaged/releases.json", "utf8"),
);
const baseline = JSON.parse(
  readFileSync("docs/quality/baseline/manifest.json", "utf8"),
);
const build = (r) => ({
  commit: r.commit,
  version: r.version,
  files: Object.fromEntries(
    r.assets
      .filter((a) => a.name !== "BUILD.json")
      .map((a) => [a.name, a.digest.slice(7)]),
  ),
});

test("the exact baseline pins match the previously verified release manifest", () => {
  validateReleasePins(pins, baseline);
  validateBuild(build(pins.baseline), pins.baseline);
  validateBuild(build(pins.previous), pins.previous);
});
test("wrong repo, source identity, tag, asset name or digest is rejected", () => {
  for (const mutate of [
    (p) => {
      p.repository = "other/repo";
    },
    (p) => {
      p.baseline.commit = "0".repeat(40);
    },
    (p) => {
      p.previous.tag = "fork-v0.15.109";
    },
    (p) => {
      p.previous.assets[0].name = "../BUILD.json";
    },
    (p) => {
      p.baseline.assets[0].digest = "sha256:" + "0".repeat(64);
    },
  ]) {
    const p = structuredClone(pins);
    mutate(p);
    assert.throws(() => validateReleasePins(p, baseline));
  }
  assert.throws(() => validateBuild(build(pins.previous), pins.baseline));
  const b = build(pins.baseline);
  b.files["fork-stable.json"] = "0".repeat(64);
  assert.throws(() => validateBuild(b, pins.baseline));
});
test("redirects only permit expected HTTPS GitHub asset hosts", () => {
  for (const u of [
    "https://github.com/flowforever/GitEverything/releases/download/fork-v0.15.111/BUILD.json",
    "https://release-assets.githubusercontent.com/asset",
  ])
    assert.ok(checkDownloadUrl(u));
  for (const u of [
    "http://github.com/a",
    "https://github.com.evil.test/a",
    "https://user:pass@github.com/a",
    "https://github.com:8443/a",
    "https://127.0.0.1/a",
  ])
    assert.throws(() => checkDownloadUrl(u));
});
