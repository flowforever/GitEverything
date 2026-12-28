import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TODO_SCAN_CAP } from "@/features/code-todos/markers";
import { useBlame, useFileText, useTodoScan } from "@/lib/git/queries";
import type { CiRunPage, WorkflowRun } from "@/lib/github/actions";
import { useJobLogs, useWorkflowRunPages } from "@/lib/github/actions";
import { getTransport, installTransport } from "@/lib/transport";

const a = "/fixture/one/same",
  b = "/fixture/two/same";
const sha = "0123456789abcdef".repeat(2) + "01234567";
const file = "src/issue.ts";
describe("Tools source read contracts", () => {
  let client: QueryClient;
  let original: ReturnType<typeof getTransport>;
  let calls: { cmd: string; args?: Record<string, unknown> }[];
  let reply: (cmd: string, args?: Record<string, unknown>) => unknown;
  function Wrapper({ children }: PropsWithChildren) {
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
  }
  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: Infinity, notifyOnChangeProps: "all" },
      },
    });
    original = getTransport();
    calls = [];
    reply = () => {
      throw Error("unexpected synthetic command");
    };
    installTransport({
      async invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
        calls.push({ cmd, args });
        return (await reply(cmd, args)) as T;
      },
    });
  });
  afterEach(() => {
    cleanup();
    client.clear();
    installTransport(original);
  });
  it("scans only explicit markers on the exact checkout, retains failed refresh rows, and keeps blame and disk fallback distinct", async () => {
    let scanError = false,
      blameError = false;
    const todo = {
      path: file,
      line: 2,
      marker: "BUG",
      text: "Exact fixture marker",
    };
    const blame = [
      {
        lineNo: 1,
        hash: sha,
        author: "Synthetic author",
        time: 1767225600,
        summary: "fixture",
        content: "const x=1;",
      },
      {
        lineNo: 2,
        hash: sha,
        author: "Synthetic author",
        time: 1767225600,
        summary: "fixture",
        content: "// BUG exact",
      },
    ];
    reply = (cmd, args) => {
      if (cmd === "git_todo_scan") {
        if (scanError) throw Error("synthetic scan failed");
        if (args?.repoPath === a) return { items: [todo], truncated: true };
        if (args?.repoPath === b) return { items: [], truncated: false };
      }
      if (cmd === "git_blame") {
        if (blameError) throw Error("synthetic blame failed");
        return blame;
      }
      if (cmd === "read_text_file") return "const x=1;\r\n// BUG fallback\r\n";
      throw Error("unexpected synthetic read");
    };
    const scan = renderHook(
      ({ repo, enabled, markers }) =>
        useTodoScan(repo, markers, TODO_SCAN_CAP, enabled),
      {
        wrapper: Wrapper,
        initialProps: { repo: a, enabled: false, markers: ["BUG"] },
      },
    );
    expect(calls).toEqual([]);
    scan.rerender({ repo: a, enabled: true, markers: ["BUG"] });
    await waitFor(() =>
      expect(scan.result.current.data).toEqual({
        items: [todo],
        truncated: true,
      }),
    );
    expect(calls).toEqual([
      {
        cmd: "git_todo_scan",
        args: { repoPath: a, markers: ["BUG"], maxHits: TODO_SCAN_CAP },
      },
    ]);
    scanError = true;
    await act(async () => {
      await scan.result.current.refetch();
    });
    await waitFor(() => expect(scan.result.current.isError).toBe(true));
    expect(scan.result.current.data?.items).toEqual([todo]);
    scanError = false;
    scan.rerender({ repo: b, enabled: true, markers: ["TODO", "BUG"] });
    await waitFor(() =>
      expect(scan.result.current.data).toEqual({ items: [], truncated: false }),
    );
    expect(calls.at(-1)).toEqual({
      cmd: "git_todo_scan",
      args: { repoPath: b, markers: ["TODO", "BUG"], maxHits: TODO_SCAN_CAP },
    });
    const detail = renderHook(
      ({ repo, path }) => {
        const history = useBlame(repo, path);
        const disk = useFileText(
          repo,
          path,
          history.isError && history.data === undefined,
        );
        return { history, disk };
      },
      { wrapper: Wrapper, initialProps: { repo: a, path: file } },
    );
    await waitFor(() =>
      expect(detail.result.current.history.data).toEqual(blame),
    );
    expect(detail.result.current.disk.data).toBeUndefined();
    expect(calls.at(-1)).toEqual({
      cmd: "git_blame",
      args: { repoPath: a, path: file, rev: null },
    });
    blameError = true;
    await act(async () => {
      await detail.result.current.history.refetch();
    });
    await waitFor(() =>
      expect(detail.result.current.history.isError).toBe(true),
    );
    expect(detail.result.current.history.data).toEqual(blame);
    expect(calls.some((c) => c.cmd === "read_text_file")).toBe(false);
    detail.rerender({ repo: b, path: file });
    await waitFor(() =>
      expect(detail.result.current.disk.data).toBe(
        "const x=1;\r\n// BUG fallback\r\n",
      ),
    );
    expect(detail.result.current.history.data).toBeUndefined();
    expect(calls.slice(-2)).toEqual([
      { cmd: "git_blame", args: { repoPath: b, path: file, rev: null } },
      { cmd: "read_text_file", args: { path: b + "/" + file } },
    ]);
  });
  it("pins CI page filters and retains loaded runs on next-page failure, then reads only the exact expanded provider job log", async () => {
    const run = (id: number): WorkflowRun => ({
      id,
      number: id,
      displayTitle: "Fixture " + id,
      status: "completed",
      conclusion: "failure",
      workflowName: "CI",
      headBranch: "main",
      event: "push",
      createdAt: "2026-01-01T00:00:00Z",
      startedAt: "2026-01-01T00:00:00Z",
      updatedAt: "2026-01-01T00:00:00Z",
      url: "https://github.example.test/team/repo/actions/runs/" + id,
      headSha: sha,
      workflowDatabaseId: 12,
      actor: null,
    });
    const page = (ids: number[], hasMore: boolean): CiRunPage => ({
      runs: ids.map(run),
      hasMore,
      totalCount: null,
    });
    let page2 = 0,
      failLog = true;
    const jobId = "9007199254740999",
      logRef = "{synthetic-pipeline}/{synthetic-step}";
    reply = (cmd, args) => {
      if (cmd === "forge_ci_run_page") {
        if (args?.repoPath === a && args.page === 1)
          return page([41, 40], true);
        if (args?.repoPath === a && args.page === 2) {
          if (++page2 === 1) throw Error("synthetic next page failed");
          return page([40, 39], false);
        }
        if (args?.repoPath === b && args.page === 1) return page([7], false);
      }
      if (
        cmd === "forge_ci_job_logs" &&
        args?.repoPath === a &&
        args.jobId === jobId
      ) {
        if (failLog) throw Error("synthetic archived log error");
        return "exact archived log";
      }
      if (
        cmd === "forge_bb_step_logs" &&
        args?.repoPath === b &&
        args.logRef === logRef
      )
        return "exact step log";
      throw Error("unexpected synthetic CI read");
    };
    const list = renderHook(
      ({ repo, active }) =>
        useWorkflowRunPages(repo, true, active, {
          branch: " main ",
          status: "failure",
        }),
      { wrapper: Wrapper, initialProps: { repo: a, active: false } },
    );
    expect(calls).toEqual([]);
    list.rerender({ repo: a, active: true });
    await waitFor(() =>
      expect(list.result.current.data?.pages).toEqual([page([41, 40], true)]),
    );
    await act(async () => {
      await list.result.current.fetchNextPage();
    });
    await waitFor(() =>
      expect(list.result.current.isFetchNextPageError).toBe(true),
    );
    expect(list.result.current.data?.pages).toEqual([page([41, 40], true)]);
    await act(async () => {
      await list.result.current.fetchNextPage();
    });
    await waitFor(() =>
      expect(list.result.current.data?.pages).toEqual([
        page([41, 40], true),
        page([40, 39], false),
      ]),
    );
    expect(list.result.current.hasNextPage).toBe(false);
    expect(calls).toEqual(
      [1, 2, 2].map((n) => ({
        cmd: "forge_ci_run_page",
        args: {
          repoPath: a,
          limit: 40,
          page: n,
          branch: null,
          filters: { branch: "main", status: "failure" },
        },
      })),
    );
    list.rerender({ repo: b, active: true });
    await waitFor(() =>
      expect(list.result.current.data?.pages).toEqual([page([7], false)]),
    );
    expect(calls.at(-1)?.args?.repoPath).toBe(b);
    const logs = renderHook(
      ({ repo, enabled, job }) => useJobLogs(repo, job, enabled),
      {
        wrapper: Wrapper,
        initialProps: {
          repo: a,
          enabled: false,
          job: { id: jobId } as { id: string; logRef?: string },
        },
      },
    );
    const before = calls.length;
    expect(logs.result.current.data).toBeUndefined();
    expect(calls).toHaveLength(before);
    logs.rerender({ repo: a, enabled: true, job: { id: jobId } });
    await waitFor(() => expect(logs.result.current.isError).toBe(true));
    expect(logs.result.current.data).toBeUndefined();
    failLog = false;
    await act(async () => {
      await logs.result.current.refetch();
    });
    await waitFor(() =>
      expect(logs.result.current.data).toBe("exact archived log"),
    );
    logs.rerender({ repo: b, enabled: true, job: { id: jobId, logRef } });
    await waitFor(() =>
      expect(logs.result.current.data).toBe("exact step log"),
    );
    expect(calls.slice(before)).toEqual([
      { cmd: "forge_ci_job_logs", args: { repoPath: a, jobId } },
      { cmd: "forge_ci_job_logs", args: { repoPath: a, jobId } },
      { cmd: "forge_bb_step_logs", args: { repoPath: b, logRef } },
    ]);
  });
});
