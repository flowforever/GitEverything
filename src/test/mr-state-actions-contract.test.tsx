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
import type { PrDetails } from "@/lib/git/types";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useConfirm } from "@/lib/stores/confirm";
import { useUiStore } from "@/lib/stores/ui";
import { getTransport, installTransport } from "@/lib/transport";
import { conversationReads } from "../../test/apple-review-browser/conversation-fixture-data";

vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: async () => structuredClone(DEFAULT_SETTINGS),
}));
vi.mock("@tauri-apps/api/window", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({ setTitle: async () => undefined }),
}));

const repoPath = "/fixture/actions";
const origin = {
  host: "git.example.test",
  repoFullName: "team/actions",
  number: 7,
};
const url = `https://${origin.host}/${origin.repoFullName}/-/merge_requests/7`;
const headSha = "a".repeat(40);
const source = "feat/review-actions";
const target = { repoPath, number: 7, lens: "origin" };
const mergeArgs = {
  ...target,
  strategy: "squash",
  deleteBranch: false,
  sha: headSha,
};
type Call = { command: string; args?: Record<string, unknown> };
const previous = getTransport();
let client: QueryClient;
let calls: Call[];
let forbidden: string[];
let details: PrDetails;
let approved: boolean;
let failApproval: boolean;
let failClose: boolean;
let currentHead: string;
let writeAllowed: boolean;
let triageAllowed: boolean;
let reads: Map<string, unknown>;
const mutations = () =>
  calls.filter((c) =>
    /^(forge_pr_(comment|approve|unapprove|close|reopen|merge|review_submit|thread_create|thread_reply|edit_review_comment)|git_(fetch|push|pull|reset|checkout|switch|commit))$/.test(
      c.command,
    ),
  );

beforeEach(() => {
  calls = [];
  forbidden = [];
  approved = false;
  failApproval = false;
  failClose = false;
  currentHead = headSha;
  writeAllowed = true;
  triageAllowed = true;
  useUiStore.setState(useUiStore.getInitialState(), true);
  useUiStore.setState({ repoPath });
  useConfirm.setState({ request: null, requestHold: null });
  reads = conversationReads({
    ...origin,
    source,
    url,
    headSha,
    files: [{ path: "src/main.ts", additions: 1, deletions: 1 }],
    diff: "",
    reviewCenter: true,
  });
  details = reads.get("forge_pr_view") as PrDetails;
  details.author = "maya.chen";
  installTransport({
    async invoke<T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> {
      calls.push({ command, args });
      const exact = () => expect(args).toMatchObject({ repoPath, number: 7 });
      switch (command) {
        case "validate_repo":
          return { root: repoPath, name: "actions" } as T;
        case "repo_origin_path":
          return {
            host: origin.host,
            authority: origin.host,
            path: origin.repoFullName,
            provider: "gitlab",
          } as T;
        case "git_repo_identity":
          return (repoPath + "/.git") as T;
        case "record_diagnostic_event":
          return undefined as T;
        case "forge_repo_write_access":
          return {
            canPush: writeAllowed,
            canTriage: triageAllowed,
            role: writeAllowed ? "Developer" : "Guest",
            repo: origin.repoFullName,
            unknownReason: null,
          } as T;
        case "forge_pr_view":
          exact();
          return structuredClone(details) as T;
        case "forge_pr_approvals":
          exact();
          return {
            viewerHasApproved: approved,
            approvedBy: approved ? ["alex.lee"] : [],
            approvalsRequired: 1,
            approvalsLeft: approved ? 0 : 1,
            viewerRequestedChanges: false,
          } as T;
        case "forge_pr_comment":
          exact();
          expect(args).toEqual({
            ...target,
            body: "LGTM",
            asBot: null,
            attachments: null,
          });
          details.comments.push({
            ...details.comments[0],
            id: "900",
            author: "alex.lee",
            body: "LGTM",
            viewerDidAuthor: true,
          });
          return { failedAttachments: [] } as T;
        case "forge_pr_approve":
          exact();
          expect(args).toEqual(target);
          if (failApproval) {
            failApproval = false;
            throw Error("Synthetic approval denied");
          }
          approved = true;
          return undefined as T;
        case "forge_pr_unapprove":
          exact();
          expect(args).toEqual({ repoPath, number: 7 });
          approved = false;
          return undefined as T;
        case "forge_pr_close":
          exact();
          expect(args).toEqual(target);
          expect(triageAllowed).toBe(true);
          if (failClose) {
            failClose = false;
            throw Error("Synthetic close denied");
          }
          details.state = "CLOSED";
          return undefined as T;
        case "forge_pr_reopen":
          exact();
          expect(args).toEqual(target);
          expect(triageAllowed).toBe(true);
          details.state = "OPEN";
          return undefined as T;
        case "forge_pr_merge":
          exact();
          expect(args).toEqual(mergeArgs);
          expect(writeAllowed).toBe(true);
          if (args?.sha !== currentHead)
            throw Error("Synthetic 409: head revision moved");
          details.state = "MERGED";
          return { queued: false, cleanupWarning: null } as T;
        case "git_fetch":
          expect(args).toEqual({ repoPath });
          expect(details.state).toBe("MERGED");
          return undefined as T;
        default:
          if (reads.has(command))
            return structuredClone(reads.get(command)) as T;
          if (
            /^(forge_pr_(comment|approve|unapprove|close|reopen|merge|review_submit|thread_create|thread_reply|edit_review_comment)|git_(fetch|push|pull|reset|checkout|switch|commit))$/.test(
              command,
            )
          )
            forbidden.push(command);
          throw Error("Unexpected synthetic command " + command);
      }
    },
  });
});
afterEach(() => {
  cleanup();
  client?.clear();
  installTransport(previous);
  expect(forbidden).toEqual([]);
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
    failApproval = true;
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
    failClose = true;
    await userEvent.click(btn("Close"));
    await confirm("Close merge request");
    await waitFor(() =>
      expect(mutations()).toEqual([
        { command: "forge_pr_close", args: target },
      ]),
    );
    await visible("Close");
    expect(details.state).toBe("OPEN");
    await userEvent.click(btn("Close"));
    await confirm("Close merge request");
    await visible("Reopen");
    expect(details.state).toBe("CLOSED");
    await userEvent.click(btn("Reopen"));
    await visible("Close");
    expect(details.state).toBe("OPEN");
    expect(mutations()).toEqual([
      { command: "forge_pr_close", args: target },
      { command: "forge_pr_close", args: target },
      { command: "forge_pr_reopen", args: target },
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
    expect(details.state).toBe("MERGED");
    expect(mutations()).toEqual([
      { command: "forge_pr_merge", args: mergeArgs },
      { command: "git_fetch", args: { repoPath } },
    ]);
  });
  it("denies explicit no push or triage and missing head without sending a write", async () => {
    writeAllowed = false;
    triageAllowed = false;
    details.headSha = null;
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
    details.headSha = null;
    details.commits = [];
    delete details.gitlabDiffRefs;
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
    currentHead = "c".repeat(40);
    mount();
    await openMerge();
    await confirm("Squash and merge");
    await waitFor(() =>
      expect(mutations()).toEqual([
        { command: "forge_pr_merge", args: mergeArgs },
      ]),
    );
    await visible("Merge");
    expect(details.state).toBe("OPEN");
    expect(screen.queryByText("Merged", { exact: true })).toBeNull();
    expect(mutations()).toEqual([
      { command: "forge_pr_merge", args: mergeArgs },
    ]);
  });
});
