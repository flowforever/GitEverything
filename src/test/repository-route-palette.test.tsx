import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type ExtensionState,
  type ExtensionSummary,
  extensionKey,
  type StructuredView,
} from "@/features/extensions/api";
import { useRepositoryDashboardPalette } from "@/features/extensions/dashboard-palette";
import { deriveContributions } from "@/features/extensions/registry";
import {
  dispatchRepositoryRouteEntry,
  useRepositoryRoutePalette,
  useRepositoryRoutePaletteEntries,
} from "@/features/extensions/repository-route-palette";
import {
  CommandPalette,
  useCommandPalette,
} from "@/features/shortcuts/CommandPalette";
import { useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useUiStore } from "@/lib/stores/ui";
import { structuredPlugin } from "./structured-view-fixture";

const { listExtensions } = vi.hoisted(() => ({ listExtensions: vi.fn() }));
vi.mock("@/features/extensions/api", async (original) => ({
  ...(await original<typeof import("@/features/extensions/api")>()),
  listExtensions,
}));
const repo = "/fixture/repo";
const initialUi = useUiStore.getState();
const plugin = structuredPlugin();
const base = (plugins: ExtensionSummary[] = [plugin]): ExtensionState => ({
  developerMode: true,
  plugins,
});
const navigate = vi.fn(),
  dashboardOpen = vi.fn(),
  builtIn = vi.fn();
function setup(state = base()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(extensionKey, state);
  const dashboards = deriveContributions(state).dashboards;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  function useOwned(extra = false) {
    useRepositoryRoutePalette({ repo, enabled: true, dashboards, navigate });
    useRepositoryRoutePalette({ repo, enabled: extra, dashboards, navigate });
    return useRepositoryRoutePaletteEntries();
  }
  return { client, dashboards, wrapper, useOwned };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function update<T>(fn: () => T) {
  let result!: T;
  act(() => {
    result = fn();
  });
  return result;
}
beforeEach(() => {
  listExtensions.mockReset();
  navigate.mockReset();
  dashboardOpen.mockReset();
  builtIn.mockReset();
  useUiStore.setState({
    view: "repo",
    repoPath: repo,
    repoTab: "changes",
    navHiddenTabs: [],
    workDocuments: { documents: [], activeId: "document-a" },
    repositorySourceFocus: null,
  });
});
afterEach(() => {
  cleanup();
  useUiStore.setState(initialUi);
});
describe("declarative Repo route projection in the command palette", () => {
  it("keyboard searches/activates an exact declared route beside existing dashboard and built-in; disabled button absent", async () => {
    const s = setup();
    listExtensions.mockResolvedValue(base());
    function Host() {
      const palette = useCommandPalette();
      useHotkeyAction("show-help", builtIn);
      useRepositoryDashboardPalette({
        repo,
        enabled: true,
        dashboards: s.dashboards,
        open: dashboardOpen,
      });
      useRepositoryRoutePalette({
        repo,
        enabled: true,
        dashboards: s.dashboards,
        navigate,
      });
      return (
        <>
          <button type="button" onClick={palette.show}>
            Open palette
          </button>
          <CommandPalette
            open={palette.open}
            onOpenChange={palette.onOpenChange}
            origin={palette.origin}
          />
        </>
      );
    }
    render(<Host />, { wrapper: s.wrapper });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Open palette" }));
    const search = await screen.findByRole("textbox", {
      name: "Search commands",
    });
    expect(
      screen.getByRole("button", {
        name: /Fixture structured view.*Extension/,
      }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: /Open user guide/ }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: /Disabled fixture action/ }),
    ).toBeNull();
    await user.type(search, "Open fixture History");
    const row = screen.getByRole("button", {
      name: /Open fixture History.*Host destination: Repository History.*Fixture structured.*fixture.structured/,
    });
    expect(row).toBeVisible();
    expect(row.querySelector("kbd")).toBeNull();
    await user.keyboard("{Enter}");
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledExactlyOnceWith("history"),
    );
    expect(listExtensions).toHaveBeenCalledTimes(1);
    expect(dashboardOpen).not.toHaveBeenCalled();
    expect(builtIn).not.toHaveBeenCalled();
  });
  it("denies cloned and duplicate pending rows; a finished row cannot be replayed", async () => {
    const s = setup(),
      h = renderHook(() => s.useOwned(), { wrapper: s.wrapper });
    const entry = h.result.current[0]!;
    expect(h.result.current).toHaveLength(1);
    expect(entry.route).toBe("repo.history");
    expect(await dispatchRepositoryRouteEntry({ ...entry })).toBe(false);
    const d = deferred<ExtensionState>();
    listExtensions.mockReturnValue(d.promise);
    const first = dispatchRepositoryRouteEntry(entry);
    expect(await dispatchRepositoryRouteEntry(entry)).toBe(false);
    await act(async () => {
      d.resolve(base());
      expect(await first).toBe(true);
    });
    expect(await dispatchRepositoryRouteEntry(entry)).toBe(false);
    expect(navigate).toHaveBeenCalledExactlyOnceWith("history");
    expect(listExtensions).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["disabled", base([{ ...plugin, enabled: false }])],
    ["uninstalled", base([])],
    [
      "replaced",
      base([{ ...plugin, version: "1.0.1", digest: "b".repeat(64) }]),
    ],
    [
      "permissions",
      base([
        {
          ...plugin,
          permissions: [{ capability: "snapshot.read", scope: "activeRepo" }],
        },
      ]),
    ],
    ["developer mode", { ...base(), developerMode: false }],
    ["collision", { ...base(), passiveSlotConflicts: [plugin] }],
  ] as const)("denies fresh %s state, no navigation", async (_label, fresh) => {
    const s = setup(),
      h = renderHook(() => s.useOwned(), { wrapper: s.wrapper });
    const entry = h.result.current[0]!;
    listExtensions.mockResolvedValue(fresh);
    await act(async () => {
      expect(await dispatchRepositoryRouteEntry(entry)).toBe(false);
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(listExtensions).toHaveBeenCalledTimes(1);
  });
  it("hides invalidated/disabled/uninstalled/replaced rows immediately and never retries old row", async () => {
    const s = setup(),
      h = renderHook(() => s.useOwned(), { wrapper: s.wrapper });
    const entry = h.result.current[0]!;
    update(
      () =>
        void s.client.invalidateQueries({
          queryKey: extensionKey,
          exact: true,
          refetchType: "none",
        }),
    );
    expect(h.result.current).toEqual([]);
    expect(await dispatchRepositoryRouteEntry(entry)).toBe(false);
    update(() => s.client.setQueryData(extensionKey, base()));
    expect(h.result.current).toHaveLength(1);
    expect(h.result.current[0]).not.toBe(entry);
    update(() =>
      s.client.setQueryData(
        extensionKey,
        base([{ ...plugin, enabled: false }]),
      ),
    );
    expect(h.result.current).toEqual([]);
    update(() => s.client.setQueryData(extensionKey, base([])));
    expect(h.result.current).toEqual([]);
    update(() =>
      s.client.setQueryData(
        extensionKey,
        base([{ ...plugin, digest: "b".repeat(64) }]),
      ),
    );
    expect(h.result.current).toEqual([]);
    expect(listExtensions).not.toHaveBeenCalled();
  });
  it.each(["repo", "tab", "document", "source-focus", "cache"] as const)(
    "retires exact pending row after %s A→B→A even if final context matches",
    async (kind) => {
      const s = setup(),
        h = renderHook(() => s.useOwned(), { wrapper: s.wrapper });
      const entry = h.result.current[0]!;
      const d = deferred<ExtensionState>();
      listExtensions.mockReturnValue(d.promise);
      const pending = dispatchRepositoryRouteEntry(entry);
      update(() => {
        if (kind === "repo") {
          useUiStore.setState({ repoPath: "/fixture/other" });
          useUiStore.setState({ repoPath: repo });
        }
        if (kind === "tab") {
          useUiStore.setState({ repoTab: "worktrees" });
          useUiStore.setState({ repoTab: "changes" });
        }
        if (kind === "document") {
          useUiStore.setState({
            workDocuments: { documents: [], activeId: "document-b" },
          });
          useUiStore.setState({
            workDocuments: { documents: [], activeId: "document-a" },
          });
        }
        if (kind === "source-focus") {
          useUiStore.setState({
            repositorySourceFocus: { id: "other", epoch: 2 },
          });
          useUiStore.setState({ repositorySourceFocus: null });
        }
        if (kind === "cache") {
          s.client.setQueryData(extensionKey, base([]));
          s.client.setQueryData(extensionKey, base());
        }
      });
      expect(h.result.current[0]).not.toBe(entry);
      await act(async () => {
        d.resolve(base());
        expect(await pending).toBe(false);
      });
      expect(navigate).not.toHaveBeenCalled();
      expect(await dispatchRepositoryRouteEntry(entry)).toBe(false);
    },
  );
  it("hidden target or two mounted owners fail closed; owner cleanup cannot replay old row", async () => {
    const s = setup(),
      h = renderHook(({ extra }) => s.useOwned(extra), {
        wrapper: s.wrapper,
        initialProps: { extra: false },
      });
    const entry = h.result.current[0]!;
    update(() => useUiStore.setState({ navHiddenTabs: ["history"] }));
    expect(h.result.current).toEqual([]);
    update(() => useUiStore.setState({ navHiddenTabs: [] }));
    expect(h.result.current).toHaveLength(1);
    h.rerender({ extra: true });
    expect(h.result.current).toEqual([]);
    expect(await dispatchRepositoryRouteEntry(entry)).toBe(false);
    h.rerender({ extra: false });
    const fresh = h.result.current[0]!;
    h.unmount();
    expect(await dispatchRepositoryRouteEntry(fresh)).toBe(false);
    expect(listExtensions).not.toHaveBeenCalled();
  });
  it("same digest but different immutable remote source, changed button, and native read failure deny", async () => {
    const remote = (commit: string, lockDigest: string): ExtensionSummary => ({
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
    });
    const original = remote("b".repeat(40), "c".repeat(64));
    const s = setup(base([original])),
      h = renderHook(() => s.useOwned(), { wrapper: s.wrapper });
    expect(h.result.current).toHaveLength(1);
    listExtensions.mockResolvedValueOnce(
      base([remote("d".repeat(40), "e".repeat(64))]),
    );
    await act(async () => {
      expect(await dispatchRepositoryRouteEntry(h.result.current[0]!)).toBe(
        false,
      );
    });
    const changed = structuredClone(original);
    const view = changed.contributes.views![0] as StructuredView;
    const node = view.nodes.find(
      (n) => n.type === "button" && n.id === "navigate",
    );
    if (node?.type !== "button") throw Error("fixture route missing");
    node.label = "Changed label";
    listExtensions.mockResolvedValueOnce(base([changed]));
    await act(async () => {
      expect(await dispatchRepositoryRouteEntry(h.result.current[0]!)).toBe(
        false,
      );
    });
    listExtensions.mockRejectedValueOnce(
      new Error("native registry unavailable"),
    );
    await act(async () => {
      expect(await dispatchRepositoryRouteEntry(h.result.current[0]!)).toBe(
        false,
      );
    });
    expect(navigate).not.toHaveBeenCalled();
    expect(listExtensions).toHaveBeenCalledTimes(3);
  });
  it("cross-plugin labels remain distinct, no passive, nested or arbitrary route declaration contributes", () => {
    const other = {
      ...structuredPlugin(),
      id: "other.structured",
      displayName: "Other",
      publisher: "other",
    };
    const invalid = structuredPlugin();
    const view = invalid.contributes.views![0] as StructuredView;
    const malicious = {
      ...invalid,
      id: "bad.structured",
      publisher: "bad",
      contributes: {
        views: [
          {
            ...view,
            nodes: [
              {
                type: "button",
                id: "bad",
                label: "Bad",
                commandId: "git.commit",
                enabled: true,
              },
            ],
          },
        ],
      },
    } as unknown as ExtensionSummary;
    const mywork = {
      ...structuredPlugin("myWork.queue"),
      id: "mywork.structured",
      publisher: "mywork",
    };
    const s = setup(base([plugin, other, malicious, mywork])),
      h = renderHook(() => s.useOwned(), { wrapper: s.wrapper });
    expect(h.result.current).toHaveLength(2);
    expect(new Set(h.result.current.map((e) => e.key)).size).toBe(2);
    expect(new Set(h.result.current.map((e) => e.pluginId))).toEqual(
      new Set([plugin.id, other.id]),
    );
  });
});
