import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateSchedules } from "./audit-e2e-schedule.mjs";
const now = Date.parse("2026-12-26T22:30:00Z");
const run = (profile, created_at, overrides = {}) => ({
  id: profile === "daily" ? 101 : 102, head_branch: "master", event: "schedule",
  display_title: "E2E regression (" + profile + ")", created_at, status: "completed", conclusion: "success",
  html_url: "https://github.com/flowforever/GitEverything/actions/runs/101", ...overrides
});
const daily = run("daily", "2026-12-26T18:24:00Z");
const weekly = run("weekly", "2026-12-26T19:54:00Z");
test("actual successful daily and weekly slots stay separate", () => assert.deepEqual(evaluateSchedules([daily, weekly], now).map((x) => x.result), ["passed", "passed"]));
test("missing weekly and manual runs never count as scheduled success", () => assert.deepEqual(evaluateSchedules([daily, { ...weekly, event: "workflow_dispatch" }], now).map((x) => x.result), ["passed", "missing"]));
test("late, pending and failed runs are not green", () => {
  assert.equal(evaluateSchedules([{ ...daily, created_at: "2026-12-26T20:20:00Z" }, weekly], now)[0].result, "late");
  assert.equal(evaluateSchedules([{ ...daily, status: "in_progress", conclusion: null }, weekly], now)[0].result, "pending");
  assert.equal(evaluateSchedules([{ ...daily, conclusion: "failure" }, weekly], now)[0].result, "failed");
});
test("within grace window, audit prior due slot rather than mislabeling a not-yet-due run", () => {
  const check = evaluateSchedules([], Date.parse("2026-12-26T18:30:00Z"));
  assert.equal(check[0].due, "2026-12-25T18:17:00.000Z");
  assert.equal(check[1].due, "2026-12-19T19:47:00.000Z");
});

test("initial deployment does not report missing historical runs or manufacture a pass", () => {
  const checks = evaluateSchedules([], Date.parse("2026-12-26T13:30:00Z"));
  assert.deepEqual(checks.map((x) => x.result), ["not-due", "not-due"]);
  assert.deepEqual(checks.map((x) => x.firstDue), ["2026-12-26T18:17:00.000Z", "2026-12-26T19:47:00.000Z"]);
  assert.ok(checks.every((x) => x.runId === null));
});
test("once grace has elapsed the first real scheduled occurrence must exist", () => {
  const checks = evaluateSchedules([], Date.parse("2026-12-26T20:18:00Z"));
  assert.deepEqual(checks.map((x) => x.result), ["missing", "not-due"]);
  assert.deepEqual(evaluateSchedules([], now).map((x) => x.result), ["missing", "missing"]);
});
test("pre-activation runs cannot establish scheduled readiness", () => {
  const old = [run("daily", "2026-12-25T18:25:00Z"), run("weekly", "2026-12-19T20:00:00Z")];
  assert.deepEqual(evaluateSchedules(old, Date.parse("2026-12-26T13:35:00Z")).map((x) => x.result), ["not-due", "not-due"]);
});

test("a failed scheduled run cannot be hidden by a later successful duplicate", () => {
  const failed = { ...daily, id: 201, conclusion: "failure" };
  const duplicate = { ...daily, id: 202, created_at: "2026-12-26T18:30:00Z" };
  assert.equal(evaluateSchedules([failed, duplicate, weekly], now)[0].result, "failed");
});

test("wrong branch or profile cannot establish actual scheduled health", () => {
  const unrelated = [
    { ...daily, head_branch: "feature" },
    { ...daily, display_title: "E2E regression (refactor-baseline)" },
    { ...daily, event: "pull_request" },
  ];
  assert.deepEqual(evaluateSchedules([...unrelated, weekly], now).map((x) => x.result), ["missing", "passed"]);
});
