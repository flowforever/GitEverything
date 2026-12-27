import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fixtureGit } from "./e2e-native-git-gap-fixtures.mjs";
import {
  exactDefaultSelection,
  exactRememberedCheckout,
  otherOrigin,
  repositoryIdentityMenuSelector,
  sameOrigin,
  seedRepoIdentity,
} from "./e2e-native-repo-identity.mjs";

test("real Git identity fixture has three same-name independent checkouts, two same origin and separate port, exact linked owner", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "native-identity-unit-")),
    repo = path.join(root, "FixtureCheckout");
  const before = process.env.GIT_ALLOW_PROTOCOL;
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
    const f = seedRepoIdentity(root, repo);
    f.guard();
    assert.deepEqual(
      f.repos.map((p) => path.basename(p)),
      ["CommonRepo", "CommonRepo", "CommonRepo"],
    );
    assert.equal(
      fixtureGit(f.repos[0], "remote", "get-url", "origin"),
      fixtureGit(f.repos[1], "remote", "get-url", "origin"),
    );
    assert.notEqual(
      fixtureGit(f.repos[0], "remote", "get-url", "origin"),
      fixtureGit(f.repos[2], "remote", "get-url", "origin"),
    );
    assert.equal(
      fixtureGit(
        f.linked,
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
      ),
      path.join(f.repos[0], ".git"),
    );
    assert.throws(() => seedRepoIdentity(root, repo));
    writeFileSync(path.join(f.repos[2], "identity-proof.txt"), "unexpected");
    assert.throws(f.guard);
  } finally {
    if (before === undefined) delete process.env.GIT_ALLOW_PROTOCOL;
    else process.env.GIT_ALLOW_PROTOCOL = before;
    rmSync(root, { recursive: true, force: true });
  }
});
test("exact scoped Review default predicate rejects duplicate/missing/wrong-origin and cross-host cleared rows", () => {
  const repoPaths = ["a", "b", "c"],
    expected = { b: sameOrigin, c: otherOrigin };
  const good = [
    { path: "a" },
    { path: "b", reviewDefaultFor: sameOrigin },
    { path: "c", reviewDefaultFor: otherOrigin },
  ];
  assert.equal(exactDefaultSelection(good, repoPaths, expected), true);
  for (const rows of [
    good.slice(0, 2),
    [...good, good[2]],
    [{ path: "a", reviewDefaultFor: sameOrigin }, ...good.slice(1)],
    [good[0], good[1], { path: "c" }],
  ])
    assert.equal(exactDefaultSelection(rows, repoPaths, expected), false);
});

test("native repository menu XPath wire shape quotes role and matches exact action text", () => {
  assert.equal(repositoryIdentityMenuSelector("Use as default Review clone"), '//*[@role="menuitem" and normalize-space(.)="Use as default Review clone"]');
  assert.equal(repositoryIdentityMenuSelector("Reset Review clone to automatic"), '//*[@role="menuitem" and normalize-space(.)="Reset Review clone to automatic"]');
});

test("remembered checkout precondition requires exact unique owner and linked landing", () => {
  const valid={ one:{mainPath:"/a",path:"/linked",at:1}, other:{mainPath:"/b",path:"/b",at:2} };
  assert.equal(exactRememberedCheckout(valid,"/a","/linked"),true);
  for (const bad of [{}, {one:{...valid.one,path:"/a"}}, {one:{...valid.one,at:0}}, {...valid,duplicate:valid.one}, {one:{...valid.one,mainPath:"/b"}}])
    assert.equal(exactRememberedCheckout(bad,"/a","/linked"),false);
});
