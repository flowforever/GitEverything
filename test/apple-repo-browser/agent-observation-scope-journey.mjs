import assert from "node:assert/strict";

export async function verifyObservationScope({
  fixture,
  send,
  evaluate,
  until,
  click,
  evidence,
}) {
  const url = new URL("agent-observation-scope-fixture.html", fixture).href;
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1000,
    height: 950,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url });
  const info = () => evaluate("window.geObservationScope?.()");
  const activity = () =>
    evaluate(
      `(()=>{const e=document.querySelector('section[aria-label="Exact worktree activity"]');return e?{text:e.innerText,editing:!!e.querySelector("[data-agent-edit-pulse]"),switch:e.querySelector('[role=switch][data-agent-follow-control]')?.getAttribute("aria-checked")??null}:null})()`,
    );
  const scopeCalls = async () =>
    (await info()).calls
      .filter((x) => x.command === "agent_progress_set_scope")
      .map((x) => x.args);
  await until(async () => {
    const a = await activity();
    return a?.editing && a.text.includes("Editing in this worktree");
  }, "verified actual initial worktree edit");
  await click(
    "document.querySelector('section[aria-label=\"Exact worktree activity\"] summary')",
  );
  await until(
    async () => (await activity())?.switch === "true",
    "actual Follow latest enabled",
  );
  await click(
    'document.querySelector(\'section[aria-label="Exact worktree activity"] [role="switch"][data-agent-follow-control]\')',
  );
  await until(
    async () => (await activity())?.switch === "false",
    "actual Follow latest disabled",
  );
  assert.equal(
    (await activity()).editing,
    true,
    "Follow pause is not observation pause",
  );
  assert.deepEqual(
    await scopeCalls(),
    [],
    "Follow switch must not change tracking scope",
  );
  await click(
    "document.querySelector('button[aria-label=\"Stop tracking: Fixture project\"]')",
  );
  await until(async () => {
    const a = await activity();
    return a && a.text === "" && !a.editing && (await info()).scope === false;
  }, "actual tracking paused, activity retired");
  assert.deepEqual(await scopeCalls(), [
    { repoPath: "/fixture/project", enabled: false },
  ]);
  // Allow the existing 1.5s activity poll to cross while disabled; no late
  // pending event may fabricate an Editing pulse after scope is withdrawn.
  await new Promise((resolve) => setTimeout(resolve, 1700));
  const paused = await info();
  assert.ok(
    paused.calls.some(
      (x) =>
        x.command === "agent_progress_read" &&
        x.repoPath === "/fixture/project-linked" &&
        !x.scope &&
        x.events.length === 0,
    ),
    "actual disabled scope read returned no events",
  );
  assert.ok(
    paused.calls.some(
      (x) =>
        x.command === "agent_progress_read" &&
        x.repoPath === "/fixture/project-linked" &&
        x.scope &&
        x.events[0]?.toolUseId === "before-pause" &&
        x.events[0].status === "pending",
    ),
    "actual initial scope read carried pending event",
  );
  assert.equal((await activity()).editing, false);
  assert.equal((await activity()).text, "");
  await click(
    "document.querySelector('button[aria-label=\"Track repository: Fixture project\"]')",
  );
  await until(async () => {
    const a = await activity();
    return a?.editing && a.text.includes("Editing in this worktree");
  }, "fresh actual activity after scope resume");
  assert.deepEqual(await scopeCalls(), [
    { repoPath: "/fixture/project", enabled: false },
    { repoPath: "/fixture/project", enabled: true },
  ]);
  await click(
    "document.querySelector('section[aria-label=\"Exact worktree activity\"] summary')",
  );
  await until(
    async () => (await activity())?.switch === "false",
    "tracking resume does not silently turn Follow latest on",
  );
  assert.equal((await activity()).editing, true);
  const resumed = await info();
  assert.ok(
    resumed.calls.some(
      (x) =>
        x.command === "agent_progress_read" &&
        x.repoPath === "/fixture/project-linked" &&
        x.scope &&
        x.events.length === 1 &&
        x.events[0].toolUseId === "after-resume" &&
        x.events[0].status === "pending",
    ),
    "fresh exact checkout event reached production reader after resume",
  );
  await until(
    async () => {
      const a = await activity();
      return a && !a.editing && a.text.includes("Recent agent activity");
    },
    "actual completed report retires edit pulse",
    15000,
  );
  const finished = await info();
  assert.ok(
    finished.calls.some(
      (x) =>
        x.command === "agent_progress_read" &&
        x.repoPath === "/fixture/project-linked" &&
        x.scope &&
        x.events.length === 1 &&
        x.events[0].toolUseId === "after-resume" &&
        x.events[0].status === "reported",
    ),
    "exact resumed event completed",
  );
  assert.equal(finished.violation, "");
  assert.deepEqual(await scopeCalls(), [
    { repoPath: "/fixture/project", enabled: false },
    { repoPath: "/fixture/project", enabled: true },
  ]);
  const resumeIndex = finished.calls.findIndex(
    (x) => x.command === "agent_progress_set_scope" && x.args.enabled === true,
  );
  assert.ok(
    finished.calls
      .slice(resumeIndex + 1)
      .filter((x) => x.command === "agent_progress_read")
      .every(
        (x) =>
          x.repoPath === "/fixture/project-linked" &&
          x.events.every((event) => event.toolUseId === "after-resume"),
      ),
    "old before-pause event was not replayed after new exact scope",
  );
  assert.equal(
    (await activity()).text.includes("Editing in this worktree"),
    false,
  );
  console.log("Current WT004 scope trace", JSON.stringify(finished));
  evidence(
    "GE-WT-004",
    "actual-observation-scope-stop-resume-distinct-from-follow-switch",
    "synthetic-IPC-real-Chromium",
  );
}
