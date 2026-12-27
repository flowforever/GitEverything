// Real App startup + production Tauri shell-open-folder subscription and
// useOpenRepoByPath. Only the native pending-slot/event and Git response are
// synthetic; no OS menu/installer behavior is claimed here.
import assert from "node:assert/strict";

export async function verifyShellOpenJourney({
  fixture,
  send,
  evaluate,
  until,
  click,
  evidence,
}) {
  const profile = "shell-open";
  const main = "/synthetic/orbit-ui";
  const linked = main + "/.worktrees/nav";
  const cold = linked + "/src";
  const warm = main + "/src";
  const invalid = "/synthetic/not-a-repository";
  const calls = () =>
    evaluate("JSON.parse(document.documentElement.dataset.fixtureCalls||'[]')");
  const body = () => evaluate("document.body?.innerText??''");
  const disk = () =>
    evaluate(
      `JSON.parse(sessionStorage.getItem("fixture-profile-${profile}")||'null')`,
    );
  const recents = async () =>
    (await disk())?.["settings.json"]?.settings?.recentRepos ?? [];
  const tabIds = () =>
    evaluate(
      '[...document.querySelectorAll("[data-document-kind=repository]")].map(e=>e.dataset.workDocument)',
    );
  const diagnostic = async () =>
    (await calls())
      .filter(
        (c) =>
          c.command === "record_diagnostic_event" &&
          c.args?.event?.startsWith("shell_folder_"),
      )
      .map((c) => c.args);
  const validations = async () =>
    (await calls())
      .filter((c) => c.command === "validate_repo")
      .map((c) => c.args?.path);
  const takes = async () =>
    (await calls())
      .filter((c) => c.note === "synthetic-shell-slot-consumed")
      .map((c) => c.args);
  const open = async (path, fail = false) => {
    await evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-shell-open-request",{detail:${JSON.stringify({ path, fail })}}))`,
    );
  };
  const id = (path) => JSON.stringify(["repository", path]);
  const landing = async (path, branch) => {
    await until(
      async () =>
        (await evaluate(
          `!!document.querySelector("#work-repository-panel") && [...document.querySelectorAll("[data-document-kind=repository]")].some(t=>t.dataset.workDocument===${JSON.stringify(id(path))}&&t.querySelector("[role=tab]")?.getAttribute("aria-selected")==="true")`,
        )) && (await body()).includes(branch),
      "exact active repo " + path,
      30000,
    );
  };
  const noMutation = async () => {
    const actual = await calls();
    assert.equal(
      actual.filter((c) => c.note === "forbidden-mutation").length,
      0,
    );
    assert.equal(
      actual.filter((c) => c.command === "plugin:dialog|open").length,
      0,
    );
  };
  await send("Page.navigate", {
    url: fixture + "?profile=" + profile + "&mode=changes",
  });
  await until(
    async () => (await body()).includes("Git not found"),
    "cold shell request waits for Git",
    120000,
  );
  assert.deepEqual(await takes(), []);
  assert.deepEqual(await validations(), []);
  assert.deepEqual(await tabIds(), []);
  assert.deepEqual(await recents(), []);
  await click("button", "Retry");
  await landing(linked, "feat/nav");
  await until(
    async () =>
      (await diagnostic()).some(
        (c) => c.event === "shell_folder_open_requested",
      ),
    "cold open diagnostic",
  );
  assert.deepEqual(await takes(), [cold]);
  assert.deepEqual(await validations(), [cold]);
  assert.deepEqual(await tabIds(), [id(linked)]);
  assert.deepEqual(
    (await recents()).map((r) => r.path),
    [linked],
  );
  assert.ok(
    (await calls()).some(
      (c) => c.command === "git_status" && c.args?.repoPath === linked,
    ),
  );
  await noMutation();
  evidence(
    "GE-NAT-001",
    "real-shell-cold-request-waits-for-git-and-opens-exact-linked-root",
    "light/1440",
  );
  await open(warm);
  await landing(main, "master");
  await until(
    async () =>
      (await diagnostic()).filter(
        (c) => c.event === "shell_folder_open_requested",
      ).length === 2,
    "warm open diagnostic",
  );
  assert.deepEqual(await takes(), [cold, warm]);
  assert.deepEqual(await validations(), [cold, warm]);
  assert.deepEqual(new Set(await tabIds()), new Set([id(main), id(linked)]));
  assert.deepEqual(
    (await recents()).map((r) => r.path),
    [main, linked],
  );
  assert.ok(
    (await calls()).some(
      (c) => c.command === "git_status" && c.args?.repoPath === main,
    ),
  );
  // Repeat a valid request from the already-running shell. It must select
  // exactly the existing linked checkout, with no duplicate tab or recents.
  await open(cold);
  await landing(linked, "feat/nav");
  await until(
    async () =>
      (await diagnostic()).filter(
        (c) => c.event === "shell_folder_open_requested",
      ).length === 3,
    "repeated open diagnostic",
  );
  assert.deepEqual(await takes(), [cold, warm, cold]);
  assert.deepEqual(await validations(), [cold, warm, cold]);
  assert.equal((await tabIds()).length, 2);
  assert.deepEqual(new Set(await tabIds()), new Set([id(main), id(linked)]));
  assert.deepEqual(
    (await recents()).map((r) => r.path),
    [linked, main],
  );
  await noMutation();
  evidence(
    "GE-NAT-001",
    "real-shell-warm-switch-exact-root-and-repeat-deduplicates-tabs",
    "light/1440",
  );
  const originalTabs = await tabIds();
  const originalRecents = await recents();
  await open(invalid);
  await until(
    async () => (await body()).includes(invalid + " is not a git repository"),
    "actual invalid shell-folder toast",
  );
  await until(
    async () =>
      (await diagnostic()).some(
        (c) => c.event === "shell_folder_open_not_requested",
      ),
    "invalid shell diagnostic",
  );
  assert.deepEqual(await tabIds(), originalTabs);
  assert.deepEqual(await recents(), originalRecents);
  await landing(linked, "feat/nav");
  assert.deepEqual(await validations(), [cold, warm, cold, invalid]);
  await open(null, true);
  await until(
    async () =>
      (await diagnostic()).some((c) => c.event === "shell_folder_api_failed"),
    "failed shell bridge diagnostic",
  );
  assert.deepEqual(await validations(), [cold, warm, cold, invalid]);
  assert.deepEqual(await recents(), originalRecents);
  await open(null);
  await until(
    async () => (await takes()).at(-1) === null,
    "empty shell slot drained",
  );
  assert.deepEqual(await tabIds(), originalTabs);
  assert.deepEqual(await validations(), [cold, warm, cold, invalid]);
  assert.deepEqual(await recents(), originalRecents);
  assert.deepEqual(await diagnostic(), [
    { event: "shell_folder_open_started" },
    { event: "shell_folder_open_requested" },
    { event: "shell_folder_open_started" },
    { event: "shell_folder_open_requested" },
    { event: "shell_folder_open_started" },
    { event: "shell_folder_open_requested" },
    { event: "shell_folder_open_started" },
    { event: "shell_folder_open_not_requested" },
    { event: "shell_folder_api_failed" },
  ]);
  await noMutation();
  evidence(
    "GE-NAT-001",
    "real-shell-invalid-failed-empty-requests-no-navigation-or-write-private-diagnostics",
    "light/1440",
  );
}
