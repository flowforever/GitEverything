import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

// Keep the approved reference set and binding entry points present; rendering
// and geometry remain the production-component browser fixtures' responsibility.
test("design contract has the complete approved Vertical/Compact reference set", () => {
  const doc = read("design.md");
  const surfaces = ["mywork", "repositories", "repo-changes", "repo-pulls", "repo-worktrees", "repo-tags", "repo-history", "mr-conversation", "mr-commits", "mr-files", "mr-review"];
  const expected = surfaces.flatMap((surface) => ["vertical", "compact"].map((layout) => `user-manual/assets/design-reference/${surface}-${layout}.webp`));
  const links = [...doc.matchAll(/\]\((user-manual\/assets\/design-reference\/[^)]+\.webp)\)/g)].map((match) => match[1]);
  assert.deepEqual(links.sort(), expected.sort());
  for (const file of expected) assert.ok(statSync(path.join(root, file)).size > 0, file);
  for (const guide of ["AGENTS.md", "CLAUDE.md"]) assert.match(read(guide), /\(design\.md\)/);
  assert.match(read(".github/workflows/frontend.yml"), /GE_TITLEBAR_CONFIRM_DIR:/);
});
