import { act, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { describe, expect, it } from "vitest";
import { deriveContributions } from "@/features/extensions/registry";
import { StructuredViewContent } from "@/features/extensions/StructuredViewContent";
import {
  type CoreWorktreeStatusResult,
  createWorktreeStatusViewFixture,
} from "@/features/extensions/worktree-status-view";
import { structuredPlugin } from "./structured-view-fixture";

const uiRegistry = { developerMode: true, plugins: [structuredPlugin()] };
const contribution = deriveContributions(uiRegistry).dashboards[0]!.identity;
const installed = {
  id: "fixture.rust-worktree-status",
  publisher: "Core fixture",
  version: "1.0.0",
  packageDigest: "a".repeat(64),
  componentDigest: "b".repeat(64),
  sourceLockDigest: "c".repeat(64),
  sourceLocatorDigest: "d".repeat(64),
  resolvedMaterialDigest: "e".repeat(64),
  appSourceVersion: "0.14.0",
  appBundleVersion: "3.44.1",
};
const context = {
  repository: "repo-fixture",
  worktree: "wt-fixture",
  mr: null,
  base: "a".repeat(40),
  head: "42".repeat(20),
  generation: "18446744073709551615",
};
const session = "11111111-1111-4111-8111-111111111111",
  run = "22222222-2222-4222-8222-222222222222",
  registryEpoch = "33333333-3333-4333-8333-333333333333";
const snapshot = {
  call: "17".repeat(16),
  head: context.head,
  generation: context.generation,
  staged: 2,
  unstaged: 1,
  untracked: 3,
  conflicted: 0,
};
const binding = {
  installed,
  context,
  session,
  run,
  registryEpoch,
  snapshot,
  uiRegistry,
  contribution,
  checkout: "checkout-fixture",
};
const result: CoreWorktreeStatusResult = {
  installed,
  context,
  session,
  run,
  registryEpoch,
  sequence: 1,
  summary: { snapshot, status: "dirty" },
};
function Panel({
  host,
}: {
  host: ReturnType<typeof createWorktreeStatusViewFixture>;
}) {
  const view = useSyncExternalStore(host.subscribe, host.getSnapshot);
  return view ? (
    <StructuredViewContent view={view.view} />
  ) : (
    <p>No Worktree status result</p>
  );
}
describe("normalized Core Worktree status to structured host fixture", () => {
  it("projects only independently verified bounded status/counts into the real read-only structured renderer", () => {
    const host = createWorktreeStatusViewFixture();
    const owner = host.bind(binding)!;
    expect(owner).not.toBeNull();
    render(<Panel host={host} />);
    expect(screen.getByText("No Worktree status result")).toBeVisible();
    act(() => {
      expect(host.publish(owner, result)).toBe(true);
    });
    expect(
      screen.getByRole("table", { name: "Worktree status" }),
    ).toBeVisible();
    expect(screen.getByRole("row", { name: "Status dirty" })).toBeVisible();
    expect(screen.getByRole("row", { name: "Staged 2" })).toBeVisible();
    expect(screen.getByRole("row", { name: "Unstaged 1" })).toBeVisible();
    expect(screen.getByRole("row", { name: "Untracked 3" })).toBeVisible();
    expect(screen.getByRole("row", { name: "Conflicted 0" })).toBeVisible();
    expect(screen.queryByText("Open fixture History")).toBeNull();
    expect(screen.queryByText(context.head)).toBeNull();
    expect(screen.queryByText(installed.componentDigest)).toBeNull();
    expect(host.publish(owner, result)).toBe(false);
    act(() => host.retire());
    expect(screen.getByText("No Worktree status result")).toBeVisible();
  });
  it("refuses any full executable, native context, exact request, status, epoch, session, run or sequence mismatch", () => {
    const host = createWorktreeStatusViewFixture();
    const owner = host.bind(binding)!;
    const mutations: unknown[] = [
      ...Object.keys(installed).map((key) => ({
        ...result,
        installed: { ...installed, [key]: "f".repeat(64) },
      })),
      ...Object.keys(context).map((key) => ({
        ...result,
        context: { ...context, [key]: "foreign" },
      })),
      ...Object.keys(snapshot).map((key) => ({
        ...result,
        summary: { ...result.summary, snapshot: { ...snapshot, [key]: 99 } },
      })),
      { ...result, registryEpoch: session },
      { ...result, session: run },
      { ...result, run: session },
      { ...result, sequence: 2 },
      { ...result, summary: { ...result.summary, status: "clean" } },
      { ...result, summary: { ...result.summary, status: "conflicted" } },
      { ...result, summary: { ...result.summary, guestNodes: [] } },
      { ...result, result: { status: "ok", output: [1] } },
      { ...result, context: { ...context, path: "/private" } },
      {
        ...result,
        summary: {
          snapshot: { ...snapshot, head: context.base },
          status: "dirty",
        },
      },
    ];
    for (const candidate of mutations) {
      expect(host.publish(owner, candidate as CoreWorktreeStatusResult)).toBe(
        false,
      );
      expect(host.getSnapshot()).toBeNull();
    }
    expect(host.publish(Symbol(), result)).toBe(false);
    expect(host.publish(owner, result)).toBe(true);
  });
  it("retires before notification, refuses old leased delivery even for byte-identical rebind and denies disabled UI registration", () => {
    const host = createWorktreeStatusViewFixture();
    const old = host.bind(binding)!;
    expect(host.publish(old, result)).toBe(true);
    const observations: unknown[] = [];
    const stop = host.subscribe(() =>
      observations.push(host.getSnapshot(), host.publish(old, result)),
    );
    host.retire();
    expect(observations).toEqual([null, false]);
    stop();
    const current = host.bind(binding)!;
    expect(current).not.toBe(old);
    expect(host.publish(old, result)).toBe(false);
    expect(host.publish(current, result)).toBe(true);
    expect(
      host.bind({
        ...binding,
        uiRegistry: {
          developerMode: true,
          plugins: [{ ...structuredPlugin(), enabled: false }],
        },
      }),
    ).toBeNull();
    expect(host.getSnapshot()).toBeNull();
    expect(host.publish(current, result)).toBe(false);
    expect(
      host.bind({
        ...binding,
        contribution: { ...contribution, pluginId: installed.id },
      }),
    ).toBeNull();
  });
  it("validates exact SHA width, decimal u64 without precision loss and bounded count sum before binding, and derives clean/conflict independently", () => {
    const host = createWorktreeStatusViewFixture();
    for (const bad of [
      {
        ...binding,
        context: { ...context, generation: "18446744073709551616" },
      },
      { ...binding, context: { ...context, generation: "01" } },
      {
        ...binding,
        context: { ...context, head: "0".repeat(context.head.length) },
      },
      { ...binding, context: { ...context, base: "a".repeat(64) } },
      { ...binding, snapshot: { ...snapshot, call: "0".repeat(32) } },
      { ...binding, snapshot: { ...snapshot, staged: 4096 } },
      { ...binding, snapshot: { ...snapshot, staged: 1.5 } },
      { ...binding, snapshot: { ...snapshot, conflicted: -1 } },
      { ...binding, registryEpoch: "not-uuid" },
    ])
      expect(host.bind(bad)).toBeNull();
    for (const [next, expected] of [
      [
        { ...snapshot, staged: 0, unstaged: 0, untracked: 0, conflicted: 0 },
        "clean",
      ],
      [{ ...snapshot, conflicted: 1 }, "conflicted"],
    ] as const) {
      const owner = host.bind({ ...binding, snapshot: next })!;
      expect(owner).not.toBeNull();
      expect(
        host.publish(owner, {
          ...result,
          summary: { snapshot: next, status: expected },
        }),
      ).toBe(true);
      expect(JSON.stringify(host.getSnapshot()!.view.nodes)).toContain(
        expected,
      );
    }
  });
});
