import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DiffLanguagePicker } from "@/features/diff/DiffLanguagePicker";
import { ReviewQuickOpen } from "@/features/pulls/definition/ReviewQuickOpen";
import type { DefinitionScope } from "@/features/pulls/definition/use-review-definition";
import {
  gitPrSnapshotFile,
  gitPrSnapshotFiles,
} from "@/lib/git/api/pr-snapshot";
import { loadSettings, saveSettingsMerged } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";

vi.mock("@/lib/git/api/pr-snapshot", async (original) => ({
  ...(await original<typeof import("@/lib/git/api/pr-snapshot")>()),
  gitPrSnapshotFiles: vi.fn(),
  gitPrSnapshotFile: vi.fn(),
}));
vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
  saveSettingsMerged: vi.fn(),
}));

const head = "a".repeat(40);
const scope: DefinitionScope = {
  repoPath: "/isolated/repo",
  number: 734,
  lens: "upstream",
  headSha: head,
  path: "src/changed.ts",
  enabled: true,
  comparisonSupported: true,
};
const files = [
  { path: "src/changed.ts", undecodable: false },
  { path: "src/exact.ts", undecodable: false },
  { path: "vendor/exact.ts", undecodable: false },
  { path: "src/exact-other.ts", undecodable: false },
  { path: "src/undecodable.ts", undecodable: true },
];
const clients: QueryClient[] = [];
function mount(node: React.ReactNode, settings = DEFAULT_SETTINGS) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  client.setQueryData(settingsKeys.settings, settings);
  return render(
    <QueryClientProvider client={client}>{node}</QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(gitPrSnapshotFiles).mockResolvedValue(files);
});
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
});

it("Quick Open uses exact MR snapshot and line, excludes undecodable files, scopes changed files, and never reads a blob before selecting", async () => {
  const user = userEvent.setup();
  const select = vi.fn(),
    close = vi.fn();
  mount(
    <ReviewQuickOpen
      scope={scope}
      changedPaths={["src/changed.ts"]}
      select={select}
      close={close}
    />,
  );
  await screen.findByRole("button", { name: "src/exact.ts" });
  expect(gitPrSnapshotFiles).toHaveBeenCalledExactlyOnceWith(
    scope.repoPath,
    scope.number,
    head,
    scope.lens,
  );
  expect(
    screen.queryByRole("button", { name: "src/undecodable.ts" }),
  ).toBeNull();
  const field = screen.getByRole("textbox", { name: "Find a file by path" });
  await user.click(screen.getByRole("button", { name: "Changed files" }));
  expect(screen.queryByRole("button", { name: "src/exact.ts" })).toBeNull();
  await user.type(field, "exact.ts:27");
  expect(screen.getByRole("status")).toHaveTextContent("No matching files");
  expect(select).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "MR snapshot" }));
  expect(
    await screen.findByRole("button", { name: "src/exact.ts" }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "vendor/exact.ts" })).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "src/exact-other.ts" }),
  ).toBeNull();
  expect(gitPrSnapshotFile).not.toHaveBeenCalled();
  await user.click(field);
  await user.keyboard("{ArrowDown}{Enter}");
  expect(select).toHaveBeenCalledExactlyOnceWith("vendor/exact.ts", 27, head);
  expect(gitPrSnapshotFile).not.toHaveBeenCalled();
  await user.keyboard("{Escape}");
  expect(close).toHaveBeenCalledExactlyOnceWith();
  expect(select).toHaveBeenCalledTimes(1);
});

it("Quick Open exposes snapshot failure and retries the same identity instead of selecting an unverified target", async () => {
  const user = userEvent.setup();
  const select = vi.fn();
  vi.mocked(gitPrSnapshotFiles).mockRejectedValueOnce(new Error("offline"));
  mount(
    <ReviewQuickOpen
      scope={scope}
      changedPaths={["src/changed.ts"]}
      select={select}
      close={vi.fn()}
    />,
  );
  expect(
    await screen.findByText("Could not load files from this MR snapshot."),
  ).toBeVisible();
  const field = screen.getByRole("textbox", { name: "Find a file by path" });
  await user.type(field, "src/exact.ts:4{Enter}");
  expect(select).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  await user.click(await screen.findByRole("button", { name: "src/exact.ts" }));
  expect(select).toHaveBeenCalledExactlyOnceWith("src/exact.ts", 4, head);
  expect(gitPrSnapshotFiles).toHaveBeenCalledTimes(2);
  expect(gitPrSnapshotFiles).toHaveBeenNthCalledWith(
    1,
    scope.repoPath,
    scope.number,
    head,
    scope.lens,
  );
  expect(gitPrSnapshotFiles).toHaveBeenNthCalledWith(
    2,
    scope.repoPath,
    scope.number,
    head,
    scope.lens,
  );
});

it("live syntax picker persists only the selected extension mapping, synchronizes another file, and restores automatic detection", async () => {
  const initial = { ...DEFAULT_SETTINGS, syntaxMap: { py: "python" } };
  let stored: typeof DEFAULT_SETTINGS = initial;
  vi.mocked(loadSettings).mockImplementation(async () => stored);
  vi.mocked(saveSettingsMerged).mockImplementation(async (settings) => {
    stored = { ...settings };
    return stored;
  });
  const user = userEvent.setup();
  mount(
    <>
      <div data-testid="first">
        <DiffLanguagePicker filePath="src/one.ts" />
      </div>
      <div data-testid="second">
        <DiffLanguagePicker filePath="src/two.ts" />
      </div>
    </>,
    initial,
  );
  const first = within(screen.getByTestId("first"));
  const second = within(screen.getByTestId("second"));
  const original = first.getByRole("button").getAttribute("title");
  expect(original).toBe(second.getByRole("button").getAttribute("title"));
  await user.click(first.getByRole("button"));
  await user.type(screen.getByPlaceholderText("Search languages…"), "python");
  await user.click(screen.getByRole("button", { name: /^Python\s*python$/i }));
  await waitFor(() => expect(saveSettingsMerged).toHaveBeenCalledTimes(1));
  expect(saveSettingsMerged).toHaveBeenLastCalledWith({
    ...initial,
    syntaxMap: { py: "python", ts: "python" },
  });
  await waitFor(() =>
    expect(second.getByRole("button")).toHaveAttribute(
      "title",
      "Syntax: Python",
    ),
  );
  await user.click(second.getByRole("button"));
  await user.click(screen.getByRole("button", { name: "Auto-detect" }));
  await waitFor(() => expect(saveSettingsMerged).toHaveBeenCalledTimes(2));
  expect(saveSettingsMerged).toHaveBeenLastCalledWith(initial);
  await waitFor(() =>
    expect(first.getByRole("button")).toHaveAttribute("title", original),
  );
  expect(gitPrSnapshotFile).not.toHaveBeenCalled();
});
