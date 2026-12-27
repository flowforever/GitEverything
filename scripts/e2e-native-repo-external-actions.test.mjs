import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createLaunchFixture,
  validLaunchReceipt,
} from "./e2e-native-repo-external-actions.mjs";

test("private real child launch captures argv/cwd and rejects wrong target, wrong cwd, duplicate fixture", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "native-external-unit-")),
    repo = path.join(root, "home", "FixtureCheckout");
  const old = process.env.GIT_ALLOW_PROTOCOL;
  try {
    process.env.GIT_ALLOW_PROTOCOL = "file";
    mkdirSync(repo, { recursive: true });
    const f = createLaunchFixture(root, repo);
    for (const mode of ["Editor", "Terminal", "Explorer"]) {
      const args = mode === "Terminal" ? ["--fixture-target", repo] : [repo];
      assert.equal(spawnSync(f[mode].program, args, { cwd: repo }).status, 0);
      assert.equal(
        validLaunchReceipt(
          mode,
          JSON.parse(readFileSync(f[mode].receipt, "utf8")),
          repo,
        ),
        true,
      );
      assert.equal(
        validLaunchReceipt(mode, { argv: ["/outside"], cwd: repo }, repo),
        false,
      );
    }
    assert.equal(
      validLaunchReceipt(
        "Terminal",
        { argv: ["--fixture-target", repo], cwd: "/wrong" },
        repo,
      ),
      false,
    );
    assert.throws(() => createLaunchFixture(root, repo));
  } finally {
    if (old === undefined) delete process.env.GIT_ALLOW_PROTOCOL;
    else process.env.GIT_ALLOW_PROTOCOL = old;
    rmSync(root, { recursive: true, force: true });
  }
});
