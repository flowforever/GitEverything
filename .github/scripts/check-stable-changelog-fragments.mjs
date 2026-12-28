// PR-only guard: exercise the exact automatic stable release formatter on
// changed, surviving fragments. The existing general changelog validator
// still checks every file; unchanged historical fragments are not redefined.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { automaticNotes } from "./fork-stable-release.mjs";

const sha = /^[0-9a-f]{40}$/;
const git = (args, cwd) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

export function checkChangedStableFragments(base, head, cwd) {
  assert.match(base, sha);
  assert.match(head, sha);
  assert.equal(git(["rev-parse", "--verify", `${base}^{commit}`], cwd).trim(), base);
  assert.equal(git(["rev-parse", "--verify", `${head}^{commit}`], cwd).trim(), head);
  const paths = git(["diff", "--name-only", "--no-renames", "--diff-filter=ACMRT", "-z", `${base}...${head}`, "--", "changelog.d/"], cwd).split("\0").filter(Boolean);
  // The real stable formatter rejects noncanonical fragment paths. Do not
  // silently omit invalid filename variants, including nested Markdown files.
  const fragments = paths.filter((path) => path !== "changelog.d/README.md" && /\.md$/i.test(path));
  for (const path of fragments) {
    const row = git(["ls-tree", head, "--", path], cwd).trim();
    assert.match(row, /^100(?:644|755) blob [0-9a-f]{40}\t/, `Expected regular changelog fragment ${path}`);
  }
  // This is a pure formatting call: no plan/dispatch/publish, no signing,
  // no tag creation, and no GitHub API or network access.
  automaticNotes({ commit: head, version: "0.15.0", fragments }, cwd);
  return fragments;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const [base, head, ...extra] = process.argv.slice(2);
    assert.equal(extra.length, 0);
    const fragments = checkChangedStableFragments(base, head);
    console.log(`${fragments.length} changed stable changelog fragment(s), exact automatic release format valid.`);
  } catch (error) {
    console.error(`::error::Stable changelog fragment: ${error.message}`);
    process.exitCode = 1;
  }
}
