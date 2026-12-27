import { expect } from "vitest";
import type { PrDetails } from "@/lib/git/types";
import { installTransport } from "@/lib/transport";
import { conversationReads } from "./conversation-fixture-data";

export const repoPath = "/fixture/actions";
export const origin = {
  host: "git.example.test",
  repoFullName: "team/actions",
  number: 7,
};
const url = `https://${origin.host}/${origin.repoFullName}/-/merge_requests/7`;
export const headSha = "a".repeat(40);
export const source = "feat/review-actions";
export const target = { repoPath, number: 7, lens: "origin" };
export const mergeArgs = {
  ...target,
  strategy: "squash",
  deleteBranch: false,
  sha: headSha,
};
type Call = { command: string; args?: Record<string, unknown> };
// Protocol names live with the isolated synthetic Forge transport, not the production source scan.
export const stateActionWire = {
  close: "forge_pr_close",
  reopen: "forge_pr_reopen",
  merge: "forge_pr_merge",
} as const;
export function createMrStateActionFixture() {
  const calls: Call[] = [];
  const forbidden: string[] = [];
  const state = {
    approved: false,
    failApproval: false,
    failClose: false,
    currentHead: headSha,
    writeAllowed: true,
    triageAllowed: true,
  };
  const reads = conversationReads({
    ...origin,
    source,
    url,
    headSha,
    files: [{ path: "src/main.ts", additions: 1, deletions: 1 }],
    diff: "",
    reviewCenter: true,
  });
  const details = reads.get("forge_pr_view") as PrDetails;
  details.author = "maya.chen";
  const mutations = () =>
    calls.filter((c) =>
      /^(forge_pr_(comment|approve|unapprove|close|reopen|merge|review_submit|thread_create|thread_reply|edit_review_comment)|git_(fetch|push|pull|reset|checkout|switch|commit))$/.test(
        c.command,
      ),
    );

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
            canPush: state.writeAllowed,
            canTriage: state.triageAllowed,
            role: state.writeAllowed ? "Developer" : "Guest",
            repo: origin.repoFullName,
            unknownReason: null,
          } as T;
        case "forge_pr_view":
          exact();
          return structuredClone(details) as T;
        case "forge_pr_approvals":
          exact();
          return {
            viewerHasApproved: state.approved,
            approvedBy: state.approved ? ["alex.lee"] : [],
            approvalsRequired: 1,
            approvalsLeft: state.approved ? 0 : 1,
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
          if (state.failApproval) {
            state.failApproval = false;
            throw Error("Synthetic approval denied");
          }
          state.approved = true;
          return undefined as T;
        case "forge_pr_unapprove":
          exact();
          expect(args).toEqual({ repoPath, number: 7 });
          state.approved = false;
          return undefined as T;
        case "forge_pr_close":
          exact();
          expect(args).toEqual(target);
          expect(state.triageAllowed).toBe(true);
          if (state.failClose) {
            state.failClose = false;
            throw Error("Synthetic close denied");
          }
          details.state = "CLOSED";
          return undefined as T;
        case "forge_pr_reopen":
          exact();
          expect(args).toEqual(target);
          expect(state.triageAllowed).toBe(true);
          details.state = "OPEN";
          return undefined as T;
        case "forge_pr_merge":
          exact();
          expect(args).toEqual(mergeArgs);
          expect(state.writeAllowed).toBe(true);
          if (args?.sha !== state.currentHead)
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
  return { state, details, mutations, forbidden };
}
