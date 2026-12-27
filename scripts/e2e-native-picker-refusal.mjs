// Isolated native GTK chooser cancellation + non-Git directory rejection.
// Existing startup journey already verified native Open; this repeats via
// Repositories and proves cancellation/refusal cannot create a phantom Repo.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { createNativeClick } from "./e2e-native-click.mjs";
import { exactPath, fixtureSnapshot } from "./e2e-native-git-gap-fixtures.mjs";
import { assertSupplementalIsolation } from "./e2e-native-supplemental.mjs";
export async function testNativePickerRefusal({
  api,
  dom,
  until,
  repo,
  out,
  record,
}) {
  assertSupplementalIsolation();
  const home = path.join(process.env.GE_NATIVE_DIR, "home");
  assert.equal(repo, path.join(home, "FixtureCheckout"));
  exactPath(repo);
  exactPath(path.join(repo, ".git"));
  const invalid = path.join(home, "FixtureNonRepository");
  assert.ok(!existsSync(invalid));
  mkdirSync(invalid);
  const sentinel = path.join(invalid, "sentinel.txt");
  writeFileSync(sentinel, "protected non-repository fixture\n");
  const before = fixtureSnapshot(repo, "e2e-file.txt");
  const guard = () => {
    exactPath(invalid);
    exactPath(sentinel, false);
    assert.deepEqual(readdirSync(invalid), ["sentinel.txt"]);
    assert.equal(
      readFileSync(sentinel, "utf8"),
      "protected non-repository fixture\n",
    );
    assert.deepEqual(fixtureSnapshot(repo, "e2e-file.txt"), before);
  };
  const click = createNativeClick({
    api,
    dom,
    until,
    guard,
    label: "picker refusal",
  });
  const tab =
    "[data-work-tab=" +
    JSON.stringify(JSON.stringify(["repository", repo])) +
    "]";
  const tabs = () =>
    dom(
      "return [...document.querySelectorAll('[data-work-tab][role=tab]')].map(n=>n.getAttribute('data-work-tab'))",
    );
  const rows = () =>
    dom(
      "return [...document.querySelectorAll('[data-repo-path]')].filter(n=>n.getClientRects().length>0).map(n=>n.getAttribute('data-repo-path'))",
    );
  await click("css selector", '[data-work-tab="repositories"]');
  await until(
    async () => JSON.stringify(await rows()) === JSON.stringify([repo]),
    "exact repository list before invalid open",
  );
  const priorTabs = await tabs(),
    priorRows = await rows();
  const openButton = "//button[normalize-space(.)='Open repository']";
  const proof = async (mode) => {
    const png = Buffer.from(await api("GET", "/screenshot"), "base64");
    assert.ok(
      png.length > 1000 &&
        png
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    );
    writeFileSync(path.join(out, "native-picker-" + mode + "-after.png"), png);
    writeFileSync(
      path.join(out, "native-picker-" + mode + "-after.json"),
      JSON.stringify(
        {
          mode,
          priorRows,
          priorTabs,
          rows: await rows(),
          tabs: await tabs(),
          before,
          after: fixtureSnapshot(repo, "e2e-file.txt"),
        },
        null,
        2,
      ) + "\n",
    );
  };
  for (const mode of ["cancel", "invalid", "valid"]) {
    guard();
    const opening = click("xpath", openButton);
    opening.catch(() => {});
    await until(() => {
      const r = spawnSync(
        "xdotool",
        ["search", "--onlyvisible", "--name", "^Open repository$"],
        { encoding: "utf8", timeout: 5000 },
      );
      const ids = r.stdout.trim().split(/\s+/);
      return r.status === 0 && ids.length === 1 && ids[0];
    }, "unique native picker " + mode);
    const choice = spawnSync(
      "/usr/bin/python3",
      ["scripts/e2e-native-picker-linux.py"],
      {
        encoding: "utf8",
        timeout: 60000,
        env: { ...process.env, GE_NATIVE_PICKER_GAP_MODE: mode },
      },
    );
    writeFileSync(
      path.join(out, "native-picker-" + mode + ".log"),
      (choice.stdout ?? "") + (choice.stderr ?? ""),
    );
    assert.equal(choice.status, 0, choice.stderr);
    await opening;
    if (mode === "invalid")
      await until(
        () =>
          dom(
            "return [...document.querySelectorAll('[data-sonner-toast]')].some(n=>n.getClientRects().length>0&&n.innerText.includes(" +
              JSON.stringify(invalid + " is not a git repository.") +
              "))",
          ),
        "specific actual invalid repository refusal",
      );
    guard();
    assert.deepEqual(await tabs(), priorTabs);
    if (mode !== "valid") {
      await until(
        async () => JSON.stringify(await rows()) === JSON.stringify(priorRows),
        "exact rows unchanged after " + mode,
      );
      await proof(mode);
    } else {
      await until(
        () =>
          dom(
            "return document.querySelector(" +
              JSON.stringify(tab) +
              ")?.getAttribute('aria-selected')==='true'",
          ),
        "valid choice opens exact original tab",
      );
      await proof(mode);
    }
  }
  guard();
  record(
    "GE-REP-001",
    "actual native GTK Cancel and invalid non-repository refusal leave exact repository list and tabs unchanged; valid retry reopens exact repo",
    {
      repo,
      invalid,
      originalGitUnchanged: true,
      protectedInvalidBytes: true,
      noPhantomRepo: true,
      validRetryExactTab: true,
    },
  );
}
