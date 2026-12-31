import { act, fireEvent, render, screen } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { describe, expect, it } from "vitest";
import type { ExtensionState, StructuredView } from "@/features/extensions/api";
import {
  createDynamicViewSession,
  type DynamicViewContext,
  type DynamicViewUpdate,
} from "@/features/extensions/dynamic-view-session";
import { deriveContributions } from "@/features/extensions/registry";
import { StructuredViewContent } from "@/features/extensions/StructuredViewContent";
import { structuredPlugin } from "./structured-view-fixture";

const repo: DynamicViewContext = {
  kind: "repo",
  repo: "repo-A",
  checkout: "checkout-main",
};
const registry = (): ExtensionState => ({
  developerMode: true,
  plugins: [structuredPlugin()],
});
const identity = deriveContributions(registry()).dashboards[0]!.identity;
const initialNodes = () =>
  (structuredPlugin().contributes.views![0] as StructuredView).nodes;
function setup(context: DynamicViewContext = repo) {
  const host = createDynamicViewSession();
  host.replaceAuthority({
    registryEpoch: "epoch-1",
    context,
    registry: registry(),
  });
  const lease = host.begin(identity, "session-1", "run-1")!;
  expect(lease).not.toBeNull();
  const envelope = (
    sequence = 1,
    nodes = initialNodes(),
  ): DynamicViewUpdate => ({
    ...lease,
    sequence,
    nodesJson: JSON.stringify(nodes),
  });
  return { host, lease, envelope };
}
function FixturePanel({
  host,
}: {
  host: ReturnType<typeof createDynamicViewSession>;
}) {
  const snapshot = useSyncExternalStore(host.subscribe, host.getSnapshot);
  // Fixture only: no onAction even for allowed installed button. Guest event
  // dispatch requires an independently designed native capability boundary.
  return snapshot ? (
    <StructuredViewContent view={snapshot.view} />
  ) : (
    <p>No active dynamic view</p>
  );
}
describe("host dynamic structured view session (trusted fixture ingress only)", () => {
  it("renders bounded full replacements in the real static host renderer and retires atomically", () => {
    const { host, lease, envelope } = setup();
    render(<FixturePanel host={host} />);
    expect(screen.getByText("No active dynamic view")).toBeVisible();
    act(() => {
      expect(host.accept(lease, envelope())).toBe(true);
    });
    expect(screen.getByText("Alpha")).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveValue(45);
    expect(
      screen.getByRole("button", { name: "Open fixture History" }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "State" }));
    const next = initialNodes();
    next[0] = {
      type: "table",
      id: "rows",
      label: "New rows",
      columns: [{ id: "name", label: "Name" }],
      rows: [
        { id: "new", cells: ["New row"] },
        { id: "other", cells: ["Another row"] },
      ],
    };
    next[1] = {
      type: "progress",
      id: "progress",
      label: "Fixture progress",
      value: 91,
    };
    act(() => {
      expect(host.accept(lease, envelope(2, next))).toBe(true);
    });
    expect(screen.queryByText("Alpha")).toBeNull();
    expect(screen.getByText("New row")).toBeVisible();
    expect(screen.getByRole("progressbar")).toHaveValue(91);
    act(() => host.cancel(lease));
    expect(screen.getByText("No active dynamic view")).toBeVisible();
    expect(screen.queryByText("New row")).toBeNull();
    expect(host.accept(lease, envelope(3))).toBe(false);
  });
  it("rejects every forged authority field, stale or skipped sequence and malformed payload without replacing the last accepted snapshot", () => {
    const { host, lease, envelope } = setup();
    expect(host.accept(lease, envelope())).toBe(true);
    const before = host.getSnapshot();
    for (const patch of [
      { registryEpoch: "epoch-2" },
      { context: { ...repo, checkout: "other-checkout" } },
      { context: { ...repo, rawPath: "/private/repo" } },
      { identity: { ...identity, pluginId: "other" } },
      { identity: { ...identity, version: "2.0.0" } },
      { identity: { ...identity, digest: "b".repeat(64) } },
      { identity: { ...identity, lockDigest: "b".repeat(64) } },
      { identity: { ...identity, contributionId: "other" } },
      { identity: { ...identity, lockDigest: undefined } },
      { sessionId: "session-2" },
      { runId: "run-2" },
      { sequence: 1 },
      { sequence: 3 },
      { sequence: 2.5 },
      { sequence: NaN },
      { nodesJson: "[" },
      { nodesJson: " ".repeat(131073) },
      {
        nodesJson: JSON.stringify([
          { type: "html", id: "x", label: "X", html: "<script/>" },
        ]),
      },
      {
        nodesJson: JSON.stringify([
          { type: "progress", id: "x", label: "X", value: 101 },
        ]),
      },
      {
        nodesJson: JSON.stringify([
          {
            type: "button",
            id: "navigate",
            label: "Open fixture History",
            commandId: "repo.worktrees",
            enabled: true,
          },
        ]),
      },
      {
        nodesJson: JSON.stringify([
          {
            type: "button",
            id: "disabled",
            label: "Disabled fixture action",
            commandId: "repo.worktrees",
            enabled: true,
          },
        ]),
      },
      {
        nodesJson: JSON.stringify([
          {
            type: "button",
            id: "new",
            label: "New action",
            commandId: "repo.history",
            enabled: true,
          },
        ]),
      },
      {
        nodesJson: JSON.stringify([
          {
            type: "button",
            id: "navigate",
            label: "Deceptive label",
            commandId: "repo.history",
            enabled: true,
          },
        ]),
      },
      {
        nodesJson: JSON.stringify([
          {
            type: "checklist",
            id: "x",
            label: "Local",
            items: [{ id: "item", label: "Item", checked: false }],
          },
        ]),
      },
      { unknown: "field" },
    ]) {
      expect(
        host.accept(lease, { ...envelope(2), ...patch } as DynamicViewUpdate),
      ).toBe(false);
      expect(host.getSnapshot()).toBe(before);
    }
    expect(host.accept({ ...lease }, envelope(2))).toBe(false);
    expect(host.accept(lease, envelope(2))).toBe(true);
    expect(Object.isFrozen(host.getSnapshot()!.view.nodes[0])).toBe(true);
  });
  it("prevents old generation delivery after A→B→A context, same id run restart, cancellation and exact immutable replacement", () => {
    const { host, lease, envelope } = setup();
    expect(host.accept(lease, envelope())).toBe(true);
    host.replaceAuthority({
      registryEpoch: "epoch-1",
      context: { ...repo, checkout: "checkout-B" },
      registry: registry(),
    });
    expect(host.getSnapshot()).toBeNull();
    host.replaceAuthority({
      registryEpoch: "epoch-1",
      context: repo,
      registry: registry(),
    });
    const next = host.begin(identity, "session-1", "run-1")!;
    expect(next).not.toBe(lease);
    expect(host.accept(lease, envelope())).toBe(false);
    expect(host.accept(next, envelope())).toBe(true);
    host.cancel(lease);
    expect(host.getSnapshot()).not.toBeNull();
    host.replaceAuthority({
      registryEpoch: "epoch-2",
      context: repo,
      registry: {
        developerMode: true,
        plugins: [{ ...structuredPlugin(), digest: "b".repeat(64) }],
      },
    });
    expect(host.getSnapshot()).toBeNull();
    expect(host.begin(identity, "session-1", "run-1")).toBeNull();
    expect(host.accept(next, envelope(2))).toBe(false);
    host.replaceAuthority(null);
    expect(host.begin(identity, "session-1", "run-1")).toBeNull();
  });
  it("distinguishes remote source locks even for same package bytes and revokes before notifying subscribers", () => {
    const host = createDynamicViewSession();
    const remote = (commit: string, lockDigest: string) => {
      const plugin = structuredPlugin();
      return {
        ...plugin,
        source: "github-directory" as const,
        lockDigest,
        sourceLock: {
          schemaVersion: 1 as const,
          kind: "github-directory" as const,
          canonicalURL: `https://github.com/fixture/tools/tree/${commit}`,
          signatureState: "unverified" as const,
          pluginId: plugin.id,
          publisher: plugin.publisher,
          pluginVersion: plugin.version,
          pluginApiVersion: "1.0.0",
          packageDigest: plugin.digest,
          integrity: plugin.digest,
          integrityAlgorithm: "sha256-package" as const,
          resolvedCommit: commit,
        },
      };
    };
    const previous = {
      developerMode: true,
      plugins: [remote("a".repeat(40), "a".repeat(64))],
    };
    const replacement = {
      developerMode: true,
      plugins: [remote("b".repeat(40), "b".repeat(64))],
    };
    const first = deriveContributions(previous).dashboards[0]!.identity;
    const second = deriveContributions(replacement).dashboards[0]!.identity;
    host.replaceAuthority({
      registryEpoch: "epoch-1",
      context: repo,
      registry: previous,
    });
    expect(host.begin(identity, "session-1", "run-1")).toBeNull();
    const lease = host.begin(first, "session-1", "run-1")!;
    const envelope = {
      ...lease,
      sequence: 1,
      nodesJson: JSON.stringify(initialNodes()),
    };
    expect(host.accept(lease, envelope)).toBe(true);
    const observed: unknown[] = [];
    const unsubscribe = host.subscribe(() => {
      observed.push(
        host.getSnapshot(),
        host.accept(lease, { ...envelope, sequence: 2 }),
      );
    });
    host.replaceAuthority({
      registryEpoch: "epoch-2",
      context: repo,
      registry: replacement,
    });
    expect(observed).toEqual([null, false]);
    unsubscribe();
    expect(host.begin(first, "session-2", "run-2")).toBeNull();
    const current = host.begin(second, "session-2", "run-2")!;
    expect(
      host.accept(current, {
        ...current,
        sequence: 1,
        nodesJson: envelope.nodesJson,
      }),
    ).toBe(true);
    expect(host.accept(lease, envelope)).toBe(false);
  });
  it("scopes exact MR and Worktree bindings, and rejects unavailable or disabled declaration", () => {
    for (const context of [
      { kind: "mr", repo: "repo-A", mr: "mr-41", checkout: null },
      {
        kind: "worktree",
        repo: "repo-A",
        checkout: "checkout-2",
        worktree: "wt-42",
      },
    ] as const) {
      const { host, lease, envelope } = setup(context);
      expect(host.accept(lease, envelope())).toBe(true);
      expect(host.accept(lease, { ...envelope(2), context: repo })).toBe(false);
      host.replaceAuthority({
        registryEpoch: "epoch-2",
        context,
        registry: {
          developerMode: true,
          plugins: [{ ...structuredPlugin(), enabled: false }],
        },
      });
      expect(host.getSnapshot()).toBeNull();
      expect(host.begin(identity, "session-2", "run-2")).toBeNull();
    }
    const { host } = setup();
    for (const denied of [
      { developerMode: false, plugins: [structuredPlugin()] },
      {
        developerMode: true,
        plugins: [
          {
            ...structuredPlugin(),
            permissions: [{ capability: "ui.contribute", scope: "activeRepo" }],
          },
        ],
      },
      {
        developerMode: true,
        plugins: [structuredPlugin(), structuredPlugin()],
      },
      { developerMode: true, plugins: [] },
    ] as ExtensionState[]) {
      host.replaceAuthority({
        registryEpoch: "epoch-2",
        context: repo,
        registry: denied,
      });
      expect(host.begin(identity, "session-2", "run-2")).toBeNull();
    }
  });
});
