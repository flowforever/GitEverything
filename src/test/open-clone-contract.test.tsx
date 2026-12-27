// The picker/clone and native Git/store APIs are synthetic boundaries;
// the real dialog, useOpenRecordedRepo, validation and tab landing are not.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { open } from "@tauri-apps/plugin-dialog";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";
import { usePickAndOpenRepo } from "@/features/repository/useOpenRepoByPath";
import { CloneRepoDialog } from "@/features/welcome/CloneRepoDialog";
import { cloneRepo, forgeListRepos, validateRepo } from "@/lib/git/api";
import { addRecentRepo, loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { repositoryDocumentId } from "@/lib/stores/work-documents";
import { toastError } from "@/lib/toast";

vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@/lib/git/api", async (original) => ({
  ...(await original<typeof import("@/lib/git/api")>()),
  validateRepo: vi.fn(),
  cloneRepo: vi.fn(),
  forgeListRepos: vi.fn(),
}));
vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  addRecentRepo: vi.fn(),
  loadSettings: vi.fn(),
}));
vi.mock("@/features/repository/repo-shell-prefetch", () => ({
  warmRepoShell: vi.fn(async () => undefined),
}));
vi.mock("@/lib/toast", async (original) => ({
  ...(await original<typeof import("@/lib/toast")>()),
  toastError: vi.fn(),
}));
const ui = () => useUiStore.getState();
const existing = { root: "/fixture/other", name: "other" };
const local = { root: "/fixture/local", name: "local" };
const clone = { root: "/fixture/clones/demo", name: "demo" };
const invalid = "/fixture/not-a-git-repo";
const parent = "/fixture/clones";
const url = "https://git.example.test/team/demo.git";
const baseline = () =>
  ui().workDocuments.repositories?.map((x) => x.repoPath) ?? [];
function Host() {
  const pick = usePickAndOpenRepo();
  const [show, setShow] = useState(false);
  return (
    <>
      <button type="button" onClick={() => void pick()}>
        Open repository
      </button>
      <button type="button" onClick={() => setShow(true)}>
        Clone repository
      </button>
      <CloneRepoDialog open={show} onOpenChange={setShow} />
    </>
  );
}
function mount() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(settingsKeys.settings, DEFAULT_SETTINGS);
  render(
    <QueryClientProvider client={client}>
      <Host />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
beforeEach(() => {
  vi.clearAllMocks();
  useUiStore.setState(useUiStore.getInitialState(), true);
  ui().openRepo(existing);
  vi.mocked(loadSettings).mockResolvedValue(DEFAULT_SETTINGS);
  vi.mocked(addRecentRepo).mockResolvedValue(DEFAULT_SETTINGS);
  vi.mocked(forgeListRepos).mockResolvedValue({
    viewer: "fixture-user",
    repos: [],
    ownedNamespaces: [],
  });
});
it("picker Cancel and invalid folder do not register a checkout; valid retry lands the exact new tab", async () => {
  vi.mocked(open)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(invalid)
    .mockResolvedValueOnce(local.root);
  vi.mocked(validateRepo)
    .mockRejectedValueOnce({
      kind: "notARepo",
      message: "Not a git repository",
    })
    .mockResolvedValueOnce(local);
  const user = mount();
  const before = baseline();
  await user.click(screen.getByRole("button", { name: "Open repository" }));
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1));
  expect(validateRepo).not.toHaveBeenCalled();
  expect(addRecentRepo).not.toHaveBeenCalled();
  expect(baseline()).toEqual(before);
  await user.click(screen.getByRole("button", { name: "Open repository" }));
  await waitFor(() =>
    expect(validateRepo).toHaveBeenCalledExactlyOnceWith(invalid),
  );
  expect(addRecentRepo).not.toHaveBeenCalled();
  expect(ui().repoPath).toBe(existing.root);
  expect(baseline()).toEqual(before);
  await user.click(screen.getByRole("button", { name: "Open repository" }));
  await waitFor(() => expect(ui().repoPath).toBe(local.root));
  expect(addRecentRepo).toHaveBeenCalledExactlyOnceWith({
    path: local.root,
    name: local.name,
  });
  expect(ui().repoTab).toBe("changes");
  expect(ui().workDocuments.activeId).toBe(
    repositoryDocumentId({ repoPath: local.root }),
  );
  expect(baseline()).toEqual([...before, local.root]);
});

it("actual URL clone rejects failure and invalid result without registering; exact retry records and lands once", async () => {
  vi.mocked(cloneRepo)
    .mockRejectedValueOnce(new Error("occupied destination"))
    .mockResolvedValueOnce(invalid)
    .mockResolvedValueOnce(clone.root);
  vi.mocked(validateRepo)
    .mockRejectedValueOnce({
      kind: "notARepo",
      message: "Clone failed validation",
    })
    .mockResolvedValueOnce(clone);
  const user = mount();
  const before = baseline();
  const setup = async () => {
    await user.click(screen.getByRole("button", { name: "Clone repository" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("tab", { name: "URL" }));
    const remote = within(dialog).getByPlaceholderText(
      "https://github.com/user/repo.git",
    );
    const dest = within(dialog).getByPlaceholderText(
      "Choose a folder to clone into…",
    );
    await user.type(remote, url);
    await user.clear(dest);
    await user.type(dest, parent);
    return dialog;
  };
  let dialog = await setup();
  await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(cloneRepo).not.toHaveBeenCalled();
  expect(addRecentRepo).not.toHaveBeenCalled();
  dialog = await setup();
  const submit = () =>
    user.click(within(dialog).getByRole("button", { name: "Clone" }));
  await submit();
  await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
  expect(validateRepo).not.toHaveBeenCalled();
  expect(addRecentRepo).not.toHaveBeenCalled();
  expect(baseline()).toEqual(before);
  await submit();
  await waitFor(() => expect(toastError).toHaveBeenCalledTimes(2));
  expect(validateRepo).toHaveBeenCalledExactlyOnceWith(invalid);
  expect(addRecentRepo).not.toHaveBeenCalled();
  expect(baseline()).toEqual(before);
  await submit();
  await waitFor(() => expect(ui().repoPath).toBe(clone.root));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(vi.mocked(cloneRepo).mock.calls).toEqual(
    Array.from({ length: 3 }, () => [url, parent, undefined, false]),
  );
  expect(vi.mocked(validateRepo).mock.calls).toEqual([[invalid], [clone.root]]);
  expect(addRecentRepo).toHaveBeenCalledExactlyOnceWith({
    path: clone.root,
    name: clone.name,
  });
  expect(ui().repoTab).toBe("changes");
  expect(ui().workDocuments.activeId).toBe(
    repositoryDocumentId({ repoPath: clone.root }),
  );
  expect(baseline()).toEqual([...before, clone.root]);
});
