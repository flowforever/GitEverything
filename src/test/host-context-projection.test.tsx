// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtensionState } from "@/features/extensions/api";
import { ExtensionDashboardPanel } from "@/features/extensions/ExtensionDashboardPanel";
import {
  projectHostContext,
  repoStatusProjection,
} from "@/features/extensions/HostContextProjection";
import { deriveContributions } from "@/features/extensions/registry";
import type { RepoStatus } from "@/lib/git/types/repo";
import { useUiStore } from "@/lib/stores/ui";
import { structuredPlugin } from "./structured-view-fixture";

const repo = "/synthetic/checkout";
const other = "/synthetic/other";
const plugin = structuredPlugin();
const work = structuredPlugin("myWork.queue");
const registry = (p = plugin): ExtensionState => ({
  developerMode: true,
  plugins: [p],
});
const status = (entries: RepoStatus["entries"]) => ({
  entries,
  branch: {} as RepoStatus["branch"],
});
const snapshot = repoStatusProjection(
  repo,
  status([
    { path: "first-private-file", staged: "added", unstaged: "modified" },
    { path: "second-private-file", staged: null, unstaged: "untracked" },
  ]),
)!;
beforeEach(() => {
  useUiStore.setState(useUiStore.getInitialState(), true);
  useUiStore.setState({ view: "repo", repoPath: repo, repoTab: "extensions" });
});
afterEach(cleanup);

describe("host-owned dynamic context projection", () => {
  it("Reduces real Core status to counts, without file names or overlapping total", () => {
    expect(snapshot).toEqual({
      kind: "repo",
      scope: repo,
      changedFiles: 2,
      staged: 1,
      unstaged: 2,
    });
    expect(JSON.stringify(snapshot)).not.toContain("private-file");
    expect(
      repoStatusProjection(
        repo,
        status([{ path: "x", staged: null, unstaged: null }]),
      ),
    ).toBeUndefined();
    const target = {
      kind: "repo" as const,
      scope: repo,
      identity: deriveContributions(registry()).dashboards[0]!.identity,
    };
    expect(
      projectHostContext(registry(), target, {
        ...snapshot,
        kind: "repo",
        scope: other,
        changedFiles: 2,
        staged: 1,
        unstaged: 2,
      }),
    ).toBeNull();
    expect(
      projectHostContext(registry(), target, {
        kind: "repo",
        scope: repo,
        changedFiles: 1,
        staged: 2,
        unstaged: 0,
      }),
    ).toBeNull();
  });

  it("renders only current Repo context beside the unchanged installed declarative view, updates and retires immediately", () => {
    const client = new QueryClient();
    const navigate = vi.fn();
    const dashboards = deriveContributions(registry()).dashboards;
    const panel = (r: ExtensionState | undefined, next = snapshot) => (
      <QueryClientProvider client={client}>
        <ExtensionDashboardPanel
          dashboards={dashboards}
          verifying={false}
          actionContext={{ kind: "repo", repoPath: repo, navigate }}
          hostRegistry={r}
          hostSnapshot={next}
        />
      </QueryClientProvider>
    );
    const { rerender, container } = render(panel(registry()));
    const summary = screen.getByRole("region", { name: "Host context" });
    expect(within(summary).getByText("Staged")).toBeVisible();
    expect(within(summary).getByText("1")).toBeVisible();
    expect(summary).not.toHaveTextContent(repo);
    expect(container).not.toHaveTextContent("first-private-file");
    expect(
      screen.getByRole("table", { name: "Fixture records" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Disabled fixture action" }),
    ).toBeDisabled();
    fireEvent.change(
      screen.getByRole("textbox", { name: "Search table: Fixture records" }),
      { target: { value: "Alpha" } },
    );
    expect(screen.getByText("Alpha")).toBeVisible();
    const updated = repoStatusProjection(repo, status([]))!;
    rerender(panel(registry(), updated));
    expect(
      within(screen.getByRole("region", { name: "Host context" })).getAllByText(
        "0",
      ),
    ).toHaveLength(3);
    expect(screen.queryByText("Zeta")).toBeNull();
    act(() => useUiStore.setState({ repoPath: other }));
    expect(screen.queryByRole("region", { name: "Host context" })).toBeNull();
    rerender(panel(undefined));
    act(() => useUiStore.setState({ repoPath: repo }));
    expect(screen.queryByRole("region", { name: "Host context" })).toBeNull();
    rerender(panel(registry({ ...plugin, digest: "b".repeat(64) })));
    expect(screen.queryByRole("region", { name: "Host context" })).toBeNull();
    rerender(
      panel(
        registry({
          ...plugin,
          permissions: [{ capability: "git.read", scope: "repo" }],
        }),
      ),
    );
    expect(screen.queryByRole("region", { name: "Host context" })).toBeNull();
    rerender(panel(registry({ ...plugin, enabled: false })));
    expect(screen.queryByRole("region", { name: "Host context" })).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("scopes My Work counts to current queue and never accepts Repo or foreign contribution identity", () => {
    useUiStore.setState({ view: "mywork", workCategory: "mine" });
    const client = new QueryClient();
    const r = registry(work);
    const dashboards = deriveContributions(r).workDashboards;
    const navigate = vi.fn();
    const panel = (queue: "mine" | "mentioned", count: number) => (
      <QueryClientProvider client={client}>
        <ExtensionDashboardPanel
          surface="myWork"
          dashboards={dashboards}
          verifying={false}
          actionContext={{ kind: "myWork", queue, navigate }}
          hostRegistry={r}
          hostSnapshot={{ kind: "myWork", scope: queue, visibleItems: count }}
        />
      </QueryClientProvider>
    );
    const { rerender } = render(panel("mine", 7));
    expect(
      within(screen.getByRole("region", { name: "Host context" })).getByText(
        "7",
      ),
    ).toBeVisible();
    act(() => useUiStore.setState({ workCategory: "mentioned" }));
    expect(screen.queryByRole("region", { name: "Host context" })).toBeNull();
    rerender(panel("mentioned", 2));
    expect(
      within(screen.getByRole("region", { name: "Host context" })).getByText(
        "2",
      ),
    ).toBeVisible();
    rerender(panel("mentioned", Number.NaN));
    expect(screen.queryByRole("region", { name: "Host context" })).toBeNull();
    const identity = deriveContributions(registry()).dashboards[0]!.identity;
    expect(
      projectHostContext(
        registry(),
        { kind: "myWork", scope: "mine", identity },
        { kind: "myWork", scope: "mine", visibleItems: 3 },
      ),
    ).toBeNull();
  });
});
