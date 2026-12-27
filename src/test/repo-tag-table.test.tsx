import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TagsPanel } from "@/features/tags/TagsPanel";
import { gitCheckoutCommit, gitListTags } from "@/lib/git/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { useUiStore } from "@/lib/stores/ui";

const { tags } = vi.hoisted(() => ({
  tags: [
    {
      name: "v1.8.2",
      target: "92af6d1111111111111111111111111111111111",
      date: "2026-12-24T00:00:00Z",
      annotated: true,
      subject: "Release workspace navigation",
    },
    {
      name: "v1.8.1",
      target: "66c28e0222222222222222222222222222222222",
      date: "2026-12-22T00:00:00Z",
      annotated: false,
      subject: "Preserve search state",
    },
  ],
}));

vi.mock("@/lib/git/api", async (original) => ({
  ...(await original<typeof import("@/lib/git/api")>()),
  gitListTags: vi.fn(async () => tags),
  gitCheckoutCommit: vi.fn(),
  forgeStatus: vi.fn(() => new Promise(() => undefined)),
  gitStatus: vi.fn(() => new Promise(() => undefined)),
  gitBranches: vi.fn(() => new Promise(() => undefined)),
  gitRemoteBranches: vi.fn(() => new Promise(() => undefined)),
  gitRecentCommits: vi.fn(() => new Promise(() => undefined)),
}));

vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(async () => DEFAULT_SETTINGS),
}));

const repo = "/synthetic/repo";
const clients: QueryClient[] = [];
Element.prototype.scrollIntoView ??= () => undefined;
afterEach(() => {
  cleanup();
  for (const client of clients.splice(0)) client.clear();
  useUiStore.setState(useUiStore.getInitialState(), true);
});

function show(listOnly: boolean) {
  useUiStore.setState({ repoPath: repo, repoTab: "tags", selectedTag: null });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  return render(
    <QueryClientProvider client={client}>
      <TagsPanel repoPath={repo} listOnly={listOnly} />
    </QueryClientProvider>,
  );
}

describe("repository tag table", () => {
  it("displays fetched commit information and keeps row selection and filtering", async () => {
    const user = userEvent.setup();
    show(true);
    const first = await screen.findByRole("button", { name: /v1\.8\.2/ });
    expect(
      within(first).getByText("Release workspace navigation"),
    ).toBeVisible();
    expect(within(first).getByText("92af6d1")).toBeVisible();
    await user.click(first);
    expect(useUiStore.getState().selectedTag).toEqual({ tag: "v1.8.2" });
    await user.keyboard("{ArrowDown}");
    expect(useUiStore.getState().selectedTag).toEqual({ tag: "v1.8.1" });
    await user.type(
      screen.getByRole("textbox", { name: "Filter tags" }),
      "v1.8.2",
    );
    expect(screen.queryByRole("button", { name: /v1\.8\.1/ })).toBeNull();
  });

  it("filters by tag name, exposes the exact full target SHA and preserves selection on clearing without checkout", async () => {
    const user = userEvent.setup();
    show(true);
    const input = await screen.findByRole("textbox", { name: "Filter tags" });
    await user.type(input, "v1.8.2");
    const row = await screen.findByRole("button", { name: /v1\.8\.2/ });
    expect(within(row).getByTitle(tags[0].target)).toBeVisible();
    expect(within(row).queryByTitle(tags[1].target)).toBeNull();
    expect(screen.queryByRole("button", { name: /v1\.8\.1/ })).toBeNull();
    await user.click(row);
    expect(useUiStore.getState().selectedTag).toEqual({ tag: tags[0].name });
    await user.clear(input);
    expect(
      await screen.findByRole("button", { name: /v1\.8\.1/ }),
    ).toBeVisible();
    expect(useUiStore.getState().selectedTag).toEqual({ tag: tags[0].name });
    expect(gitListTags).toHaveBeenCalledWith(repo);
    expect(gitCheckoutCommit).not.toHaveBeenCalled();
  });

  it("retains the condensed row when the detail pane is visible", async () => {
    show(false);
    const first = await screen.findByRole("button", { name: /v1\.8\.2/ });
    expect(
      within(first).queryByText("Release workspace navigation"),
    ).toBeNull();
    expect(within(first).queryByText("92af6d1")).toBeNull();
  });
});
