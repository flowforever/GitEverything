import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { seedAutoScan } from "./e2e-native-auto-scan.mjs";
import { fixtureGit } from "./e2e-native-git-gap-fixtures.mjs";

test("native scan fixture real nested main, linked and bare identities are distinct; guarded state changes rejected", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-scan-case-"));
  const repo = path.join(root, "FixtureCheckout");
  const previous = process.env.GIT_ALLOW_PROTOCOL;
  try {
    process.env.GIT_ALLOW_PROTOCOL = "file";
    mkdirSync(repo);
    fixtureGit(repo, "init", "-b", "main");
    fixtureGit(repo, "config", "user.name", "Synthetic");
    fixtureGit(repo, "config", "user.email", "fixture@example.invalid");
    fixtureGit(repo, "config", "commit.gpgsign", "false");
    writeFileSync(path.join(repo, "e2e-file.txt"), "original\n");
    fixtureGit(repo, "add", "--", "e2e-file.txt");
    fixtureGit(repo, "commit", "-m", "original fixture");
    const f = seedAutoScan(root, repo);
    assert.equal(fixtureGit(f.first, "rev-parse", "--show-toplevel"), f.first);
    assert.equal(
      fixtureGit(f.nested, "rev-parse", "--show-toplevel"),
      f.nested,
    );
    assert.equal(
      fixtureGit(
        f.linked,
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
      ),
      path.join(f.first, ".git"),
    );
    assert.equal(
      fixtureGit(f.bare, "rev-parse", "--is-bare-repository"),
      "true",
    );
    assert.equal(
      readFileSync(path.join(f.non, "sentinel.txt"), "utf8"),
      "non Git protected",
    );
    f.guard();
    assert.throws(() => seedAutoScan(root, repo));
    writeFileSync(path.join(f.linked, "native-scan.txt"), "unexpected\n");
    assert.throws(f.guard);
    writeFileSync(path.join(f.linked, "native-scan.txt"), "FixtureScanAlpha\n");
    f.guard();
  } finally {
    if (previous === undefined) delete process.env.GIT_ALLOW_PROTOCOL;
    else process.env.GIT_ALLOW_PROTOCOL = previous;
    rmSync(root, { recursive: true, force: true });
  }
});
