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
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RemotePrView } from "@/features/pulls/RemotePrView";
import type { PrDetails } from "@/lib/git/types";
import { useHotkeysListener } from "@/lib/hotkeys/hotkeys";
import { MrDocumentDraftScope } from "@/lib/pulls/mr-document-drafts";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { documentId } from "@/lib/stores/work-documents";
import { getTransport, installTransport } from "@/lib/transport";
import { conversationReads } from "../../test/apple-review-browser/conversation-fixture-data";
import { stubCanvas } from "./canvas-stub";

vi.mock("@/lib/settings/api", async (original) => ({
  ...(await original<typeof import("@/lib/settings/api")>()),
  loadSettings: async () => structuredClone(DEFAULT_SETTINGS),
}));
vi.mock("@tauri-apps/api/window", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/window")>()),
  getCurrentWindow: () => ({ setTitle: async () => undefined }),
}));

const repoPath = "/fixture/mr-section-contract";
const origin = {
  host: "git.example.test",
  repoFullName: "team/mr-section-contract",
  number: 7,
};
const url = `https://${origin.host}/${origin.repoFullName}/-/merge_requests/7`;
const textPatch = (path: string, before: string, after: string) =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-${before}\n+${after}\n`;
const head = "a".repeat(40),
  previousCommit = "b".repeat(40);
const refs = {
  baseSha: "b".repeat(40),
  startSha: "c".repeat(40),
  headSha: head,
};
const comparison = { headSha: head, targetBranch: "master", refs };
const doc = {
  ...origin,
  url,
  title: "Exact context MR",
  repoPath,
  repoName: "mr-section-contract",
  section: "conversation" as const,
};
const id = documentId(doc);
const rows = [
  { path: "first.ts", before: "const first = 1;", after: "const first = 2;" },
  {
    path: "modified.ts",
    before: "const updated = 10;",
    after: "const updated = 20;",
  },
];
const patch = rows.map((f) => textPatch(f.path, f.before, f.after)).join("");
const commitPatch = textPatch(
  "modified.ts",
  "const updated = 4;",
  "const updated = 10;",
);
let client: QueryClient;
let calls: { command: string; args?: Record<string, unknown> }[];
let forbidden: string[];
const previousTransport = getTransport();
beforeEach(() => {
  stubCanvas();
  vi.stubGlobal("innerWidth", 1440);
  Element.prototype.scrollIntoView ??= () => undefined;
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(800);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1200);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 1200,
    bottom: 800,
    width: 1200,
    height: 800,
    toJSON: () => ({}),
  });
  calls = [];
  forbidden = [];
  useUiStore.setState(useUiStore.getInitialState(), true);
  useUiStore.setState({
    view: "repo",
    repoPath,
    repoTab: "pulls",
    selectedPr: { kind: "remote", id: "7" },
    workDocuments: { documents: [doc], activeId: id },
  });
  const reads = conversationReads({
    ...origin,
    url,
    source: "feat/context",
    headSha: head,
    files: rows.map((f) => ({ path: f.path, additions: 1, deletions: 1 })),
    diff: patch,
    reviewCenter: true,
  });
  const details = {
    ...(reads.get("forge_pr_view") as PrDetails),
    title: doc.title,
    gitlabDiffRefs: refs,
  };
  const bytes = (text: string) => ({
    base64: btoa(text),
    size: text.length,
    mime: null,
    tooLarge: false,
  });
  installTransport({
    async invoke<T>(
      command: string,
      args?: Record<string, unknown>,
    ): Promise<T> {
      calls.push({ command, args });
      switch (command) {
        case "record_diagnostic_event":
          return undefined as T;
        case "git_repo_identity":
          return (repoPath + "/.git") as T;
        case "repo_origin_path":
          return {
            host: origin.host,
            authority: origin.host,
            path: origin.repoFullName,
            provider: "gitlab",
          } as T;
        case "validate_repo":
          return { root: repoPath, name: doc.repoName } as T;
        case "forge_pr_view":
          expect(args).toMatchObject({ repoPath, number: 7, lens: "origin" });
          return structuredClone(details) as T;
        case "forge_pr_diff":
          expect(args).toMatchObject({ repoPath, number: 7, lens: "origin" });
          if (args?.expectedComparison)
            expect(args.expectedComparison).toEqual(comparison);
          return patch as T;
        case "forge_pr_commit_diff":
          expect(args).toMatchObject({
            repoPath,
            number: 7,
            oid: previousCommit,
            lens: "origin",
          });
          return commitPatch as T;
        case "forge_commit_comments":
          expect(args).toMatchObject({
            repoPath,
            sha: previousCommit,
            lens: "origin",
          });
          return [] as T;
        case "git_pr_snapshot_comparison": {
          const row = rows.find((r) => r.path === args?.filePath)!;
          expect(row).toBeDefined();
          expect(args).toMatchObject({
            repoPath,
            number: 7,
            headSha: head,
            lens: "origin",
          });
          return {
            baseSha: refs.baseSha,
            headSha: head,
            oldPath: row.path,
            newPath: row.path,
            before: bytes(row.before),
            after: bytes(row.after),
            patch: textPatch(row.path, row.before, row.after),
          } as T;
        }
        case "git_pr_snapshot_files":
          return rows.map((r) => ({ path: r.path, undecodable: false })) as T;
        case "git_pr_snapshot_file":
          return bytes(rows.find((r) => r.path === args?.filePath)!.after) as T;
        case "git_objects_present":
          return false as T;
        case "agent_detect":
        case "forge_pr_external_reviews":
        case "forge_repo_labels":
          return [] as T;
        case "read_agent_commands":
        case "read_repo_instructions":
        case "read_repo_ai_ignore":
        case "read_repo_syntax":
          return null as T;
        case "agent_progress_settings":
          return { scopeRoots: [], autoTrackRegistered: false } as T;
        default:
          if (reads.has(command))
            return structuredClone(reads.get(command)) as T;
          if (
            /^(forge_pr_(approve|merge|close|comment|edit|reopen|review_submit|thread_create)|git_(fetch|pull|push|checkout|commit|reset|switch))$/.test(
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
  installTransport(previousTransport);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  expect(forbidden).toEqual([]);
});
function Host() {
  useHotkeysListener();
  return (
    <MrDocumentDraftScope id={id}>
      <RemotePrView repoPath={repoPath} number={7} retainedDocument />
    </MrDocumentDraftScope>
  );
}
it("routes exact earlier commit while retaining selected MR file and head search across Review and Changes", async () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(settingsKeys.settings, {
    ...structuredClone(DEFAULT_SETTINGS),
    diffFileListCollapsed: false,
  });
  const user = userEvent.setup();
  const { container } = render(
    <QueryClientProvider client={client}>
      <Host />
    </QueryClientProvider>,
  );
  await screen.findByText(doc.title);
  const nav = within(
    screen.getByRole("navigation", { name: "Review sections" }),
  );
  await user.click(nav.getByRole("button", { name: /^Changes/ }));
  await waitFor(() =>
    expect(
      container.querySelector('[role="treeitem"][data-path="modified.ts"]'),
    ).not.toBeNull(),
  );
  await user.click(
    container.querySelector(
      '[role="treeitem"][data-path="modified.ts"]',
    ) as HTMLElement,
  );
  await waitFor(() =>
    expect(
      useUiStore
        .getState()
        .workDocuments.documents.find((d) => documentId(d) === id)
        ?.selectedPath,
    ).toBe("modified.ts"),
  );
  await screen.findByRole(
    "group",
    { name: "Diff of modified.ts" },
    { timeout: 10000 },
  );
  expect(
    calls.some(
      (c) =>
        c.command === "forge_pr_diff" &&
        c.args?.expectedComparison &&
        (c.args.expectedComparison as { headSha: string }).headSha === head,
    ),
  ).toBe(true);
  await user.click(nav.getByRole("button", { name: "Find in review section" }));
  await user.click(screen.getByRole("button", { name: "Search entire MR" }));
  const modal = await screen.findByRole("dialog", {
    name: "Search MR changes",
  });
  fireEvent.change(within(modal).getByRole("searchbox"), {
    target: { value: "updated = 20" },
  });
  await within(modal).findByText("1 matching line in 1 file");
  await user.click(
    within(modal).getByRole("button", { name: "Minimize search" }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Search MR changes" }),
    ).toBeNull(),
  );
  await user.click(nav.getByRole("button", { name: /^Commits/ }));
  await waitFor(() =>
    expect(
      container.querySelector('[data-row="' + previousCommit + '"]'),
    ).not.toBeNull(),
  );
  await user.click(
    container.querySelector(
      '[data-row="' + previousCommit + '"]',
    ) as HTMLElement,
  );
  await waitFor(() =>
    expect(container.querySelector(".ge-commit-detail")).not.toBeNull(),
  );
  await waitFor(() =>
    expect(
      calls.some(
        (c) =>
          c.command === "forge_pr_commit_diff" &&
          c.args?.oid === previousCommit,
      ),
    ).toBe(true),
  );
  const commitView = container.querySelector(".ge-commit-detail")!;
  expect(commitView).toHaveTextContent("feat: index workspace package sources");
  await user.click(nav.getByRole("button", { name: /^Review$/ }));
  expect(nav.getByRole("button", { name: /^Review$/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await user.click(nav.getByRole("button", { name: /^Changes/ }));
  await waitFor(() =>
    expect(
      useUiStore
        .getState()
        .workDocuments.documents.find((d) => documentId(d) === id)
        ?.selectedPath,
    ).toBe("modified.ts"),
  );
  await screen.findByRole(
    "group",
    { name: "Diff of modified.ts" },
    { timeout: 10000 },
  );
  expect(
    calls.some(
      (c) =>
        c.command === "forge_pr_diff" &&
        c.args?.expectedComparison &&
        (c.args.expectedComparison as { headSha: string }).headSha === head,
    ),
  ).toBe(true);
  await user.click(
    nav.getByRole("button", { name: "Restore search: updated = 20" }),
  );
  const restored = await screen.findByRole("dialog", {
    name: "Search MR changes",
  });
  expect(within(restored).getByRole("searchbox")).toHaveValue("updated = 20");
  expect(
    await within(restored).findByRole("button", {
      name: /modified.ts.*After line 1/,
    }),
  ).toBeVisible();
  expect(forbidden).toEqual([]);
});
