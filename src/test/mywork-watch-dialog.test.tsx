import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WatchMrDialog } from "@/features/mywork/WatchMrDialog";
import { changeWatch, proposalKey } from "@/features/mywork/watch-mr-actions";
import type { MyWorkItem } from "@/lib/git/types";
import type { WatchedMergeRequest } from "@/lib/git/types/gitlab-work";
import {
  type AppSettings,
  loadSettings,
  saveSettingsPatch,
} from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys, useSettings } from "@/lib/settings/queries";

type WatchResolution = WatchedMergeRequest;
type WatchSettings = AppSettings & { myWorkWatchedMergeRequests: string[] };

const native = vi.hoisted(() => ({
  resolve: vi.fn<(url: string, check: boolean) => Promise<WatchResolution>>(),
  paste: vi.fn<() => Promise<string | null>>(),
}));
vi.mock("@/lib/git/api/gitlab-work", async (original) => ({
  ...(await original<typeof import("@/lib/git/api/gitlab-work")>()),
  gitlabResolveMergeRequest: native.resolve,
  gitlabClipboardMergeRequestUrl: native.paste,
}));
vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
  saveSettingsPatch: vi.fn(),
}));

const CANONICAL =
  "https://git.example.test/team/subgroup/repo/-/merge_requests/7";
const PASTED = `${CANONICAL}?diff_id=24#note_99`;
const OTHER = "https://git.other.test/other/repo/-/merge_requests/9";
const ITEM: MyWorkItem = {
  number: 7,
  title: "Retain this merge request",
  isPullRequest: true,
  isDraft: false,
  repoFullName: "team/subgroup/repo",
  repoOwner: "team/subgroup",
  repoName: "repo",
  host: "git.example.test",
  url: CANONICAL,
  updatedAt: "2026-11-17T01:00:00Z",
  authorLogin: "another-user",
  labels: [],
  labelColors: {},
  provider: "gitlab",
};

let stored: WatchSettings;

beforeEach(() => {
  stored = {
    ...structuredClone(DEFAULT_SETTINGS),
    myWorkWatchedMergeRequests: [],
  };
  native.resolve.mockReset();
  native.paste.mockReset();
  native.paste.mockResolvedValue(CANONICAL);
  native.resolve.mockResolvedValue({ item: ITEM, state: "opened" });
  vi.mocked(loadSettings).mockImplementation(async () =>
    structuredClone(stored),
  );
  vi.mocked(saveSettingsPatch).mockReset();
  vi.mocked(saveSettingsPatch).mockImplementation(async (patch) => {
    stored = { ...stored, ...structuredClone(patch) };
    return structuredClone(stored);
  });
});

function Host({ initial }: { initial?: WatchResolution }) {
  const [open, setOpen] = useState(!!initial);
  const settings = useSettings();
  const watched =
    (settings.data as WatchSettings | undefined)?.myWorkWatchedMergeRequests ??
    [];
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Watch MR…
      </button>
      <WatchMrDialog open={open} onOpenChange={setOpen} initial={initial} />
      <output aria-label="Watched merge requests">{watched.join("\n")}</output>
    </>
  );
}

function show(initial?: WatchResolution) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Host initial={initial} />
    </QueryClientProvider>,
  );
}

async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Watch MR…" }));
  return screen.findByRole("dialog", { name: "Add Watch" });
}

async function pasteAndVerify(
  user: ReturnType<typeof userEvent.setup>,
  url = PASTED,
) {
  const input = await screen.findByRole("textbox", {
    name: "Merge request URL",
  });
  await user.click(input);
  await user.paste(url);
  await user.click(screen.getByRole("button", { name: "Verify link" }));
  return input;
}

const ELIGIBILITY = { accountId: "42", login: "viewer", nonparticipant: true };
const CLIP: WatchResolution = {
  item: ITEM,
  state: "opened",
  eligibility: ELIGIBILITY,
};
async function confirm(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText(ITEM.title);
  expect(saveSettingsPatch).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Watch MR" }));
}

describe("Add Watch popup", () => {
  it("verifies first, saves only after explicit Watch and persists canonical URL after remount", async () => {
    stored.myWorkWatchedMergeRequests = [OTHER];
    const user = userEvent.setup();
    const first = show();
    await open(user);
    await pasteAndVerify(user, `  ${PASTED}  `);
    await confirm(user);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(native.resolve).toHaveBeenNthCalledWith(1, PASTED, false);
    expect(native.resolve).toHaveBeenNthCalledWith(2, CANONICAL, false);
    expect(saveSettingsPatch).toHaveBeenCalledWith({
      myWorkWatchedMergeRequests: [OTHER, CANONICAL],
    });
    first.unmount();
    show();
    await waitFor(() =>
      expect(screen.getByLabelText("Watched merge requests")).toHaveTextContent(
        CANONICAL,
      ),
    );
  });
  it("uses only the native qualified explicit Paste action", async () => {
    const user = userEvent.setup();
    show();
    await open(user);
    await user.click(screen.getByRole("button", { name: "Paste" }));
    await waitFor(() =>
      expect(
        screen.getByRole("textbox", { name: "Merge request URL" }),
      ).toHaveValue(CANONICAL),
    );
    expect(native.paste).toHaveBeenCalledOnce();
    expect(native.resolve).not.toHaveBeenCalled();
    expect(saveSettingsPatch).not.toHaveBeenCalled();
  });
  it("refuses duplicate, closed, and failed links without a write", async () => {
    stored.myWorkWatchedMergeRequests = [CANONICAL];
    const user = userEvent.setup();
    show();
    await open(user);
    await pasteAndVerify(user);
    await screen.findByText(ITEM.title);
    expect(screen.getByRole("button", { name: "Watch MR" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    expect(saveSettingsPatch).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    native.resolve.mockResolvedValueOnce({ item: ITEM, state: "closed" });
    await open(user);
    await pasteAndVerify(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(/closed/i);
    expect(saveSettingsPatch).not.toHaveBeenCalled();
  });
  it("rechecks changed state at confirmation", async () => {
    native.resolve
      .mockResolvedValueOnce({ item: ITEM, state: "opened" })
      .mockResolvedValueOnce({ item: ITEM, state: "closed" });
    const user = userEvent.setup();
    show();
    await open(user);
    await pasteAndVerify(user);
    await confirm(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(/closed/i);
    expect(saveSettingsPatch).not.toHaveBeenCalled();
  });
  it("persists a verified merged MR only after explicit confirmation and rechecks state", async () => {
    stored.myWorkWatchedMergeRequests = [OTHER];
    native.resolve.mockResolvedValue({ item: ITEM, state: "merged" });
    const user = userEvent.setup();
    show();
    await open(user);
    await pasteAndVerify(user);
    expect(saveSettingsPatch).not.toHaveBeenCalled();
    await confirm(user);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(native.resolve).toHaveBeenCalledTimes(2);
    expect(saveSettingsPatch).toHaveBeenCalledExactlyOnceWith({
      myWorkWatchedMergeRequests: [OTHER, CANONICAL],
    });
    expect(stored.myWorkWatchedMergeRequests).toEqual([OTHER, CANONICAL]);
  });
  it("supports merged MR and actionable 100-watch limit", async () => {
    stored.myWorkWatchedMergeRequests = Array.from(
      { length: 100 },
      (_, i) => `${OTHER.slice(0, -1)}${i + 100}`,
    );
    native.resolve.mockResolvedValue({ item: ITEM, state: "merged" });
    const user = userEvent.setup();
    show();
    await open(user);
    await pasteAndVerify(user);
    await confirm(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(/100/);
    expect(saveSettingsPatch).not.toHaveBeenCalled();
  });
  it("keeps resolver and settings errors inline and retries", async () => {
    native.resolve.mockRejectedValueOnce(new Error("Cannot reach GitLab"));
    vi.mocked(saveSettingsPatch).mockRejectedValueOnce(new Error("disk full"));
    const user = userEvent.setup();
    show();
    await open(user);
    await pasteAndVerify(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Cannot reach GitLab",
    );
    await user.click(screen.getByRole("button", { name: "Verify link" }));
    await confirm(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
    await user.click(screen.getByRole("button", { name: "Watch MR" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(stored.myWorkWatchedMergeRequests).toEqual([CANONICAL]);
  });
  it("does not persist a prefilled clipboard proposal on Not now", async () => {
    const user = userEvent.setup();
    show(CLIP);
    await screen.findByText(ITEM.title);
    await user.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(native.resolve).not.toHaveBeenCalled();
    expect(saveSettingsPatch).not.toHaveBeenCalled();
  });
  it("explicit clipboard Watch requires the same verified account and nonparticipation", async () => {
    native.resolve
      .mockResolvedValueOnce({
        ...CLIP,
        eligibility: { ...ELIGIBILITY, accountId: "43" },
      })
      .mockResolvedValueOnce(CLIP);
    const user = userEvent.setup();
    show(CLIP);
    await confirm(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(/account/);
    expect(saveSettingsPatch).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Watch MR" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(native.resolve).toHaveBeenLastCalledWith(CANONICAL, true);
    expect(stored.myWorkWatchedMergeRequests).toEqual([CANONICAL]);
  });
  it("serializes add/remove and supports unwatch without a remote request", async () => {
    const client = new QueryClient();
    client.setQueryData(settingsKeys.settings, {
      ...stored,
      myWorkWatchedMergeRequests: [OTHER],
    });
    const save = vi.fn(
      async (patch: { myWorkWatchedMergeRequests: string[] }) => {
        const next = { ...stored, ...patch };
        client.setQueryData(settingsKeys.settings, next);
        return next;
      },
    );
    await Promise.all([
      changeWatch(client, save, CANONICAL, true),
      changeWatch(client, save, OTHER, false),
    ]);
    expect(save).toHaveBeenNthCalledWith(1, {
      myWorkWatchedMergeRequests: [OTHER, CANONICAL],
    });
    expect(save).toHaveBeenNthCalledWith(2, {
      myWorkWatchedMergeRequests: [CANONICAL],
    });
    expect(native.resolve).not.toHaveBeenCalled();
  });
  it("qualifies only exact open/merged verified nonparticipant GitLab identity", () => {
    expect(proposalKey(CLIP)).toBeTruthy();
    expect(proposalKey({ ...CLIP, state: "merged" })).toBe(proposalKey(CLIP));
    expect(proposalKey({ ...CLIP, state: "closed" })).toBeNull();
    expect(proposalKey({ ...CLIP, eligibility: null })).toBeNull();
    expect(
      proposalKey({
        ...CLIP,
        eligibility: { ...ELIGIBILITY, nonparticipant: false },
      }),
    ).toBeNull();
    expect(
      proposalKey({ ...CLIP, item: { ...ITEM, provider: "github" } }),
    ).toBeNull();
  });
});
