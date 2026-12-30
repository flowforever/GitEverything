// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import type {
  ExtensionState,
  ExtensionSummary,
} from "@/features/extensions/api";
import { ExtensionDashboardPanel } from "@/features/extensions/ExtensionDashboardPanel";
import { PassiveExtensionShelf } from "@/features/extensions/PassiveExtensionShelf";
import {
  activeReviewProfile,
  contributionKey,
  deriveContributions,
} from "@/features/extensions/registry";
import { PASSIVE_VIEW_LOCATIONS } from "@/features/extensions/structured-view";
import { ReviewQuickRun } from "@/features/pulls/ReviewQuickRun";
import { streamAi } from "@/lib/ai/stream";
import {
  REVIEW_HABITS_OPT_IN_KEY,
  type ReviewFocus,
  SAVED_REVIEW_PROMPTS_KEY,
} from "@/lib/pulls/review-workbench";

vi.mock("@/lib/ai/stream", () => ({ streamAi: vi.fn() }));

const { listExtensions, listen, isTauri } = vi.hoisted(() => ({
  listExtensions: vi.fn(),
  listen: vi.fn(),
  isTauri: vi.fn(() => false),
}));
vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  isTauri,
}));
vi.mock("@tauri-apps/api/event", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/event")>()),
  listen,
}));
vi.mock("@/features/extensions/api", async (original) => ({
  ...(await original<typeof import("@/features/extensions/api")>()),
  listExtensions,
}));
vi.mock("@/lib/git/api", async (original) => ({
  ...(await original<typeof import("@/lib/git/api")>()),
  readAgentCommands: vi.fn(async () => []),
}));

const plugin: ExtensionSummary = {
  id: "fixture.tools",
  displayName: "Fixture tools",
  version: "1.0.0",
  publisher: "Fixture",
  source: "local-directory",
  runtimeKind: "declarative",
  digest: "a".repeat(64),
  builtIn: false,
  enabled: true,
  permissions: [],
  contributes: {
    reviewProfiles: [
      {
        id: "focus",
        title: "Fixture focus",
        prompt: "Review synthetic evidence only.",
      },
    ],
    views: [
      {
        id: "board",
        title: "Fixture dashboard",
        kind: "dashboard",
        location: "repo.tab",
        sections: [
          {
            title: "Static metadata",
            items: [{ label: "Mode", value: "<img src=x onerror=alert(1)>" }],
          },
        ],
      },
    ],
  },
};
function remotePlugin(commit: string, lockDigest: string): ExtensionSummary {
  return {
    ...plugin,
    source: "github-directory",
    lockDigest,
    sourceLock: {
      schemaVersion: 1,
      kind: "github-directory",
      canonicalURL: `https://github.com/fixture/tools/tree/${commit}`,
      signatureState: "unverified",
      pluginId: plugin.id,
      publisher: plugin.publisher,
      pluginVersion: plugin.version,
      pluginApiVersion: "1.0.0",
      packageDigest: plugin.digest,
      integrity: plugin.digest,
      integrityAlgorithm: "sha256-package",
      resolvedCommit: commit,
    },
  };
}
const registry = (
  plugins: ExtensionSummary[],
  developerMode = true,
): ExtensionState => ({ developerMode, plugins });
const ctx = {
  title: "Fixture MR",
  body: "",
  commitSubjects: [],
  repoPath: "/fixture",
  lens: "origin" as const,
  headSha: "a".repeat(40),
  comparisonKey: "fixture-comparison",
  loadDiff: async () => ({ text: "", truncated: false, files: [] }),
};

beforeEach(() => {
  listExtensions.mockReset();
  isTauri.mockReturnValue(false);
  listen.mockReset();
  localStorage.clear();
});
afterEach(cleanup);

function showReview(client: QueryClient, onRun = vi.fn()) {
  render(
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <ReviewQuickRun
          context={ctx}
          agent="codex"
          ready
          busy={false}
          onRun={onRun}
          prRef="4"
          files={3}
          advanced={false}
          onAdvanced={() => undefined}
        />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return onRun;
}

describe("declarative extension host", () => {
  it("mounts only enabled valid declarative zero-permission contributions, keyed by immutable identity", () => {
    const original = deriveContributions(registry([plugin]));
    expect(original.reviews).toHaveLength(1);
    expect(original.dashboards).toHaveLength(1);
    const identity = original.reviews[0]!.identity;
    expect(
      activeReviewProfile(registry([plugin]), identity)?.profile.prompt,
    ).toBe("Review synthetic evidence only.");
    const revised = { ...plugin, version: "1.1.0", digest: "b".repeat(64) };
    expect(
      contributionKey(
        deriveContributions(registry([revised])).reviews[0]!.identity,
      ),
    ).not.toBe(contributionKey(identity));
    expect(activeReviewProfile(registry([revised]), identity)).toBeUndefined();
    for (const state of [
      registry([], true),
      registry([plugin], false),
      registry([{ ...plugin, enabled: false }]),
      registry([
        {
          ...plugin,
          permissions: [{ capability: "git.read", scope: "repository" }],
        },
      ]),
      registry([plugin, revised]),
    ])
      expect(deriveContributions(state)).toEqual({
        reviews: [],
        dashboards: [],
        workDashboards: [],
        passiveDashboards: [],
      });
  });

  it("mounts an enabled remote contribution only with matching immutable source lock and no permissions", () => {
    const remote: ExtensionSummary = {
      ...plugin,
      source: "github-directory",
      lockDigest: "b".repeat(64),
      sourceLock: {
        schemaVersion: 1,
        kind: "github-directory",
        canonicalURL: `https://github.com/fixture/tools/tree/${"c".repeat(40)}`,
        signatureState: "unverified",
        pluginId: plugin.id,
        publisher: plugin.publisher,
        pluginVersion: plugin.version,
        pluginApiVersion: "1.0.0",
        packageDigest: plugin.digest,
        integrity: plugin.digest,
        integrityAlgorithm: "sha256-package",
        resolvedCommit: "c".repeat(40),
      },
    };
    expect(deriveContributions(registry([remote])).reviews).toHaveLength(1);
    expect(deriveContributions(registry([remote])).dashboards).toHaveLength(1);
    for (const bad of [
      { ...remote, enabled: false },
      { ...remote, lockDigest: undefined },
      {
        ...remote,
        permissions: [{ capability: "git.read", scope: "repository" }],
      },
      {
        ...remote,
        sourceLock: { ...remote.sourceLock!, packageDigest: "e".repeat(64) },
      },
    ])
      expect(deriveContributions(registry([bad]))).toEqual({
        reviews: [],
        dashboards: [],
        workDashboards: [],
        passiveDashboards: [],
      });
  });

  it("distinguishes local and remote snapshots with identical package bytes by immutable source identity", () => {
    const remote = remotePlugin("c".repeat(40), "b".repeat(64));
    const replacement = remotePlugin("d".repeat(40), "e".repeat(64));
    const identities = [plugin, remote, replacement].map(
      (snapshot) =>
        deriveContributions(registry([snapshot])).reviews[0]!.identity,
    );
    expect(new Set(identities.map(contributionKey)).size).toBe(3);
    expect(identities.map((identity) => identity.lockDigest)).toEqual([
      null,
      remote.lockDigest,
      replacement.lockDigest,
    ]);
    expect(identities.map(contributionKey).join(" ")).not.toContain("https://");
    const missing = {
      ...identities[0]!,
      lockDigest: undefined,
    } as unknown as (typeof identities)[number];
    expect(activeReviewProfile(registry([plugin]), missing)).toBeUndefined();
    for (const [index, snapshot] of [plugin, remote, replacement].entries()) {
      for (const [other, identity] of identities.entries()) {
        expect(
          Boolean(activeReviewProfile(registry([snapshot]), identity)),
        ).toBe(index === other);
      }
    }
  });

  it("does not retain a selected repository dashboard across a same-package origin replacement", () => {
    const remote = remotePlugin("c".repeat(40), "b".repeat(64));
    const replacement = remotePlugin("d".repeat(40), "e".repeat(64));
    const first = {
      ...plugin,
      id: "fixture.other",
      contributes: {
        views: [{ ...plugin.contributes.views![0]!, title: "Other dashboard" }],
      },
    };
    const { rerender } = render(
      <ExtensionDashboardPanel
        dashboards={deriveContributions(registry([first, remote])).dashboards}
        verifying={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Fixture dashboard/ }));
    expect(
      screen.getByRole("article", { name: "Fixture dashboard" }),
    ).toBeVisible();
    rerender(
      <ExtensionDashboardPanel
        dashboards={
          deriveContributions(registry([first, replacement])).dashboards
        }
        verifying={false}
      />,
    );
    expect(
      screen.getByRole("article", { name: "Other dashboard" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("article", { name: "Fixture dashboard" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Fixture dashboard/ }));
    expect(
      screen.getByRole("article", { name: "Fixture dashboard" }),
    ).toBeVisible();
  });

  it.each([
    [
      "remote-to-different-remote",
      remotePlugin("c".repeat(40), "b".repeat(64)),
      remotePlugin("d".repeat(40), "e".repeat(64)),
    ],
    ["local-to-remote", plugin, remotePlugin("c".repeat(40), "b".repeat(64))],
    ["remote-to-local", remotePlugin("c".repeat(40), "b".repeat(64)), plugin],
  ] as const)(
    "rejects stale %s review selection for identical package bytes, then permits explicit new selection",
    async (_transition, previous, replacement) => {
      listExtensions.mockResolvedValueOnce(registry([previous]));
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0 } },
      });
      const onRun = showReview(client);
      await screen.findByText("Fixture focus");
      fireEvent.click(screen.getByRole("button", { name: "Use profile" }));
      listExtensions.mockResolvedValue(registry([replacement]));
      fireEvent.click(screen.getByRole("button", { name: "Run prompt" }));
      await screen.findByText(
        "The exact extension profile is no longer available. Choose another prompt.",
      );
      expect(onRun).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Use profile" }));
      fireEvent.click(screen.getByRole("button", { name: "Run prompt" }));
      await waitFor(() =>
        expect(onRun).toHaveBeenCalledExactlyOnceWith({
          kind: "prompt",
          name: "Fixture focus",
          text: plugin.contributes.reviewProfiles![0]!.prompt,
          extension: {
            pluginId: plugin.id,
            version: plugin.version,
            digest: plugin.digest,
            lockDigest: replacement.lockDigest ?? null,
            contributionId: "focus",
            edited: false,
          },
        }),
      );
    },
  );

  it("routes all seven passive display slots with no crossed view or command", () => {
    const views = PASSIVE_VIEW_LOCATIONS.map((location, i) => ({
      id: `guide-${i}`,
      title: `Guide ${i}`,
      kind: "structured" as const,
      location,
      nodes: [
        {
          id: "progress",
          type: "progress" as const,
          label: "Fixture progress",
          value: 46,
        },
      ],
    }));
    const valid = { ...plugin, contributes: { reviewProfiles: [], views } };
    const derived = deriveContributions(registry([valid]));
    expect(derived.dashboards).toEqual([]);
    expect(derived.workDashboards).toEqual([]);
    expect(derived.passiveDashboards.map((v) => v.view.location)).toEqual(
      PASSIVE_VIEW_LOCATIONS,
    );
    const { container, rerender } = render(
      <PassiveExtensionShelf
        slot="mr.diff"
        dashboards={derived.passiveDashboards}
      />,
    );
    const details = container.querySelector("details")!;
    expect(details).not.toBeNull();
    expect(screen.queryByRole("article")).toBeNull();
    act(() => {
      details.open = true;
      fireEvent(details, new Event("toggle"));
    });
    expect(
      screen.getByRole("article", { name: "Guide 4" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("article", { name: "Guide 3" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Action" })).toBeNull();
    rerender(
      <PassiveExtensionShelf
        slot="mr.diff"
        dashboards={
          deriveContributions(registry([{ ...valid, enabled: false }]))
            .passiveDashboards
        }
      />,
    );
    expect(container.firstChild).toBeNull();
    const bad = {
      ...valid,
      contributes: {
        reviewProfiles: [],
        views: [
          {
            ...views[4],
            nodes: [
              {
                id: "action",
                type: "button",
                label: "Action",
                commandId: "repo.changes",
                enabled: true,
              },
            ],
          },
        ],
      },
    } as unknown as ExtensionSummary;
    expect(deriveContributions(registry([bad])).passiveDashboards).toEqual([]);
  });

  it("partitions exact My Work and repository slots and never mounts the other slot even with mixed host input", () => {
    const work = {
      ...plugin.contributes.views![0]!,
      id: "work-guide",
      title: "Work guide",
      location: "myWork.queue" as const,
    };
    const both = deriveContributions(
      registry([
        {
          ...plugin,
          contributes: {
            ...plugin.contributes,
            views: [...plugin.contributes.views!, work],
          },
        },
      ]),
    );
    expect(both.dashboards.map((entry) => entry.view.location)).toEqual([
      "repo.tab",
    ]);
    expect(both.workDashboards.map((entry) => entry.view.location)).toEqual([
      "myWork.queue",
    ]);
    const mixed = [...both.dashboards, ...both.workDashboards];
    const { rerender } = render(
      <ExtensionDashboardPanel dashboards={mixed} verifying={false} />,
    );
    expect(
      screen.getByRole("article", { name: "Fixture dashboard" }),
    ).toBeVisible();
    expect(screen.queryByText("Work guide")).toBeNull();
    rerender(
      <ExtensionDashboardPanel
        dashboards={mixed}
        verifying={false}
        surface="myWork"
      />,
    );
    expect(screen.getByRole("article", { name: "Work guide" })).toBeVisible();
    expect(screen.queryByText("Fixture dashboard")).toBeNull();
  });

  it("renders dashboard data as text only and removes revoked or verifying content", () => {
    const second = {
      ...plugin,
      id: "fixture.other",
      displayName: "Another fixture",
      contributes: {
        views: [
          { ...plugin.contributes.views![0]!, title: "Another dashboard" },
        ],
      },
    };
    const both = deriveContributions(registry([plugin, second])).dashboards;
    const { rerender, container } = render(
      <ExtensionDashboardPanel dashboards={both} verifying={false} />,
    );
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeVisible();
    expect(container.querySelector("img")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Another dashboard/ }));
    expect(
      screen.getByRole("article", { name: "Another dashboard" }),
    ).toBeVisible();
    rerender(
      <ExtensionDashboardPanel
        dashboards={deriveContributions(registry([plugin])).dashboards}
        verifying={false}
      />,
    );
    expect(
      screen.queryByRole("article", { name: "Another dashboard" }),
    ).toBeNull();
    expect(
      screen.getByRole("article", { name: "Fixture dashboard" }),
    ).toBeVisible();
    rerender(<ExtensionDashboardPanel dashboards={both} verifying />);
    expect(screen.queryByRole("article")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Checking extension registry",
    );
    rerender(<ExtensionDashboardPanel dashboards={[]} verifying={false} />);
    expect(screen.getByText("No enabled repository dashboards.")).toBeVisible();
  });

  it("loads an editable profile without running, then revalidates exact digest before an explicit user run", async () => {
    listExtensions.mockResolvedValue(registry([plugin]));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const onRun = showReview(client);
    await screen.findByText("Fixture focus");
    fireEvent.click(screen.getByRole("button", { name: "Use profile" }));
    expect(onRun).not.toHaveBeenCalled();
    expect(
      screen.getByRole("region", { name: "Host context" }),
    ).toHaveTextContent("Changed files3");
    expect(screen.getByRole("textbox", { name: "Review focus" })).toHaveValue(
      plugin.contributes.reviewProfiles![0]!.prompt,
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Review focus" }), {
      target: { value: "Explicit edited fixture focus" },
    });
    const before = listExtensions.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Run prompt" }));
    await waitFor(() =>
      expect(onRun).toHaveBeenCalledExactlyOnceWith({
        kind: "prompt",
        name: "Fixture focus",
        text: "Explicit edited fixture focus",
        extension: {
          pluginId: plugin.id,
          version: plugin.version,
          digest: plugin.digest,
          lockDigest: null,
          contributionId: "focus",
          edited: true,
        },
      }),
    );
    expect(listExtensions.mock.calls.length).toBeGreaterThan(before);
  });

  it("invalidates the host registry on a Core change event and removes contributions", async () => {
    isTauri.mockReturnValue(true);
    let changed: (() => void) | undefined;
    const unlisten = vi.fn();
    listen.mockImplementation(async (_event, handler) => {
      changed = handler;
      return unlisten;
    });
    listExtensions.mockResolvedValueOnce(registry([plugin]));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const onRun = showReview(client);
    await screen.findByText("Fixture focus");
    fireEvent.click(screen.getByRole("button", { name: "Use profile" }));
    expect(listen).toHaveBeenCalledWith(
      "extensions-registry-changed",
      expect.any(Function),
    );
    listExtensions.mockResolvedValue(registry([{ ...plugin, enabled: false }]));
    changed?.();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Use profile" })).toBeNull(),
    );
    expect(screen.queryByRole("region", { name: "Host context" })).toBeNull();
    await screen.findByText(
      "The exact extension profile is no longer available. Choose another prompt.",
    );
    expect(onRun).not.toHaveBeenCalled();
    cleanup();
    await waitFor(() => expect(unlisten).toHaveBeenCalled());
  });

  it("refuses stale selected profiles when the fresh registry disables or replaces them", async () => {
    listExtensions.mockResolvedValueOnce(registry([plugin]));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const onRun = showReview(client);
    await screen.findByText("Fixture focus");
    fireEvent.click(screen.getByRole("button", { name: "Use profile" }));
    listExtensions.mockResolvedValue(
      registry([{ ...plugin, digest: "b".repeat(64), version: "1.1.0" }]),
    );
    fireEvent.click(screen.getByRole("button", { name: "Run prompt" }));
    await screen.findByText(
      "The exact extension profile is no longer available. Choose another prompt.",
    );
    expect(onRun).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Run prompt" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "From this MR" }));
    expect(
      screen.getByRole("button", { name: "Run prompt" }),
    ).not.toHaveAttribute("aria-disabled", "true");
  });
});

describe("host declarative review profile parity", () => {
  function view(
    client: QueryClient,
    onRun: (focus: ReviewFocus) => void,
    context = ctx,
    agent = "codex",
  ) {
    return (
      <QueryClientProvider client={client}>
        <TooltipProvider>
          <ReviewQuickRun
            context={context}
            agent={agent}
            ready
            busy={false}
            onRun={onRun}
            prRef="4"
            files={3}
            advanced={false}
            onAdvanced={() => undefined}
          />
        </TooltipProvider>
      </QueryClientProvider>
    );
  }
  function newClient() {
    return new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
  }
  it("selected extension context retires on A to B to A comparison switch until explicit reselection", async () => {
    listExtensions.mockResolvedValue(registry([plugin]));
    const onRun = vi.fn();
    const client = newClient();
    const { rerender } = render(view(client, onRun));
    await screen.findByText("Fixture focus");
    fireEvent.click(screen.getByRole("button", { name: "Use profile" }));
    expect(screen.getByRole("region", { name: "Host context" })).toBeVisible();
    rerender(
      view(client, onRun, {
        ...ctx,
        comparisonKey: "fixture-comparison-B",
        headSha: "b".repeat(40),
      }),
    );
    expect(screen.queryByRole("region", { name: "Host context" })).toBeNull();
    rerender(view(client, onRun, ctx));
    expect(screen.queryByRole("region", { name: "Host context" })).toBeNull();
    expect(screen.getByRole("button", { name: "Run prompt" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Use profile" }));
    expect(screen.getByRole("region", { name: "Host context" })).toBeVisible();
    expect(onRun).not.toHaveBeenCalled();
  });

  it("legacy built-in MR suggestion remains byte-identical and explicit even when extension loading fails", async () => {
    listExtensions.mockRejectedValue(new Error("registry unavailable"));
    const onRun = vi.fn();
    render(
      view(newClient(), onRun, { ...ctx, title: "permission test cache" }),
    );
    const expected =
      "Review this MR for correctness, edge cases, regressions and missing tests. Check changed behavior against the stated intent. Report concrete findings with evidence and exact file and line. Pay extra attention to authentication and authorization boundaries.";
    expect(screen.getByText(expected)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "From this MR" }));
    expect(onRun).not.toHaveBeenCalled();
    expect(streamAi).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Use profile" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Run prompt" }));
    expect(onRun).toHaveBeenCalledExactlyOnceWith({
      kind: "prompt",
      name: "MR review",
      text: expected,
    });
    expect(localStorage.getItem(SAVED_REVIEW_PROMPTS_KEY)).toBeNull();
  });

  it("legacy saved profile requires explicit opt-in, preserves recency and feedback, and never runs when selected", async () => {
    listExtensions.mockResolvedValue(registry([plugin], false));
    const stored = JSON.stringify([
      { id: "old", name: "Old", text: "Old checklist", usedAt: 1 },
      { id: "recent", name: "Recent", text: "Recent checklist", usedAt: 5 },
    ]);
    localStorage.setItem(SAVED_REVIEW_PROMPTS_KEY, stored);
    localStorage.setItem(
      "giteverything.review-feedback",
      JSON.stringify({
        acceptedDraft: 1,
        dismissedFinding: 2,
        editedPrompt: 0,
      }),
    );
    const onRun = vi.fn();
    render(view(newClient(), onRun));
    const habits = screen.getByRole("button", {
      name: "From my saved prompts",
    });
    expect(habits).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(habits);
    expect(screen.queryByText(/Recent checklist\nPrioritize/)).toBeNull();
    expect(localStorage.getItem(REVIEW_HABITS_OPT_IN_KEY)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Review habits" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Enable personal suggestions" }),
    );
    expect(localStorage.getItem(REVIEW_HABITS_OPT_IN_KEY)).toBe("true");
    fireEvent.click(habits);
    const expected =
      "Recent checklist\nPrioritize concrete evidence and reduce false positives; state uncertainty when verification is incomplete.";
    expect(
      screen.getByText(
        (text) => text.replace(/\s+/g, " ") === expected.replace(/\s+/g, " "),
      ),
    ).toBeVisible();
    expect(onRun).not.toHaveBeenCalled();
    expect(streamAi).not.toHaveBeenCalled();
    expect(localStorage.getItem(SAVED_REVIEW_PROMPTS_KEY)).toBe(stored);
    fireEvent.click(screen.getByRole("button", { name: "Run prompt" }));
    expect(onRun).toHaveBeenCalledExactlyOnceWith({
      kind: "prompt",
      name: "My review checklist",
      text: expected,
    });
  });

  it.each(["comparison", "provider"] as const)(
    "refuses delayed external profile validation after exact %s changes in a retained component",
    async (change) => {
      listExtensions.mockResolvedValueOnce(registry([plugin]));
      const onRun = vi.fn();
      const client = newClient();
      const { rerender } = render(view(client, onRun));
      await screen.findByText("Fixture focus");
      fireEvent.click(screen.getByRole("button", { name: "Use profile" }));
      let complete!: (state: ExtensionState) => void;
      listExtensions.mockImplementationOnce(
        () =>
          new Promise<ExtensionState>((resolve) => {
            complete = resolve;
          }),
      );
      fireEvent.click(screen.getByRole("button", { name: "Run prompt" }));
      await waitFor(() =>
        expect(listExtensions.mock.calls.length).toBeGreaterThan(1),
      );
      rerender(
        view(
          client,
          onRun,
          change === "comparison"
            ? {
                ...ctx,
                headSha: "b".repeat(40),
                comparisonKey: "other-comparison",
              }
            : ctx,
          change === "provider" ? "another-provider" : "codex",
        ),
      );
      await act(async () => complete(registry([plugin])));
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Run prompt" }),
        ).toHaveAttribute("aria-disabled", "true"),
      );
      expect(onRun).not.toHaveBeenCalled();
      expect(streamAi).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "From this MR" }));
      fireEvent.click(screen.getByRole("button", { name: "Run prompt" }));
      expect(onRun).toHaveBeenCalledTimes(1);
      expect(onRun.mock.calls[0]?.[0]).not.toHaveProperty("extension");
    },
  );
});
