import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CodeTodoDetailView } from "@/features/code-todos/CodeTodoDetailView";
import { CodeTodosPanel } from "@/features/code-todos/CodeTodosPanel";
import { DEFAULT_MARKERS } from "@/features/code-todos/markers";
import {
  CODE_TODOS_CONTRIBUTION,
  CODE_TODOS_ID,
  hostCodeTodos,
  useCodeTodoDetailContribution,
  useCodeTodosContribution,
} from "@/lib/extensions/code-todos-adapter";
import type { BlameLine, TodoScan } from "@/lib/git/types";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { useUiStore } from "@/lib/stores/ui";
import { installTransport } from "@/lib/transport";

// jsdom has no scroll geometry. Render the real product rows with only the
// virtualizer's viewport projection stubbed, not selection or query behavior.
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 32,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        start: index * 32,
      })),
    measureElement: () => undefined,
    scrollToIndex: () => undefined,
  }),
}));
Element.prototype.scrollIntoView ??= () => undefined;
const REPO = "/fixture/todos";
const OTHER = "/fixture/other";
const items = [
  { path: "src/a.ts", line: 2, marker: "TODO", text: "first exact comment" },
  { path: "src/a.ts", line: 4, marker: "BUG", text: "second exact comment" },
  { path: "src/b.ts", line: 1, marker: "FIXME", text: "third exact comment" },
];
const calls: Array<[string, Record<string, unknown> | undefined]> = [];
let scanFailure = false;
let blameMode: "tracked" | "untracked" | "error" | "short" = "tracked";
let textFailure = false;
const tracked: BlameLine[] = [
  {
    lineNo: 1,
    hash: "a".repeat(40),
    author: "Synthetic Author",
    time: 0,
    summary: "fixture",
    content: "const a = 1;",
  },
  {
    lineNo: 2,
    hash: "b".repeat(40),
    author: "Synthetic Author",
    time: 0,
    summary: "fixture",
    content: "// TODO: first exact comment",
  },
];
function client() {
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(["settings"], { ...DEFAULT_SETTINGS, hideAi: true });
  return q;
}
function wrapper(q: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={q}>
      <TooltipProvider>{children}</TooltipProvider>
    </QueryClientProvider>
  );
}
function scanRequest(repoPath: string, markers: readonly string[]) {
  return ["git_todo_scan", { repoPath, markers, maxHits: 2000 }];
}
beforeEach(() => {
  calls.length = 0;
  scanFailure = false;
  blameMode = "tracked";
  textFailure = false;
  useUiStore.setState(useUiStore.getInitialState(), true);
  useUiStore.setState({ repoPath: REPO });
  installTransport({
    invoke: async <T,>(cmd: string, args?: Record<string, unknown>) => {
      calls.push([cmd, args]);
      if (cmd === "git_todo_scan") {
        if (scanFailure) throw new Error("Synthetic scan failure");
        expect([REPO, OTHER]).toContain(args?.repoPath);
        const markers = args?.markers;
        if (!Array.isArray(markers)) throw new Error("Malformed marker args");
        expect(args?.maxHits).toBe(2000);
        const result: TodoScan = {
          items: items.filter((item) => markers.includes(item.marker)),
          truncated: markers.length === 5,
        };
        return result as T;
      }
      if (cmd === "git_blame") {
        expect(args).toEqual({ repoPath: REPO, path: "src/a.ts", rev: null });
        if (blameMode === "untracked")
          throw {
            kind: "git",
            message: "git failed",
            stderr: "fatal: no such path 'src/a.ts' in HEAD",
          };
        if (blameMode === "error") throw new Error("Synthetic blame failure");
        return (blameMode === "short" ? tracked.slice(0, 1) : tracked) as T;
      }
      if (cmd === "read_text_file") {
        expect(args).toEqual({ path: REPO + "/src/a.ts" });
        if (textFailure) throw new Error("Synthetic file failure");
        return "const a = 1;\r\n// TODO: working copy only\r\n" as T;
      }
      throw new Error("Unexpected synthetic native command " + cmd);
    },
  });
});
describe("host Code TODO contribution", () => {
  it("registers a fixed read-only built-in and canonical supported markers, not a guest provider", () => {
    expect(hostCodeTodos.resolve(CODE_TODOS_ID)).toBe(CODE_TODOS_CONTRIBUTION);
    expect(Object.isFrozen(CODE_TODOS_CONTRIBUTION)).toBe(true);
    expect(Object.isFrozen(CODE_TODOS_CONTRIBUTION.markers)).toBe(true);
    expect(Object.isFrozen(CODE_TODOS_CONTRIBUTION.contributes)).toBe(true);
    expect(() => hostCodeTodos.resolve("external.code-todos")).toThrow();
    expect(
      hostCodeTodos.markers(new Set(["BUG", "foreign", "TODO", "todo"])),
    ).toEqual(["TODO", "BUG"]);
    expect(calls).toEqual([]);
  });
  it("keeps the exact marker/checkout/cap cache key and refuses inactive or empty explicit scans", async () => {
    const q = client();
    type Props = {
      repo: string;
      markers: ReadonlySet<string>;
      active: boolean;
    };
    const hook = renderHook(
      ({ repo, markers, active }: Props) =>
        useCodeTodosContribution(repo, markers, active),
      {
        wrapper: wrapper(q),
        initialProps: {
          repo: REPO,
          markers: new Set(["BUG", "TODO"]),
          active: false,
        } as Props,
      },
    );
    expect(hook.result.current.rescan()).toBeUndefined();
    expect(calls).toEqual([]);
    hook.rerender({ repo: REPO, markers: new Set(), active: true });
    expect(hook.result.current.noMarkers).toBe(true);
    expect(hook.result.current.rescan()).toBeUndefined();
    expect(calls).toEqual([]);
    hook.rerender({
      repo: REPO,
      markers: new Set(["BUG", "TODO"]),
      active: true,
    });
    await waitFor(() =>
      expect(hook.result.current.scan.data?.items).toEqual(items.slice(0, 2)),
    );
    expect(calls).toEqual([scanRequest(REPO, ["TODO", "BUG"])]);
    expect(
      q.getQueryData(["repo", REPO, "todo-scan", ["TODO", "BUG"], 2000]),
    ).toEqual({ items: items.slice(0, 2), truncated: false });
    hook.rerender({
      repo: REPO,
      markers: new Set(["TODO", "BUG"]),
      active: true,
    });
    expect(calls).toHaveLength(1);
    hook.rerender({ repo: OTHER, markers: new Set(["TODO"]), active: true });
    await waitFor(() =>
      expect(hook.result.current.scan.data?.items).toEqual(items.slice(0, 1)),
    );
    expect(calls).toEqual([
      scanRequest(REPO, ["TODO", "BUG"]),
      scanRequest(OTHER, ["TODO"]),
    ]);
  });
  it("renders real rows, retains exact selection, filter and collapse, and retries retained scan failures", async () => {
    const q = client();
    render(<CodeTodosPanel repoPath={REPO} active />, { wrapper: wrapper(q) });
    const first = await screen.findByRole("option", {
      name: /first exact comment/,
    });
    expect(screen.getAllByRole("option")).toHaveLength(3);
    expect(screen.getByText(/Showing the first 2,000 matches/)).toBeVisible();
    expect(calls).toEqual([scanRequest(REPO, DEFAULT_MARKERS)]);
    fireEvent.click(first);
    expect(first).toHaveAttribute("aria-selected", "true");
    expect(useUiStore.getState().selectedTodo).toEqual(items[0]);
    fireEvent.click(screen.getByRole("button", { name: /a\.ts/ }));
    expect(
      screen.queryByRole("option", { name: /first exact comment/ }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /a\.ts/ }));
    expect(
      screen.getByRole("option", { name: /first exact comment/ }),
    ).toHaveAttribute("aria-selected", "true");
    const filter = screen.getByPlaceholderText("Filter by text or path");
    fireEvent.change(filter, { target: { value: "SECOND" } });
    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(
      screen.getByRole("option", { name: /second exact comment/ }),
    ).toBeVisible();
    expect(calls).toHaveLength(1);
    fireEvent.change(filter, { target: { value: "" } });
    scanFailure = true;
    fireEvent.click(screen.getByRole("button", { name: "Rescan for TODOs" }));
    expect(
      await screen.findByText(/showing the last loaded results/),
    ).toBeVisible();
    expect(screen.getAllByRole("option")).toHaveLength(3);
    scanFailure = false;
    fireEvent.click(
      screen.getByRole("button", { name: "Retry scanning for TODOs" }),
    );
    await waitFor(() =>
      expect(screen.queryByText(/showing the last loaded results/)).toBeNull(),
    );
    expect(calls).toEqual(
      Array.from({ length: 3 }, () => scanRequest(REPO, DEFAULT_MARKERS)),
    );
    for (const marker of ["TODO", "FIXME", "HACK", "XXX"]) {
      fireEvent.click(screen.getByRole("button", { name: marker }));
      await waitFor(() =>
        expect(
          screen.getByRole("button", { name: "Rescan for TODOs" }),
        ).not.toBeDisabled(),
      );
    }
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    expect(
      screen.getByRole("option", { name: /second exact comment/ }),
    ).toBeVisible();
    expect(calls.at(-1)).toEqual(scanRequest(REPO, ["BUG"]));
    const before = calls.length;
    fireEvent.click(screen.getByRole("button", { name: "BUG" }));
    expect(screen.getByText("Select a marker above to scan.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Rescan for TODOs" }),
    ).toBeDisabled();
    expect(calls).toHaveLength(before);
  });
  it("reads exact selected worktree blame, keeps cached attribution on refresh failure, and invalidates only this checkout scan", async () => {
    const q = client();
    const hook = renderHook(
      () => useCodeTodoDetailContribution(REPO, "src/a.ts"),
      { wrapper: wrapper(q) },
    );
    await waitFor(() =>
      expect(hook.result.current.blame.data).toEqual(tracked),
    );
    expect(calls).toEqual([
      ["git_blame", { repoPath: REPO, path: "src/a.ts", rev: null }],
    ]);
    blameMode = "error";
    await act(async () => {
      await hook.result.current.blame.refetch();
    });
    expect(hook.result.current.blame.data).toEqual(tracked);
    expect(hook.result.current.untracked).toBe(false);
    expect(calls.filter(([cmd]) => cmd === "read_text_file")).toEqual([]);
    q.setQueryData(["repo", REPO, "todo-scan", ["BUG"], 2000], {
      items: [],
      truncated: false,
    });
    q.setQueryData(["repo", OTHER, "todo-scan", ["BUG"], 2000], {
      items: [],
      truncated: false,
    });
    await act(async () => {
      await hook.result.current.rescan();
    });
    expect(
      q.getQueryState(["repo", REPO, "todo-scan", ["BUG"], 2000])
        ?.isInvalidated,
    ).toBe(true);
    expect(
      q.getQueryState(["repo", OTHER, "todo-scan", ["BUG"], 2000])
        ?.isInvalidated,
    ).toBe(false);
  });
  it("renders the tracked excerpt and falls back to exact working file only for unresolved blame, without changing draft actions", async () => {
    const q = client();
    const props = {
      repoPath: REPO,
      path: "src/a.ts",
      line: 2,
      marker: "TODO",
      text: "first exact comment",
    };
    const view = render(<CodeTodoDetailView {...props} />, {
      wrapper: wrapper(q),
    });
    expect(await screen.findByText(/Added by Synthetic Author/)).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Open in editor" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Promote to issue" }),
    ).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Copy path:line" }),
    ).toBeVisible();
    expect(calls).toEqual([
      ["git_blame", { repoPath: REPO, path: "src/a.ts", rev: null }],
    ]);
    view.unmount();
    blameMode = "untracked";
    calls.length = 0;
    const fallback = render(<CodeTodoDetailView {...props} />, {
      wrapper: wrapper(client()),
    });
    expect(
      await screen.findByText("Not tracked yet — no history."),
    ).toBeVisible();
    await waitFor(() =>
      expect(fallback.container.textContent).toContain("working copy only"),
    );
    expect(screen.queryByText(/Added by/)).toBeNull();
    expect(calls).toEqual([
      ["git_blame", { repoPath: REPO, path: "src/a.ts", rev: null }],
      ["read_text_file", { path: REPO + "/src/a.ts" }],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Promote to issue" }));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByDisplayValue("first exact comment"),
    ).toBeVisible();
    expect(
      within(dialog).getByDisplayValue(/From `src\/a\.ts:2`/),
    ).toBeVisible();
    expect(calls).toHaveLength(2);
  });
  it("keeps failed excerpt actions reachable, retries both exact reads, and exposes stale-line rescan only in the owner checkout", async () => {
    const q = client();
    const props = {
      repoPath: REPO,
      path: "src/a.ts",
      line: 2,
      marker: "TODO",
      text: "first exact comment",
    };
    blameMode = "error";
    textFailure = true;
    render(<CodeTodoDetailView {...props} />, { wrapper: wrapper(q) });
    expect(await screen.findByText("No file preview available.")).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Promote to issue" }),
    ).toBeVisible();
    expect(calls).toEqual([
      ["git_blame", { repoPath: REPO, path: "src/a.ts", rev: null }],
      ["read_text_file", { path: REPO + "/src/a.ts" }],
    ]);
    blameMode = "short";
    textFailure = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(
      await screen.findByText(
        "This line is no longer in the file — the scan may be stale.",
      ),
    ).toBeVisible();
    expect(calls.filter(([cmd]) => cmd === "git_blame")).toHaveLength(2);
    expect(calls.filter(([cmd]) => cmd === "read_text_file")).toHaveLength(2);
    q.setQueryData(["repo", REPO, "todo-scan", ["BUG"], 2000], {
      items: [],
      truncated: false,
    });
    q.setQueryData(["repo", OTHER, "todo-scan", ["BUG"], 2000], {
      items: [],
      truncated: false,
    });
    fireEvent.click(screen.getByRole("button", { name: "Rescan" }));
    await waitFor(() =>
      expect(
        q.getQueryState(["repo", REPO, "todo-scan", ["BUG"], 2000])
          ?.isInvalidated,
      ).toBe(true),
    );
    expect(
      q.getQueryState(["repo", OTHER, "todo-scan", ["BUG"], 2000])
        ?.isInvalidated,
    ).toBe(false);
  });
});
