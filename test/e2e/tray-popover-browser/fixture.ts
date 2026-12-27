import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type {
  TraySnapshot,
  TrayWorktreeRow,
} from "@/features/agent-progress/TrayPopover";

if (new URLSearchParams(location.search).has("receiver")) {
  document.documentElement.removeAttribute("data-tray-popover");
  await import("./receiver");
} else {
  const now = new Date(2026, 11, 5, 12).getTime();
  Date.now = () => now;
  const row = (
    project: string,
    worktree: string,
    path: string,
    editing: boolean,
    hours: number,
    fileCount: number,
  ) => ({
    project,
    worktree,
    path,
    editing,
    timestamp: now - hours * 3_600_000,
    fileCount,
  });
  const original = [
    row(
      "workspace-tools",
      "feat/older",
      "/synthetic/orbit-ui/.worktrees/older",
      false,
      2,
      2,
    ),
    row(
      "workspace-tools",
      "feat/nav",
      "/synthetic/orbit-ui/.worktrees/nav",
      true,
      80,
      4,
    ),
    row(
      "toolbox",
      "feat/new",
      "/synthetic/toolbox/.worktrees/new",
      false,
      0.25,
      1,
    ),
    row(
      "workspace-tools",
      "feat/search",
      "/synthetic/orbit-ui/.worktrees/search",
      true,
      3,
      2,
    ),
    row(
      "archive",
      "feat/yesterday",
      "/synthetic/archive/.worktrees/yesterday",
      false,
      25,
      3,
    ),
    row(
      "today",
      "feat/morning",
      "/synthetic/today/.worktrees/morning",
      false,
      8,
      2,
    ),
    row(
      "future",
      "feat/future",
      "/synthetic/future/.worktrees/future",
      false,
      -1,
      1,
    ),
    row("old", "feat/old", "/synthetic/old/.worktrees/old", false, 80, 1),
  ];
  const mine = {
    number: 142,
    title: "Improve navigation",
    project: "demo/ui",
    author: "alex",
    createdAt: now - 120_000,
    isDraft: true,
    url: "https://git.example.test/demo/ui/-/merge_requests/142",
  };
  const team = {
    number: 96,
    title: "Improve tracing",
    project: "demo/api",
    author: "maya",
    createdAt: now - 25 * 3_600_000,
    isDraft: false,
    url: "https://git.example.test/demo/api/-/merge_requests/96",
  };
  const olderTeam = {
    number: 91,
    title: "Review seven-day activity",
    project: "demo/older",
    author: "sam",
    createdAt: now - 5 * 24 * 3_600_000,
    isDraft: false,
    url: "https://git.example.test/demo/older/-/merge_requests/91",
  };
  const teamRows = (days: number) =>
    days === 1 ? [] : days === 3 ? [team] : [team, olderTeam];
  const stateKey = "fixture-tray-native-state";
  let state: { generation: number; days: number; reversed: boolean } =
    JSON.parse(
      sessionStorage.getItem(stateKey) ||
        '{"generation":41,"days":3,"reversed":false}',
    );
  const persist = () => sessionStorage.setItem(stateKey, JSON.stringify(state));
  persist();
  const worktrees = () => (state.reversed ? [...original].reverse() : original);
  const calls: Array<{ command: string; args: unknown; note?: string }> = [];
  function trace(command: string, args: unknown, note?: string) {
    calls.push({ command, args, note });
    document.documentElement.dataset.fixtureCalls = JSON.stringify(calls);
  }
  let staleNext = false;
  window.addEventListener("fixture-native-stale-next", () => {
    staleNext = true;
  });
  mockWindows("tray-popover");
  mockIPC(
    async (command, args) => {
      trace(command, args);
      const a = (args ?? {}) as Record<string, unknown>;
      if (command === "tray_popover_snapshot") {
        // Like the Rust snapshot: public rows deliberately omit local paths/URLs.
        const snapshot: TraySnapshot = {
          generation: state.generation,
          days: state.days,
          historyHours: 72,
          worktrees: worktrees().map(
            ({
              project,
              worktree,
              editing,
              timestamp,
              fileCount,
            }): TrayWorktreeRow => ({
              project,
              worktree,
              editing,
              timestamp,
              fileCount,
            }),
          ),
          mine: [
            {
              number: mine.number,
              title: mine.title,
              project: mine.project,
              author: mine.author,
              createdAt: mine.createdAt,
              isDraft: mine.isDraft,
            },
          ],
          team: teamRows(state.days).map(
            ({ number, title, project, author, createdAt, isDraft }) => ({
              number,
              title,
              project,
              author,
              createdAt,
              isDraft,
            }),
          ),
        };
        return snapshot;
      }
      if (command !== "tray_popover_action")
        throw new Error("Unexpected tray IPC " + command);
      if (a.action === "range") {
        if (![1, 3, 7].includes(Number(a.days)))
          throw new Error("Invalid MR range");
        state = {
          ...state,
          days: Number(a.days),
          generation: state.generation + 1,
        };
        persist();
        return;
      }
      if (a.action === "refresh" || a.action === "close") return;
      if (
        a.action === "view-mine" ||
        a.action === "view-team" ||
        a.action === "settings"
      ) {
        sessionStorage.setItem("fixture-tray-navigation", String(a.action));
        return;
      }
      if (a.action === "worktree") {
        if (staleNext) {
          staleNext = false;
          state = {
            ...state,
            generation: state.generation + 1,
            reversed: !state.reversed,
          };
          persist();
        }
        // Synthetic native generation check; no claim to have executed Rust.
        if (a.generation !== state.generation) {
          trace(command, args, "stale-native-refused");
          throw new Error("Tray activity changed");
        }
        const selected = worktrees()[Number(a.index)];
        if (!selected) throw new Error("Missing row");
        sessionStorage.setItem("fixture-tray-open-worktree", selected.path);
        trace(command, args, "native-destination-selected");
        return;
      }
      if (a.action === "mine" || a.action === "team") {
        const group = a.action === "mine" ? [mine] : teamRows(state.days);
        const selected = group[Number(a.index)];
        if (a.generation !== state.generation || !selected)
          throw new Error("Stale MR row");
        sessionStorage.setItem("fixture-tray-open-mr", selected.url);
        return;
      }
      throw new Error("Unexpected tray action " + a.action);
    },
    { shouldMockEvents: true },
  );
  await import("@/tray-popover-entry");
}
