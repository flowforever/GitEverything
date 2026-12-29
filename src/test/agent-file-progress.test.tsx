// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import {
  AgentActivityStrip,
  AgentFileMark,
} from "@/features/agent-progress/ActivityIndicators";
import {
  type AgentFileEvent,
  codexActivitySessions,
  fileActivityMarks,
  followableFiles,
  latestWorktreeActivityMs,
  openCodexActivitySession,
  recentWorktreesFirst,
  useWorktreeActivity,
} from "@/features/agent-progress/activity";
import { useFollowLatest } from "@/features/agent-progress/use-follow-latest";
import { AgentIntegrationsSection } from "@/features/settings/AgentIntegrationsSection";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/tauri/invoke", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tauri/invoke")>()),
  invoke,
}));
vi.mock("@/lib/settings/queries", () => ({
  useSettings: () => ({
    data: { recentRepos: [{ path: "/repos/demo", name: "demo" }] },
  }),
  useAiEnabled: () => true,
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const patch: AgentFileEvent = {
  provider: "codex",
  sessionId: "a",
  toolUseId: "1",
  worktreePath: "/worktree/a",
  paths: ["src/app.ts"],
  status: "pending",
  timestamp: 100,
};

it("distinguishes an edit in progress, Git evidence, and overlapping sessions", () => {
  const changed = new Set(["src/app.ts"]);
  const completed = { ...patch, status: "reported" as const };
  expect(fileActivityMarks([patch], new Set()).get("src/app.ts")).toBe(
    "editing",
  );
  expect(fileActivityMarks([completed], new Set()).has("src/app.ts")).toBe(
    false,
  );
  expect(fileActivityMarks([completed], changed).get("src/app.ts")).toBe(
    "reported",
  );
  expect(
    fileActivityMarks(
      [completed, { ...patch, provider: "claude", sessionId: "b" }],
      changed,
    ).get("src/app.ts"),
  ).toBe("editing");
  expect(
    fileActivityMarks(
      [
        completed,
        { ...patch, provider: "claude", sessionId: "b", status: "reported" },
      ],
      changed,
    ).get("src/app.ts"),
  ).toBe("uncertain");
});

it("shows a shell-observed Git change without claiming confirmed authorship", () => {
  const observed = { ...patch, status: "observed" as const };
  const changed = new Set(["src/app.ts"]);
  expect(fileActivityMarks([observed], changed).get("src/app.ts")).toBe(
    "observed",
  );
  expect(fileActivityMarks([observed], new Set()).has("src/app.ts")).toBe(
    false,
  );
  expect(followableFiles([observed], changed, 99, 101)).toMatchObject([
    { path: "src/app.ts", timestamp: 100 },
  ]);
  expect(
    followableFiles(
      [observed, { ...observed, sessionId: "other" }],
      changed,
      99,
      101,
    ),
  ).toEqual([]);
  render(<AgentFileMark mark="observed" />);
  expect(screen.getByText("Observed Git change")).toBeVisible();
});

it("opens the exact Codex session even when no file activity has matched", async () => {
  const older = "01234567-89ab-cdef-0123-456789abcdef";
  const newer = "01234567-89ab-cdef-0123-456789abcdea";
  const events: AgentFileEvent[] = [
    { ...patch, sessionId: older, paths: [], status: "uncertain" },
    {
      ...patch,
      sessionId: newer,
      paths: [],
      status: "uncertain",
      timestamp: 101,
    },
    {
      ...patch,
      sessionId: newer,
      paths: [],
      status: "uncertain",
      timestamp: 102,
    },
    {
      ...patch,
      sessionId: "new?prompt=unsafe",
      paths: [],
      status: "uncertain",
    },
    {
      ...patch,
      sessionId: older,
      provider: "claude",
      paths: [],
      status: "uncertain",
    },
  ];
  expect(codexActivitySessions(events)).toEqual([newer, older]);
  invoke.mockResolvedValue(undefined);
  const open = vi.fn((id: string) =>
    openCodexActivitySession(patch.worktreePath, id),
  );
  render(
    <AgentActivityStrip
      events={events}
      changed={new Set()}
      onOpenCodexSession={open}
    />,
  );
  const user = userEvent.setup();
  await user.click(screen.getByText("Codex + Claude Code"));
  const buttons = screen.getAllByRole("button", { name: /Open Codex session/ });
  expect(buttons).toHaveLength(2);
  await user.click(buttons[0]);
  expect(invoke).toHaveBeenCalledWith("agent_progress_open_codex_session", {
    repoPath: patch.worktreePath,
    sessionId: newer,
  });
  await user.click(buttons[1]);
  expect(invoke).toHaveBeenCalledWith("agent_progress_open_codex_session", {
    repoPath: patch.worktreePath,
    sessionId: older,
  });
});

it("keeps the before-write path in an expandable activity strip, not in stage controls", async () => {
  const user = userEvent.setup();
  render(<AgentActivityStrip events={[patch]} changed={new Set()} />);
  await user.click(screen.getByText("Codex"));
  expect(screen.getByText("Waiting for a Git change")).toBeVisible();
  expect(screen.queryByRole("button", { name: /stage/i })).toBeNull();
});

it("previews Codex setup before install and keeps installed distinct from an event", async () => {
  const connection = {
    provider: "codex",
    configPath: "/home/demo/.codex/hooks.json",
    installed: false,
    lastEventAt: null,
  };
  let installed = false;
  invoke.mockImplementation(async (command, args) => {
    if (command === "agent_progress_settings")
      return { scopeRoots: [], providers: [{ ...connection, installed }] };
    if (command === "agent_progress_configure") {
      if (args.action === "install") installed = true;
      return { ...connection, installed, changes: ["PreToolUse: apply_patch"] };
    }
    throw new Error(command);
  });
  const user = userEvent.setup();
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <AgentIntegrationsSection />
    </QueryClientProvider>,
  );
  await user.click(await screen.findByRole("button", { name: "Connect" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(connection.configPath)).toBeVisible();
  expect(installed).toBe(false);
  await user.click(
    within(dialog).getByRole("button", { name: "Install hooks" }),
  );
  expect(
    await screen.findByText("Installed · waiting for an event"),
  ).toBeVisible();
  expect(invoke).toHaveBeenCalledWith(
    "agent_progress_configure",
    expect.objectContaining({ action: "install", provider: "codex" }),
  );
  expect(screen.queryByText(/Last event/)).toBeNull();
});

it("opts into automatic tracking once and restores manual selections when turned off", async () => {
  let autoTrackRegistered = false;
  invoke.mockImplementation(async (command, args) => {
    if (command === "agent_progress_settings") {
      return {
        autoTrackRegistered,
        scopeRoots: ["/repos/demo"],
        providers: [],
      };
    }
    if (command === "agent_progress_set_auto_tracking") {
      autoTrackRegistered = args.enabled;
      return;
    }
    throw new Error(command);
  });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AgentIntegrationsSection />
    </QueryClientProvider>,
  );
  const setting = await screen.findByRole("switch", {
    name: "Automatically track added repositories",
  });
  expect(
    await screen.findByRole("button", { name: "Stop tracking: demo" }),
  ).toBeEnabled();
  expect(setting).not.toBeChecked();
  await user.click(setting);
  await waitFor(() => expect(setting).toBeChecked());
  expect(
    screen.queryByRole("button", { name: "Stop tracking: demo" }),
  ).toBeNull();
  expect(invoke).toHaveBeenCalledWith("agent_progress_set_auto_tracking", {
    enabled: true,
  });
  await user.click(setting);
  expect(
    await screen.findByRole("button", { name: "Stop tracking: demo" }),
  ).toBeEnabled();
  expect(setting).not.toBeChecked();
  expect(invoke.mock.calls.map(([command]) => command)).not.toContain(
    "agent_progress_set_scope",
  );
});

it("loads worktree activity in automatic mode with no manual selections", async () => {
  invoke.mockImplementation(async (command, args) => {
    if (command === "agent_progress_settings")
      return { autoTrackRegistered: true, scopeRoots: [], providers: [] };
    if (
      command === "agent_progress_read" &&
      args.repoPath === patch.worktreePath
    )
      return { scopeEnabled: true, events: [patch] };
    throw new Error(command);
  });
  function Worktree() {
    return (
      <output>{useWorktreeActivity(patch.worktreePath, true).length}</output>
    );
  }
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Worktree />
    </QueryClientProvider>,
  );
  await waitFor(() =>
    expect(screen.getByRole("status")).toHaveTextContent("1"),
  );
});

it("sorts worktrees newest first using either observation, keeping the paths distinct", () => {
  const a = { path: "/worktree/a", lastActivityMs: 10 };
  const b = { path: "/worktree/b", lastActivityMs: 40 };
  const c = { path: "/worktree/c", lastActivityMs: null };
  expect(recentWorktreesFirst([c, a, b], [patch])).toEqual([a, b, c]);
  expect(recentWorktreesFirst([c, a, b], [])).toEqual([b, a, c]);
});

it("shows the edit pulse only until the tool is no longer editing", () => {
  const { container, rerender } = render(<AgentFileMark mark="editing" />);
  expect(screen.getByText("Editing")).toBeVisible();
  expect(container.querySelector("[data-agent-edit-pulse]")).not.toBeNull();
  rerender(<AgentFileMark mark="reported" />);
  expect(screen.getByText("Agent reported · Git change")).toBeVisible();
  expect(container.querySelector("[data-agent-edit-pulse]")).toBeNull();
});

it("follows only a fresh unambiguous event verified by a subsequent Git read", () => {
  const report = { ...patch, status: "reported" as const, timestamp: 200 };
  const changed = new Set(report.paths);
  expect(followableFiles([report], changed, 100, 199)).toEqual([]);
  expect(followableFiles([report], changed, 200, 201)).toEqual([]);
  expect(followableFiles([report], new Set(), 100, 201)).toEqual([]);
  expect(followableFiles([report], changed, 100, 201)[0]?.path).toBe(
    "src/app.ts",
  );
});

it("can pause Follow latest and opens only diff-confirmed history rows", async () => {
  const onFollowChange = vi.fn();
  const onOpenDiff = vi.fn();
  const user = userEvent.setup();
  render(
    <AgentActivityStrip
      events={[
        { ...patch, status: "reported" },
        { ...patch, toolUseId: "2", paths: ["src/wait.ts"] },
      ]}
      changed={new Set(["src/app.ts"])}
      following
      highlight={{ path: "src/app.ts", timestamp: 200 }}
      onFollowChange={onFollowChange}
      onOpenDiff={onOpenDiff}
    />,
  );
  await user.click(screen.getByText("Codex"));
  const follow = screen.getByRole("switch", { name: "Follow latest" });
  expect(follow).toHaveAttribute("aria-checked", "true");
  expect(screen.getByText("Just followed:")).toBeVisible();
  expect(onOpenDiff).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "src/wait.ts" })).toBeNull();
  await user.click(follow);
  expect(onFollowChange).toHaveBeenCalledWith(false);
  await user.click(screen.getByRole("button", { name: "src/app.ts" }));
  expect(onOpenDiff).toHaveBeenCalledExactlyOnceWith("src/app.ts");
});

it("shows each confirmed file in a batch, waits before switching, and stops on manual scroll", () => {
  const openDiff = vi.fn(() => true);
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  const changed = new Set(["src/a.ts", "src/z.ts"]);
  const repoPath = patch.worktreePath;
  const batch = (timestamp: number): AgentFileEvent => ({
    ...patch,
    status: "reported",
    timestamp,
    toolUseId: String(timestamp),
    paths: ["src/z.ts", "src/a.ts"],
  });
  const view = (
    events: AgentFileEvent[],
    confirmedAt: number,
    active = true,
  ) => ({
    repoPath,
    active,
    events,
    changed,
    confirmedAt,
    blocked: false,
    openDiff,
  });
  const { result, rerender, unmount } = renderHook(useFollowLatest, {
    initialProps: view([batch(999)], 1000),
  });
  try {
    expect(result.current.following).toBe(true);
    expect(openDiff).not.toHaveBeenCalled();
    rerender(view([batch(1010)], 1000));
    expect(openDiff).not.toHaveBeenCalled();
    rerender(view([batch(1010)], 1011));
    expect(openDiff).toHaveBeenCalledExactlyOnceWith("src/a.ts");
    expect(result.current.highlight?.path).toBe("src/a.ts");
    rerender(view([batch(1010)], 1020));
    act(() => vi.advanceTimersByTime(2499));
    expect(openDiff).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1));
    expect(openDiff).toHaveBeenNthCalledWith(2, "src/z.ts");
    expect(result.current.highlight?.path).toBe("src/z.ts");
    act(() => vi.advanceTimersByTime(2500));
    expect(openDiff).toHaveBeenCalledTimes(2);
    expect(result.current.highlight).toBeUndefined();

    // A second batch begins. Pausing after its first diff drops its queue.
    rerender(view([batch(6010)], 6011));
    expect(openDiff).toHaveBeenNthCalledWith(3, "src/a.ts");

    // Browsing drops this sequence without changing the switch.
    vi.setSystemTime(6030);
    act(() => window.dispatchEvent(new Event("wheel")));
    expect(result.current.following).toBe(true);
    expect(result.current.highlight).toBeUndefined();
    rerender(view([{ ...batch(6035), toolUseId: "6010" }], 6036));
    act(() => vi.advanceTimersByTime(2500));
    expect(openDiff).toHaveBeenCalledTimes(3);

    // A later batch follows by itself. Only the toggle turns following off.
    rerender(view([batch(8601)], 8602));
    expect(openDiff).toHaveBeenNthCalledWith(4, "src/a.ts");
    vi.setSystemTime(8610);
    act(() => result.current.setFollowing(false));
    rerender(view([batch(8615)], 8616, false));
    rerender(view([batch(8615)], 8616));
    act(() => vi.advanceTimersByTime(2500));
    expect(result.current.following).toBe(false);
    expect(openDiff).toHaveBeenCalledTimes(4);
  } finally {
    unmount();
    vi.useRealTimers();
  }
});

it("uses the same checkout update time for display and order", () => {
  const tree = { path: "/worktree/a", lastActivityMs: 40 };
  const unknown = { path: "/worktree/c", lastActivityMs: null };
  const older = { ...patch, worktreePath: tree.path, timestamp: 10 };
  const newer = { ...patch, worktreePath: tree.path, timestamp: 90 };
  const unrelated = {
    ...patch,
    worktreePath: "/worktree/other",
    timestamp: 100,
  };
  expect(latestWorktreeActivityMs(tree, [older, unrelated])).toBe(40);
  expect(latestWorktreeActivityMs(tree, [older, unrelated, newer])).toBe(90);
  expect(
    latestWorktreeActivityMs(unknown, [older, unrelated, newer]),
  ).toBeNull();
  expect(recentWorktreesFirst([unknown, tree], [newer])).toEqual([
    tree,
    unknown,
  ]);
});

it("GE-AG-002 keeps late checkout reads isolated and resynchronizes the exact visible checkout after disconnect", async () => {
  const checkoutA = "/worktree/one",
    checkoutB = "/worktree/two";
  const eventA = {
    ...patch,
    worktreePath: checkoutA,
    sessionId: "one",
    status: "reported" as const,
    timestamp: 200,
  };
  const eventB = {
    ...patch,
    worktreePath: checkoutB,
    provider: "claude" as const,
    sessionId: "two",
    status: "reported" as const,
    timestamp: 300,
  };
  const latestB = {
    ...eventB,
    toolUseId: "two",
    timestamp: 400,
    paths: ["src/b.ts"],
  };
  let resolveA!: (v: {
    scopeEnabled: boolean;
    events: AgentFileEvent[];
  }) => void;
  let disconnect = false;
  let resumed = false;
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  invoke.mockImplementation(async (command, args) => {
    if (command === "agent_progress_settings")
      return { autoTrackRegistered: true, scopeRoots: [], providers: [] };
    if (command === "agent_progress_read" && args.repoPath === checkoutA)
      return new Promise((resolve) => {
        resolveA = resolve;
      });
    if (command === "agent_progress_read" && args.repoPath === checkoutB) {
      if (disconnect) throw Error("fixture transport unavailable");
      return { scopeEnabled: true, events: resumed ? [latestB] : [eventB] };
    }
    throw Error(command);
  });
  const { result, rerender, unmount } = renderHook(
    ({ repoPath, visible }) => useWorktreeActivity(repoPath, visible),
    {
      initialProps: { repoPath: checkoutA, visible: true },
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  try {
    await waitFor(() => expect(resolveA).toBeTypeOf("function"));
    rerender({ repoPath: checkoutB, visible: true });
    await waitFor(() => expect(result.current).toEqual([eventB]));
    await act(async () => resolveA({ scopeEnabled: true, events: [eventA] }));
    expect(result.current).toEqual([eventB]);
    disconnect = true;
    await act(async () => {
      await client.invalidateQueries({
        queryKey: ["agent-progress", "events", checkoutB],
        exact: true,
      });
    });
    await waitFor(() => expect(result.current).toEqual([]));
    disconnect = false;
    resumed = true;
    await act(async () => {
      await client.invalidateQueries({
        queryKey: ["agent-progress", "events", checkoutB],
        exact: true,
      });
    });
    await waitFor(() => expect(result.current).toEqual([latestB]));
    rerender({ repoPath: checkoutB, visible: false });
    expect(result.current).toEqual([]);
    expect(
      invoke.mock.calls
        .filter(([command]) => command === "agent_progress_read")
        .map(([, args]) => args.repoPath),
    ).toEqual([checkoutA, checkoutB, checkoutB, checkoutB]);
  } finally {
    unmount();
    client.clear();
  }
});

it("GE-AG-002 deduplicates repeated file events inside one exact checkout and never turns multi-actor claims into Follow Latest", () => {
  const changed = new Set(["src/app.ts"]);
  const first = { ...patch, status: "reported" as const, timestamp: 200 };
  const late = { ...first, timestamp: 100 };
  expect(
    followableFiles([first, { ...first }, late], changed, 99, 210),
  ).toEqual([
    { path: "src/app.ts", timestamp: 200, hasDiff: true, mark: "reported" },
  ]);
  const otherActor = {
    ...first,
    provider: "claude" as const,
    sessionId: "other",
    timestamp: 205,
  };
  expect(
    fileActivityMarks([first, late, otherActor], changed).get("src/app.ts"),
  ).toBe("uncertain");
  expect(followableFiles([first, late, otherActor], changed, 99, 210)).toEqual(
    [],
  );
  const paths = [
    { path: "/worktree/a", lastActivityMs: 0 },
    { path: "/worktree/b", lastActivityMs: 0 },
  ];
  expect(
    recentWorktreesFirst(paths, [
      first,
      { ...first, worktreePath: "/worktree/b", timestamp: 300 },
    ]).map((x) => x.path),
  ).toEqual(["/worktree/b", "/worktree/a"]);
});

it("GE-AG-001 discovers both provider configurations and explicitly installs only Claude after cancelling Codex preview", async () => {
  const codex = {
    provider: "codex" as const,
    configPath: "/fixture/.codex/hooks.json",
    installed: false,
    lastEventAt: null,
  };
  const claude = {
    provider: "claude" as const,
    configPath: "/fixture/.claude/settings.json",
    installed: false,
    lastEventAt: null as number | null,
  };
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  invoke.mockImplementation(async (command, args) => {
    if (command === "agent_progress_settings")
      return {
        scopeRoots: [],
        autoTrackRegistered: false,
        providers: [{ ...codex }, { ...claude }],
      };
    if (command === "agent_progress_configure") {
      const provider = args.provider === "codex" ? codex : claude;
      if (args.action === "install") provider.installed = true;
      return {
        ...provider,
        changes: [
          provider.provider === "claude"
            ? "Claude PostToolUse"
            : "Codex PostToolUse",
        ],
      };
    }
    throw Error(command);
  });
  const user = userEvent.setup();
  const view = render(
    <QueryClientProvider client={client}>
      <AgentIntegrationsSection />
    </QueryClientProvider>,
  );
  const providerRow = (name: string) =>
    screen.getByText(name, { exact: true }).parentElement!.parentElement!;
  try {
    const c = await screen.findByText("Codex", { exact: true });
    expect(c).toBeVisible();
    expect(
      within(providerRow("Codex")).getByText(codex.configPath),
    ).toBeVisible();
    expect(
      within(providerRow("Claude Code")).getByText(claude.configPath),
    ).toBeVisible();
    await user.click(
      within(providerRow("Codex")).getByRole("button", { name: "Connect" }),
    );
    let dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(codex.configPath)).toBeVisible();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(codex.installed).toBe(false);
    expect(claude.installed).toBe(false);
    await user.click(
      within(providerRow("Claude Code")).getByRole("button", {
        name: "Connect",
      }),
    );
    dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(claude.configPath)).toBeVisible();
    expect(within(dialog).getByText("Claude PostToolUse")).toBeVisible();
    await user.click(
      within(dialog).getByRole("button", { name: "Install hooks" }),
    );
    await waitFor(() =>
      expect(
        within(providerRow("Claude Code")).getByText(
          "Installed · waiting for an event",
        ),
      ).toBeVisible(),
    );
    expect(
      within(providerRow("Codex")).getByText("Not connected"),
    ).toBeVisible();
    expect(
      invoke.mock.calls
        .filter(([c]) => c === "agent_progress_configure")
        .map(([, a]) => [a.provider, a.action]),
    ).toEqual([
      ["codex", "preview"],
      ["claude", "preview"],
      ["claude", "install"],
    ]);
    claude.lastEventAt = 1_700_000_000_000;
    await act(async () => {
      await client.invalidateQueries({
        queryKey: ["agent-progress", "settings"],
        exact: true,
      });
    });
    await waitFor(() =>
      expect(
        within(providerRow("Claude Code")).getByText(/Last event:/),
      ).toBeVisible(),
    );
    expect(
      within(providerRow("Codex")).queryByText(/Last event:/),
    ).not.toBeInTheDocument();
  } finally {
    view.unmount();
    client.clear();
  }
});
