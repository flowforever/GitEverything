import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialogHost } from "@/components/confirm-dialog-host";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useConfirm } from "@/lib/stores/confirm";
import { useUiStore } from "@/lib/stores/ui";
import { getTransport, installTransport } from "@/lib/transport";
import {
  createMrStateActionFixture,
  mergeArgs,
  repoPath,
  source,
  stateActionWire,
  target,
} from "../../test/apple-review-browser/mr-state-actions-fixture";

vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: async () => structuredClone(DEFAULT_SETTINGS),
}));
vi.mock("@tauri-apps/api/window", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({ setTitle: async () => undefined }),
}));

const previous = getTransport();
let client: QueryClient;
let fixture: ReturnType<typeof createMrStateActionFixture>;
const mutations = () => fixture.mutations();
beforeEach(() => {
  useUiStore.setState(useUiStore.getInitialState(), true);
  useUiStore.setState({ repoPath });
  useConfirm.setState({ request: null, requestHold: null });
  fixture = createMrStateActionFixture();
});
afterEach(() => {
  cleanup();
  client?.clear();
  installTransport(previous);
  expect(fixture.forbidden).toEqual([]);
});
function mount() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(settingsKeys.settings, structuredClone(DEFAULT_SETTINGS));
  render(
    <QueryClientProvider client={client}>
      <RemotePrView repoPath={repoPath} number={7} />
      <ConfirmDialogHost />
    </QueryClientProvider>,
  );
}
const btn = (label: string) => screen.getByRole("button", { name: label });
const dialog = () => screen.getByRole("dialog");
const visible = async (label: string) =>
  waitFor(() =>
    expect(btn(label)).not.toHaveAttribute("aria-disabled", "true"),
  );
async function openMerge() {
  await visible("Merge");
  await userEvent.click(btn("Merge"));
  await userEvent.click(
    await screen.findByRole("menuitem", { name: "Squash and merge" }),
  );
  await screen.findByRole("dialog", { name: "Merge merge request #7?" });
  expect(dialog()).toHaveTextContent(source);
}
async function confirm(label: string) {
  await userEvent.click(within(dialog()).getByRole("button", { name: label }));
}
describe("MR state action wire contracts", () => {
  it("keeps LGTM a comment and approval refusal rollback approve withdraw distinct", async () => {
    mount();
    await visible("LGTM");
    expect(btn("Approve")).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(btn("LGTM"));
    await screen.findByText("LGTM", { selector: "p" });
    expect(btn("Approve")).toHaveAttribute("aria-pressed", "false");
    fixture.state.failApproval = true;
    await userEvent.click(btn("Approve"));
    await waitFor(() =>
      expect(
        mutations().filter((c) => c.command === "forge_pr_approve"),
      ).toHaveLength(1),
    );
    await visible("Approve");
    expect(btn("Approve")).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(btn("Approve"));
    await waitFor(() =>
      expect(btn("Approved")).toHaveAttribute("aria-pressed", "true"),
    );
    await userEvent.click(btn("Approved"));
    await waitFor(() =>
      expect(btn("Approve")).toHaveAttribute("aria-pressed", "false"),
    );
    expect(mutations()).toEqual([
      {
        command: "forge_pr_comment",
        args: { ...target, body: "LGTM", asBot: null, attachments: null },
      },
      { command: "forge_pr_approve", args: target },
      { command: "forge_pr_approve", args: target },
      { command: "forge_pr_unapprove", args: { repoPath, number: 7 } },
    ]);
  });
  it("cancels Close without a write and exact refusal then successful close reopens the same MR", async () => {
    mount();
    await visible("Close");
    await userEvent.click(btn("Close"));
    await screen.findByRole("dialog", { name: "Close merge request #7?" });
    expect(mutations()).toEqual([]);
    await confirm("Cancel");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await visible("Close");
    expect(mutations()).toEqual([]);
    fixture.state.failClose = true;
    await userEvent.click(btn("Close"));
    await confirm("Close merge request");
    await waitFor(() =>
      expect(mutations()).toEqual([
        { command: stateActionWire.close, args: target },
      ]),
    );
    await visible("Close");
    expect(fixture.details.state).toBe("OPEN");
    await userEvent.click(btn("Close"));
    await confirm("Close merge request");
    await visible("Reopen");
    expect(fixture.details.state).toBe("CLOSED");
    await userEvent.click(btn("Reopen"));
    await visible("Close");
    expect(fixture.details.state).toBe("OPEN");
    expect(mutations()).toEqual([
      { command: stateActionWire.close, args: target },
      { command: stateActionWire.close, args: target },
      { command: stateActionWire.reopen, args: target },
    ]);
  });
  it("cancels Merge then sends one exact displayed revision strategy and marks only confirmed merge as merged", async () => {
    mount();
    await openMerge();
    expect(mutations()).toEqual([]);
    await confirm("Cancel");
    expect(mutations()).toEqual([]);
    await openMerge();
    await confirm("Squash and merge");
    await waitFor(() =>
      expect(screen.getByText("Merged", { exact: true })).toBeVisible(),
    );
    expect(screen.queryByRole("button", { name: "Merge" })).toBeNull();
    expect(fixture.details.state).toBe("MERGED");
    expect(mutations()).toEqual([
      { command: stateActionWire.merge, args: mergeArgs },
      { command: "git_fetch", args: { repoPath } },
    ]);
  });
  it("denies explicit no push or triage and missing head without sending a write", async () => {
    fixture.state.writeAllowed = false;
    fixture.state.triageAllowed = false;
    fixture.details.headSha = null;
    mount();
    await waitFor(() =>
      expect(btn("Close")).toHaveAttribute("aria-disabled", "true"),
    );
    expect(btn("Close")).toHaveAccessibleDescription(/Requires triage/);
    expect(btn("Merge")).toHaveAttribute("aria-disabled", "true");
    expect(btn("Merge")).toHaveAccessibleDescription(/Requires write/);
    // Fire events at the held handlers too; no confirmation and no writes.
    fireEvent.click(btn("Close"));
    fireEvent.click(btn("Merge"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mutations()).toEqual([]);
  });
  it("holds merge when the head cannot be read even with push permission", async () => {
    fixture.details.headSha = null;
    fixture.details.commits = [];
    delete fixture.details.gitlabDiffRefs;
    mount();
    await waitFor(() =>
      expect(btn("Merge")).toHaveAttribute("aria-disabled", "true"),
    );
    expect(btn("Merge")).toHaveAccessibleDescription(
      /couldn't load the head commit/i,
    );
    fireEvent.click(btn("Merge"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(mutations()).toEqual([]);
  });
  it("refuses a server moved head without retry fetch or false merged state", async () => {
    fixture.state.currentHead = "c".repeat(40);
    mount();
    await openMerge();
    await confirm("Squash and merge");
    await waitFor(() =>
      expect(mutations()).toEqual([
        { command: stateActionWire.merge, args: mergeArgs },
      ]),
    );
    await visible("Merge");
    expect(fixture.details.state).toBe("OPEN");
    expect(screen.queryByText("Merged", { exact: true })).toBeNull();
    expect(mutations()).toEqual([
      { command: stateActionWire.merge, args: mergeArgs },
    ]);
  });
});
