import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BACKEND_CHECKS, evaluateBackend } from "./e2e-backend-contract.mjs";

const names = [...new Set(Object.values(BACKEND_CHECKS).flat())];
const lines = names.map((n) => `test ${n} ... ok`);
const summary = `test result: ok. ${names.length} passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.42s`;
const valid = [...lines, summary].join("\n");
test("backend evidence requires exact full Cargo suite and all actual named Rust checks", () => {
  assert.equal(evaluateBackend(valid, 0).outcome, "subchecks-passed");
  assert.equal(
    evaluateBackend(valid.replace(/\n/g, "\r\n"), 0).outcome,
    "subchecks-passed",
  );
  assert.equal(evaluateBackend(valid, 1).outcome, "failed");
  assert.equal(evaluateBackend(valid, null).outcome, "failed");
  for (const log of [
    [...lines.slice(1), summary].join("\n"),
    [...lines, lines[0], summary].join("\n"),
    valid.replace(lines[0], lines[0].replace(" ... ok", " ... ignored")),
    valid.replace(lines[0], lines[0].replace(" ... ok", " ... FAILED")),
    valid.replace(lines[0], lines[0] + " suffix"),
    valid.replace(
      summary,
      summary.replace("0 filtered out", "10 filtered out"),
    ),
    valid.replace(
      summary,
      "test result: FAILED. 9 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.42s",
    ),
    valid.replace(
      summary,
      summary.replace(`${names.length} passed`, "1 passed"),
    ),
    lines.join("\n"),
  ])
    assert.equal(evaluateBackend(log, 0).outcome, "failed");
});

test("registered backend test names exist in the checked-in actual Rust module", () => {
  for (const [id, checks] of Object.entries(BACKEND_CHECKS)) {
    assert.equal(new Set(checks).size, checks.length, id);
  }
  for (const n of names) {
    const rust = readFileSync(
      new URL(
        n.startsWith("browser_integration::")
          ? "../src-tauri/src/browser_integration.rs"
          : "../src-tauri/src/forge/gitlab_work.rs",
        import.meta.url,
      ),
      "utf8",
    );
    const suffix = n.split("::").at(-1);
    assert.equal(
      [...rust.matchAll(new RegExp("\\bfn\\s+" + suffix + "\\s*\\(", "g"))]
        .length,
      1,
      n,
    );
  }
});
