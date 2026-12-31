import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { openUrl } from "@tauri-apps/plugin-opener";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  openSearchSetting,
  requestSearchSessionTurn,
  searchTurnMatches,
  useSearchSessionLanding,
  useSearchSettingLanding,
} from "@/features/global-search/deep-links";
import { navigateSearch } from "@/features/global-search/navigate";
import {
  type GlobalResult,
  grepLocations,
  rankResults,
  searchablePath,
} from "@/features/global-search/results";
import { settingResults } from "@/features/global-search/settings-catalog";
import {
  CommandPalette,
  useCommandPalette,
} from "@/features/shortcuts/CommandPalette";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("@/features/global-search/providers", () => ({
  remoteRepositoryWaves: async function* () {
    yield { results: [], partial: false, failures: 0, more: false };
  },
  continueLocalSearch: async () => ({
    results: [],
    partial: false,
    failures: 0,
  }),
  collectWork: async () => ({ results: [], partial: false, failures: 0 }),
  searchRepositories: async () => undefined,
}));
const t = (key: string) => key;
describe("global search result scope", () => {
  it("matches individual settings by category, label and synonym without indexing values", () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      hideAi: true,
      autoFetch: false,
      analyticsEnabled: false,
      externalEditor: "secret-credential-value",
    };
    const entries = settingResults(t, settings);
    expect(rankResults("keyboard shortcuts", entries)[0]?.target).toEqual({
      kind: "settings",
      panel: "keyboard",
      anchor: "keyboard:show-shortcuts",
    });
    expect(rankResults("clipboard watch", entries)[0]?.target).toEqual({
      kind: "settings",
      panel: "general",
      anchor: "clipboard-mr",
    });
    expect(rankResults("secret-credential-value", entries)).toEqual([]);
    expect(
      entries.some(
        (entry) =>
          entry.target.kind === "settings" && entry.target.panel === "ai",
      ),
    ).toBe(false);
    expect(
      entries.some(
        (entry) =>
          entry.target.kind === "settings" &&
          entry.target.anchor === "fetch-interval",
      ),
    ).toBe(false);
  });
  it("indexes the effective shortcut, not a displaced platform default", () => {
    const find = (hotkeys: Record<string, string | null>) =>
      settingResults(t, { ...DEFAULT_SETTINGS, hotkeys }).find(
        (entry) => entry.key === "setting:keyboard:keyboard:show-shortcuts",
      );
    expect(find({ "show-shortcuts": "Control+Alt+F12" })?.keywords).toContain(
      "Control+Alt+F12",
    );
    expect(find({ "show-shortcuts": null })?.keywords).toContain("unbound");
  });
  it("orders title matches before secondary matches and deduplicates identical identities", () => {
    const entries: GlobalResult[] = [
      {
        key: "a",
        label: "Repository",
        detail: "zoom",
        category: "Repositories",
        target: { kind: "repo", path: "a" },
      },
      {
        key: "b",
        label: "Zoom",
        detail: "appearance",
        category: "Settings",
        target: { kind: "settings", panel: "appearance", anchor: "zoom" },
      },
    ];
    expect(
      rankResults("zoom", [...entries, ...entries]).map((entry) => entry.key),
    ).toEqual(["b", "a"]);
  });
  it("returns only unambiguous exact paths and locations, no code snippets or credential paths", () => {
    const paths = new Set(["src/a:b.ts", "src/normal.ts", ".env"]);
    const found = grepLocations(
      "src/a:b.ts:2:some needle\nsrc/normal.ts:3:needle:2:stale\n.env:1:needle secret\n[... additional matches truncated]",
      paths,
      "needle",
    );
    expect(found).toEqual({
      partial: true,
      results: [
        { path: "src/a:b.ts", line: 2, column: 6 },
        { path: "src/normal.ts", line: 3, column: 1 },
      ],
    });
    expect(searchablePath("config/.env.production")).toBe(false);
    expect(searchablePath("data/id_ed25519")).toBe(false);
    expect(searchablePath("src/normal.ts")).toBe(true);
  });
});

function SettingsTargetFixture() {
  const root = useRef<HTMLDivElement>(null);
  const panel = useUiStore((s) => s.settingsTarget);
  useSearchSettingLanding(
    panel === "appearance" ? "appearance" : "general",
    root,
    true,
  );
  return (
    <div ref={root}>
      {panel === "appearance" && (
        <button type="button" data-settings-anchor="zoom">
          Interface zoom
        </button>
      )}
    </div>
  );
}
it("opens a concrete settings target through the real palette and focuses the exact control", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false } },
  });
  client.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    hideAi: true,
  });
  function Host() {
    const palette = useCommandPalette();
    return (
      <>
        <button type="button" onClick={palette.show}>
          Open search
        </button>
        <SettingsTargetFixture />
        <CommandPalette {...palette} />
      </>
    );
  }
  render(
    <QueryClientProvider client={client}>
      <Host />
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Open search" }));
  await user.type(
    screen.getByRole("textbox", { name: "Search commands" }),
    "interface zoom",
  );
  const row = await screen.findByRole("button", {
    name: /Interface zoom.*Appearance/,
  });
  await user.click(row);
  await waitFor(() =>
    expect(
      screen.getByRole("button", { name: "Interface zoom" }),
    ).toHaveFocus(),
  );
  expect(
    screen.getByRole("button", { name: "Interface zoom" }),
  ).toHaveAttribute("data-global-search-highlight", "true");
  act(() => useUiStore.getState().noteUserInteraction());
});
it("uses explicit panel route rather than changing the setting value", () => {
  render(<SettingsTargetFixture />);
  act(() => openSearchSetting("appearance", "zoom"));
  expect(useUiStore.getState().view).toBe("settings");
  expect(screen.getByRole("button", { name: "Interface zoom" })).toHaveFocus();
});

it("searches only hydrated conversation message fields and lands on the exact local turn", async () => {
  const turn = {
    prompt: "first prompt",
    narration: "we resolved the module",
    followUps: [{ id: "f", prompt: "followup needle" }],
    status: "done" as const,
    statusText: "secret status",
    commitHash: null,
    costUsd: null,
    error: "secret error",
  };
  expect(searchTurnMatches(turn, "needle")).toBe(true);
  expect(searchTurnMatches(turn, "secret status")).toBe(false);
  expect(searchTurnMatches(turn, "secret error")).toBe(false);
  const unpin = vi.fn();
  const turns = [turn, turn];
  function SessionFixture() {
    const root = useRef<HTMLDivElement>(null);
    useSearchSessionLanding("local-session", turns, root, unpin);
    return (
      <div ref={root}>
        <div data-global-search-turn="0">First turn</div>
        <div data-global-search-turn="1">Second turn</div>
      </div>
    );
  }
  render(<SessionFixture />);
  act(() => requestSearchSessionTurn("local-session", 1, "needle"));
  await waitFor(() =>
    expect(screen.getByText("Second turn")).toHaveAttribute(
      "data-global-search-highlight",
      "true",
    ),
  );
  expect(document.activeElement).toBe(screen.getByText("Second turn"));
  expect(screen.getByText("First turn")).not.toHaveAttribute(
    "data-global-search-highlight",
  );
  expect(unpin).toHaveBeenCalledTimes(1);
});

it("lets a user-selected global GitHub result use its exact fallback URL even when the My Works queue excludes GitHub", async () => {
  const client = new QueryClient();
  client.setQueryData(settingsKeys.settings, {
    ...DEFAULT_SETTINGS,
    myWorkIncludeGitHub: false,
    recentRepos: [],
  });
  const url = "https://github.com/example/global-search/pull/98765";
  await navigateSearch(client, {
    kind: "work",
    item: {
      provider: "github",
      host: "github.com",
      number: 98765,
      title: "Synthetic search result",
      isPullRequest: true,
      isDraft: false,
      repoFullName: "example/global-search",
      repoOwner: "example",
      repoName: "global-search",
      url,
      updatedAt: "2027-01-01T00:00:00Z",
    },
  });
  expect(openUrl).toHaveBeenCalledWith(url);
});
