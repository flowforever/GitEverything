// Actual local/hosted browser fixture candidate only, never canonical credit.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { verifyInt004RendererLogs } from "./e2e-integration-findings-candidate-policy.mjs";

const suites = {};
for (const [suite, file] of Object.entries({
  "tools-integrations":
    "test/apple-repo-browser/tools-integrations-journey-check.mjs",
  "findings-provider": "test/apple-repo-browser/findings-provider-check.mjs",
})) {
  const run = spawnSync(process.execPath, [file], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    timeout: 180000,
    env: process.env,
  });
  const log = run.stdout ?? "";
  process.stdout.write(log);
  if (run.stderr) process.stderr.write(run.stderr);
  suites[suite] = {
    conclusion: run.status === 0 && !run.error ? "passed" : "failed",
    exitCode: run.status,
    log,
  };
}
if (process.env.GE_INT004_RAW_REPORT)
  writeFileSync(
    process.env.GE_INT004_RAW_REPORT,
    JSON.stringify(suites, null, 2) + "\n",
    { flag: "wx" },
  );
const result = verifyInt004RendererLogs(suites);
assert.equal(result.caseAdmitted, false);
console.log(JSON.stringify(result));
