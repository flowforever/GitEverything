// Audit actual GitHub runs independently of the E2E workflow itself.
// A missing/late/failed run is not evidence of a healthy nightly.
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
const HOUR = 3600000;
const DAY = 24 * HOUR;
const GRACE = 2 * HOUR;
// The schedule first entered master in PR #343, merged at this exact time.
// Historical occurrences before activation cannot have run. Do not reset this
// timestamp on subsequent workflow or baseline changes.
export const SCHEDULE_ACTIVATED_AT = Date.parse("2026-12-26T13:21:19Z");
const PROFILES = [
  { name: "daily", hour: 18, minute: 17, period: DAY },
  { name: "weekly", day: 6, hour: 19, minute: 47, period: 7 * DAY },
];

export function expectedSlot(profile, now) {
  const date = new Date(now);
  date.setUTCHours(profile.hour, profile.minute, 0, 0);
  if (profile.day !== undefined)
    date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() - profile.day + 7) % 7));
  let due = date.getTime();
  // Do not require an occurrence until its grace window elapsed.
  if (due + GRACE > now) due -= profile.period;
  return due;
}

export function evaluateSchedules(runs, now, activatedAt = SCHEDULE_ACTIVATED_AT) {
  assert.ok(Number.isFinite(activatedAt) && activatedAt <= now, "Invalid schedule activation timestamp");
  return PROFILES.map((profile) => {
    const due = expectedSlot(profile, now);
    if (due < activatedAt) {
      return { profile: profile.name, due: new Date(due).toISOString(), result: "not-due",
        firstDue: new Date(due + Math.ceil((activatedAt - due) / profile.period) * profile.period).toISOString(),
        runUrl: null, runId: null };
    }
    const matches = runs
      .filter((r) => r.event === "schedule" && r.head_branch === "master" &&
        r.display_title === "E2E regression (" + profile.name + ")" &&
        Date.parse(r.created_at) >= due &&
        Date.parse(r.created_at) < due + profile.period)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    // If duplicate schedule runs happen, none can mask a failed or cancelled run.
    const current = matches[0];
    const result = !current ? "missing"
      : Date.parse(current.created_at) > due + GRACE ? "late"
      : matches.some((r) => r.status === "completed" && r.conclusion !== "success") ? "failed"
      : current.status !== "completed" ? "pending"
      : current.conclusion === "success" ? "passed" : "failed";
    return { profile: profile.name, due: new Date(due).toISOString(), result,
      runUrl: current?.html_url ?? null, runId: current?.id ?? null };
  });
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  assert.equal(repo, "flowforever/GitEverything", "Only audit canonical GitEverything repository");
  const url = "https://api.github.com/repos/" + repo + "/actions/workflows/e2e-regression.yml/runs?event=schedule&branch=master&per_page=100";
  const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  if (process.env.GH_TOKEN) headers.Authorization = "Bearer " + process.env.GH_TOKEN;
  const reply = await fetch(url, { headers });
  if (!reply.ok) throw new Error("E2E run history unavailable: " + reply.status);
  const data = await reply.json();
  assert.ok(Array.isArray(data.workflow_runs));
  const checks = evaluateSchedules(data.workflow_runs, Date.now());
  console.log(JSON.stringify(checks, null, 2));
  // Not due is operationally normal, but never a proof of a completed run.
  if (!checks.every((r) => r.result === "passed" || r.result === "not-due")) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
