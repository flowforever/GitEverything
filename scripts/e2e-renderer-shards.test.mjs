import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  buildPlan,
  expectedSteps,
  fixtureProof,
  inventory,
  mergeShards,
  parseSuiteInventory,
  sealShard,
  verifyShard,
} from "./e2e-renderer-shards.mjs";

const read = (p) => JSON.parse(readFileSync(p, "utf8")),
  write = (p, x) => writeFileSync(p, JSON.stringify(x, null, 2) + "\n");
const registry = read(
    new URL("../test/e2e/catalog/renderer-assertions.json", import.meta.url),
  ),
  catalog = read(new URL("../test/e2e/catalog/cases.json", import.meta.url));
const pairs = parseSuiteInventory(
  readFileSync(
    new URL("../scripts/run-e2e-browser.mjs", import.meta.url),
    "utf8",
  ),
);
const identity = {
  sourceSha: "a".repeat(40),
  sourceTree: "b".repeat(40),
  baselineSha: "c".repeat(40),
  baselineTree: "d".repeat(40),
  productEquivalent: true,
};
const config = {
  pairs,
  registry,
  identity,
  sourceRun: "123",
  runAttempt: "2",
  profile: "daily",
  inputs: { "pnpm-lock.yaml": "e".repeat(64) },
};
const plan = buildPlan(config);
const startedAt = new Date(0).toISOString();
const step = (name) => ({
  name,
  conclusion: "passed",
  exitCode: 0,
  signal: null,
  error: null,
  timedOut: false,
  durationMs: 10,
});
const markerLines = (name) =>
  registry.checks
    .filter((c) => c.suite === name)
    .flatMap((c) =>
      c.variants.map(
        (variant) =>
          "GE_RENDERER_CHECK " +
          JSON.stringify({ id: c.id, check: c.check, variant }),
      ),
    )
    .join("\n") + "\n";
const fixtureDirs = {
  "build-fixtures": "fixtures",
  "global-workspace": "global-fixture",
  "mr-sections": "mr-sections-fixture",
};
function fixture(fn) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "ge-shards-test-"));
  const input = path.join(tmp, "input"),
    output = path.join(tmp, "output");
  mkdirSync(input);
  try {
    for (const [id, names] of Object.entries(plan.shards)) {
      const dir = path.join(input, id);
      mkdirSync(dir);
      const steps = expectedSteps(plan, id).map(step);
      for (const s of steps)
        writeFileSync(path.join(dir, s.name + ".log"), markerLines(s.name));
      for (const [producer, folder] of Object.entries(fixtureDirs)) {
        if (!steps.some((s) => s.name === producer)) continue;
        mkdirSync(path.join(dir, folder));
        writeFileSync(
          path.join(dir, folder, "fixture.html"),
          "synthetic bytes only",
        );
        write(
          path.join(dir, "fixture-proof-" + producer + ".json"),
          fixtureProof(plan, id, producer, path.join(dir, folder)),
        );
      }
      sealShard(plan, id, dir, steps, startedAt);
      assert.ok(names.length);
    }
    const merge = () => mergeShards({ plan, registry, catalog, input, output });
    const manifest = (id) => path.join(input, id, "shard-result.json");
    const mutate = (id, fn) => {
      const p = manifest(id),
        r = read(p);
      fn(r);
      write(p, r);
    };
    const reseal = (id, fn = () => {}) => {
      const r = read(manifest(id));
      fn(r.steps);
      sealShard(plan, id, path.join(input, id), r.steps, startedAt);
    };
    fn({ input, output, merge, mutate, reseal, manifest, tmp });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
test("literal runner inventory: exact all suites and registered markers; rejects missed or duplicate suites, split producers and invalid source/run", () => {
  assert.equal(plan.suites.length, pairs.length);
  assert.equal(new Set(Object.values(plan.shards).flat()).size, pairs.length);
  assert.throws(() => buildPlan({ ...config, pairs: pairs.slice(1) }));
  assert.throws(() => buildPlan({ ...config, pairs: [...pairs, pairs[0]] }));
  assert.throws(() => buildPlan({ ...config, sourceRun: "0" }));
  assert.throws(() => buildPlan({ ...config, runAttempt: "x" }));
  const altered = structuredClone(plan.shards);
  altered.lifecycle = altered.lifecycle.filter((x) => x !== "accessibility");
  altered.diff.push("accessibility");
  assert.throws(
    () => buildPlan({ ...config, shards: altered }),
    /dependency split/,
  );
  assert.throws(() => parseSuiteInventory("const fixtures = []"));
  assert.throws(() =>
    parseSuiteInventory(
      'const fixtures = [\n  ["unsafe", "../script.mjs"],\n];',
    ),
  );
});
test("synthetic full artifact assembly retains exact raw logs and compatible reports with unique suite steps", () =>
  fixture(({ merge, output, input }) => {
    const r = merge();
    assert.equal(r.conclusion, "passed");
    assert.equal(r.sourceRun, "123");
    assert.equal(r.runAttempt, "2");
    assert.equal(r.sourceSha, identity.sourceSha);
    const names = r.steps.map((x) => x.name);
    assert.equal(new Set(names).size, names.length);
    for (const [id, suites] of Object.entries(plan.shards))
      for (const n of suites) {
        assert.deepEqual(
          readFileSync(path.join(output, n + ".log")),
          readFileSync(path.join(input, id, n + ".log")),
        );
        assert.deepEqual(
          readFileSync(path.join(output, "shards", id, n + ".log")),
          readFileSync(path.join(input, id, n + ".log")),
        );
        assert.equal(r.steps.filter((s) => s.name === n).length, 1);
      }
    const evidence = read(path.join(output, "renderer-case-evidence.json"));
    assert.equal(evidence.githubRunId, "123");
    assert.equal(evidence.outcome, "subchecks-passed");
    assert.equal(
      evidence.checks.length,
      registry.checks.reduce((n, c) => n + c.variants.length, 0),
    );
    assert.ok(evidence.checks.every((x) => x.result === "passed"));
  }));
test("rejects absent, renamed, extra and duplicated artifact directories", () => {
  fixture(({ input, merge }) => {
    rmSync(path.join(input, "core"), { recursive: true });
    assert.throws(merge, /shard artifacts/);
  });
  fixture(({ input, merge }) => {
    renameSync(path.join(input, "core"), path.join(input, "wrong"));
    assert.throws(merge, /shard artifacts/);
  });
  fixture(({ input, merge }) => {
    mkdirSync(path.join(input, "extra"));
    assert.throws(merge, /shard artifacts/);
  });
});
test("rejects mismatched source/tree/identity/run/attempt/profile, shard ID or plan digest", () => {
  for (const [k, v] of [
    ["sourceSha", "1".repeat(40)],
    ["sourceTree", "2".repeat(40)],
    ["sourceIdentity", {}],
    ["sourceRun", "124"],
    ["runAttempt", "3"],
    ["profile", "weekly"],
    ["shard", "review"],
    ["planSha256", "0".repeat(64)],
  ])
    fixture(({ mutate, merge }) => {
      mutate("core", (r) => (r[k] = v));
      assert.throws(merge);
    });
});
test("rejects altered, missing, extra raw logs and duplicate/incorrect steps", () => {
  fixture(({ input, merge }) => {
    writeFileSync(path.join(input, "core", "repo.log"), "fake");
    assert.throws(merge, /inventory/);
  });
  fixture(({ input, merge }) => {
    rmSync(path.join(input, "core", "repo.log"));
    assert.throws(merge, /inventory/);
  });
  fixture(({ input, merge, reseal }) => {
    writeFileSync(path.join(input, "core", "unexpected.log"), "unexpected");
    reseal("core");
    assert.throws(merge, /unexpected root log/);
  });
  fixture(({ mutate, merge }) => {
    mutate("core", (r) => r.steps.push(r.steps[0]));
    assert.throws(merge, /step/);
  });
  fixture(({ mutate, merge }) => {
    mutate("core", (r) => (r.steps[0].exitCode = 1));
    assert.throws(merge, /exit\/status/);
  });
  fixture(({ mutate, merge }) => {
    mutate("core", (r) => (r.steps[0].timedOut = true));
    assert.throws(merge, /exit\/status/);
  });
  fixture(({ mutate, merge }) => {
    mutate("core", (r) => (r.steps[0].signal = "SIGKILL"));
    assert.throws(merge, /exit\/status/);
  });
});
test("failed or blocked suite cannot turn its printed markers into a passing aggregate", () => {
  fixture(({ reseal, merge, output }) => {
    reseal("core", (steps) =>
      Object.assign(
        steps.find((s) => s.name === "repo"),
        { conclusion: "failed", exitCode: 1 },
      ),
    );
    assert.equal(merge().conclusion, "failed");
    const r = read(path.join(output, "renderer-case-evidence.json"));
    assert.ok(
      r.checks.some((x) => x.suite === "repo" && x.result === "suite-failed"),
    );
  });
  fixture(({ reseal, merge }) => {
    reseal("core", (steps) =>
      Object.assign(
        steps.find((s) => s.name === "chrome-version"),
        { conclusion: "failed", exitCode: 1 },
      ),
    );
    assert.equal(merge().conclusion, "failed");
  });
  fixture(({ reseal, merge }) => {
    reseal("core", (steps) =>
      Object.assign(
        steps.find((s) => s.name === "repo"),
        { conclusion: "blocked", exitCode: null, error: "fixture blocked" },
      ),
    );
    assert.equal(merge().conclusion, "failed");
  });
});
test("duplicate/missing/unexpected raw markers fail despite passing process status", () => {
  for (const modify of [
    (s) => s + s,
    (s) => s.split("\n").slice(1).join("\n"),
    (s) => s + "GE_RENDERER_CHECK {}\n",
  ])
    fixture(({ input, reseal, merge }) => {
      const p = path.join(input, "core", "repo.log");
      writeFileSync(p, modify(readFileSync(p, "utf8")));
      reseal("core");
      assert.equal(merge().conclusion, "failed");
    });
});
test("same-run fixture provenance must match actual bytes/source/attempt; even resealed outer manifest cannot hide old build", () => {
  fixture(({ input, reseal, merge }) => {
    const p = path.join(input, "core", "fixtures", "fixture.html");
    writeFileSync(p, "other bytes");
    reseal("core");
    assert.throws(merge, /fixture.*mismatch/);
  });
  fixture(({ input, reseal, merge }) => {
    const p = path.join(input, "core", "fixture-proof-build-fixtures.json");
    const r = read(p);
    r.runAttempt = "1";
    write(p, r);
    reseal("core");
    assert.throws(merge, /fixture.*mismatch/);
  });
  fixture(({ input, reseal, merge }) => {
    rmSync(path.join(input, "core", "fixture-proof-build-fixtures.json"));
    reseal("core");
    assert.throws(merge, /missing same-run build proof/);
  });
});
test("artifact symlink and stale aggregate output rejected", () => {
  fixture(({ input, output, merge }) => {
    mkdirSync(output);
    writeFileSync(path.join(output, "old"), "old");
    assert.throws(merge, /output must be fresh/);
  });
  if (process.platform !== "win32")
    fixture(({ input, tmp, merge }) => {
      const bad = path.join(tmp, "outside");
      writeFileSync(bad, "other");
      symlinkSync(bad, path.join(input, "core", "link"));
      assert.throws(merge, /symlink/);
    });
});

// Verify actual independent Python audit on promoted raw logs. Legacy serial
// archive shape remains compatible; a synthetic shard plan cannot substitute
// for independently authenticated canonical shard evidence.
test("legacy raw archive remains compatible; sharded output requires independent binding", () =>
  fixture(({ merge, output }) => {
    assert.equal(merge().conclusion, "passed");
    const check = spawnSync(
      "python3",
      [
        "-c",
        `
import hashlib,importlib.util,io,json,pathlib,sys,zipfile
spec=importlib.util.spec_from_file_location("audit", "scripts/e2e-audit-admissions.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
out=pathlib.Path(sys.argv[1]);report=(out/"renderer-case-evidence.json").read_bytes()
def archive(include_shard_plan):
    content=io.BytesIO()
    with zipfile.ZipFile(content,"w") as z:
        for p in out.iterdir():
            if p.is_file() and (include_shard_plan or p.name!="renderer-shard-plan.json"):
                z.write(p,p.name)
    return content.getvalue()
legacy=archive(False);unbound=archive(True)
assert (out/"renderer-shard-plan.json").is_file()
for case in ("GE-APP-003","GE-AI-001","GE-REP-003"):
    env={"caseId":case,"level":"renderer-e2e","platform":"linux","runId":123,"testedSourceSha":"a"*40,"testedTree":"b"*40,"reportSha256":hashlib.sha256(report).hexdigest(),"reportText":report.decode()}
    m.validate_archive(dict(env,artifactSha256=hashlib.sha256(legacy).hexdigest()),legacy)
    try:
        m.validate_archive(dict(env,artifactSha256=hashlib.sha256(unbound).hexdigest()),unbound)
    except AssertionError as error:
        assert "Canonical renderer archive requires independent raw shard verification" in str(error),str(error)
    else:
        raise AssertionError("Synthetic shard plan unexpectedly accepted without independently verified raw linkage")
`,
        output,
      ],
      {
        cwd: new URL("..", import.meta.url),
        env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
        encoding: "utf8",
      },
    );
    assert.equal(check.status, 0, check.stderr);
  }));
