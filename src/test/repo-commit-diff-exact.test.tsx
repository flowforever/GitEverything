import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { DiffViewer } from "@/features/diff/DiffViewer";
import {
  type HistoryChangesSelection,
  HistoryWorkspaceDetail,
} from "@/features/history/HistoryWorkspaceDetail";
import { FileRow } from "@/features/repository/FileRow";
import {
  commitOnRemote,
  forgeCommitComments,
  forgeCommitDiff,
  forgeStatus,
  ghCommitAuthorAvatars,
  gitApplyPartial,
  gitBlobSizes,
  gitCommitDetails,
  gitCommitFileDiff,
  gitCommitFiles,
  gitCommitParents,
  gitDiffFile,
  gitFileBase64,
  gitLog,
  gitStage,
  gitStatus,
  gitUnstage,
  readRepoBranchRules,
} from "@/lib/git/api";
import type {
  FileDiff,
  FileEntry,
  ForgeStatus,
  RepoStatus,
} from "@/lib/git/types";
import { loadSettings } from "@/lib/settings/api";
import { DEFAULT_SETTINGS } from "@/lib/settings/heal";
import { settingsKeys } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";
import { stubCanvas } from "./canvas-stub";
import { unmockedCommands } from "./setup";

vi.mock("@/lib/git/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/git/api")>()),
  commitOnRemote: vi.fn(),
  forgeCommitComments: vi.fn(),
  forgeCommitDiff: vi.fn(),
  forgeStatus: vi.fn(),
  ghCommitAuthorAvatars: vi.fn(),
  gitApplyPartial: vi.fn(),
  gitBlobSizes: vi.fn(),
  gitCommitDetails: vi.fn(),
  gitCommitFileDiff: vi.fn(),
  gitCommitFiles: vi.fn(),
  gitCommitParents: vi.fn(),
  gitDiffFile: vi.fn(),
  gitFileBase64: vi.fn(),
  gitLog: vi.fn(),
  gitStage: vi.fn(),
  gitStatus: vi.fn(),
  gitUnstage: vi.fn(),
  readRepoBranchRules: vi.fn(),
}));
vi.mock("@/lib/settings/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/settings/api")>()),
  loadSettings: vi.fn(),
}));
const repo = "/contract/repo",
  hash = "a".repeat(40),
  current = "c".repeat(40),
  parent = "b".repeat(40);
const rows = [
  {
    path: "added.txt",
    oldPath: null,
    kind: "added" as const,
    staged: true,
    added: 2,
    deleted: 0,
  },
  {
    path: "deleted.txt",
    oldPath: "deleted.txt",
    kind: "deleted" as const,
    staged: true,
    added: 0,
    deleted: 1,
  },
  {
    path: "modified.txt",
    oldPath: "modified.txt",
    kind: "modified" as const,
    staged: false,
    added: 2,
    deleted: 2,
  },
  {
    path: "renamed.txt",
    oldPath: "before.txt",
    kind: "renamed" as const,
    staged: true,
    added: 2,
    deleted: 2,
  },
];
type Row = (typeof rows)[number];
const stats = rows.map(({ path, added, deleted }) => ({
  path,
  added,
  deleted,
  isBinary: false,
  binaryKind: null,
}));
const entries: FileEntry[] = rows.map((r) => ({
  path: r.path,
  ...(r.kind === "renamed" ? { origPath: r.oldPath! } : {}),
  staged: r.staged ? r.kind : null,
  unstaged: r.staged ? null : r.kind,
}));
const settings = {
  ...DEFAULT_SETTINGS,
  diffViewMode: "split" as const,
  diffFileListCollapsed: false,
};
const details = (h: string) => ({
  hash: h,
  subject: "Pinned contract " + h.slice(0, 4),
  body: "",
  author: "Ada",
  authorEmail: "",
  date: "2026-10-01T00:00:00Z",
  committerDate: "2026-10-01T00:00:00Z",
  parents: [parent],
  tags: [],
  isMerge: false,
});
const text = (r: Row, side: "old" | "new", scope: "working" | "commit") => {
  if (r.kind === "added")
    return side === "old"
      ? null
      : `${scope} created one\n${scope} created two\n`;
  if (r.kind === "deleted")
    return side === "new" ? null : `${scope} removed one\n`;
  return (
    Array.from({ length: 12 }, (_, i) =>
      i === 1 || i === 10
        ? `${scope} ${side} ${r.kind} line-${i + 1}`
        : `${scope} shared ${r.kind} line-${i + 1}`,
    ).join("\n") + "\n"
  );
};
function packet(r: Row, scope: "working" | "commit"): FileDiff {
  const old = r.oldPath ?? r.path,
    before = text(r, "old", scope),
    after = text(r, "new", scope);
  const rename =
    r.kind === "renamed"
      ? `similarity index 61%\nrename from ${old}\nrename to ${r.path}\n`
      : "";
  const mode =
    r.kind === "added"
      ? "new file mode 100644\n"
      : r.kind === "deleted"
        ? "deleted file mode 100644\n"
        : "";
  const body =
    r.kind === "added"
      ? `@@ -0,0 +1,2 @@\n+${scope} created one\n+${scope} created two\n`
      : r.kind === "deleted"
        ? `@@ -1 +0,0 @@\n-${scope} removed one\n`
        : `@@ -1,3 +1,3 @@\n ${scope} shared ${r.kind} line-1\n-${scope} old ${r.kind} line-2\n+${scope} new ${r.kind} line-2\n ${scope} shared ${r.kind} line-3\n@@ -10,3 +10,3 @@\n ${scope} shared ${r.kind} line-10\n-${scope} old ${r.kind} line-11\n+${scope} new ${r.kind} line-11\n ${scope} shared ${r.kind} line-12\n`;
  return {
    filePath: r.path,
    ...(r.kind === "renamed" ? { oldPath: old } : {}),
    isBinary: false,
    isTruncated: false,
    undecodable: false,
    text: `diff --git a/${old} b/${r.path}\n${mode}${rename}--- ${before === null ? "/dev/null" : "a/" + old}\n+++ ${after === null ? "/dev/null" : "b/" + r.path}\n${body}`,
  };
}
const violations: string[] = [];
const fail = (msg: string): never => {
  violations.push(msg);
  throw new Error(msg);
};
const clients: QueryClient[] = [];
beforeAll(stubCanvas);
beforeEach(() => {
  violations.length = 0;
  unmockedCommands.length = 0;
  vi.clearAllMocks();
  vi.mocked(loadSettings).mockResolvedValue(settings);
  vi.mocked(gitBlobSizes).mockResolvedValue({ oldSize: null, newSize: null });
  vi.mocked(forgeStatus).mockResolvedValue({
    provider: "gitlab",
    installed: false,
    authenticated: false,
    repo: "team/repo",
    host: "git.test",
    login: null,
    capabilities: {},
    implemented: {},
  } as unknown as ForgeStatus);
  vi.mocked(forgeCommitComments).mockResolvedValue([]);
  vi.mocked(forgeCommitDiff).mockResolvedValue("");
  vi.mocked(commitOnRemote).mockResolvedValue(false);
  vi.mocked(readRepoBranchRules).mockResolvedValue(null);
  vi.mocked(ghCommitAuthorAvatars).mockResolvedValue([]);
  vi.mocked(gitLog).mockResolvedValue([]);
  vi.mocked(gitStatus).mockResolvedValue({
    branch: { name: "main", oid: current, detached: false, upstream: null },
    entries,
  } as unknown as RepoStatus);
  vi.mocked(gitCommitDetails).mockImplementation(async (p, h) =>
    p === repo && h === hash ? details(h) : fail("wrong commit details"),
  );
  vi.mocked(gitCommitParents).mockImplementation(async (p, h) =>
    p === repo && h === hash
      ? [{ hash: parent, subject: "parent" }]
      : fail("wrong parent"),
  );
  vi.mocked(gitCommitFiles).mockImplementation(async (p, h) =>
    p === repo && h === hash ? stats : fail("wrong commit files"),
  );
  vi.mocked(gitDiffFile).mockImplementation(
    async (p, path, staged, untracked, iw) => {
      const r = rows.find((r) => r.path === path);
      if (!r || p !== repo || staged !== r.staged || untracked || iw)
        return fail(
          "wrong working diff " +
            JSON.stringify({ p, path, staged, untracked, iw }),
        );
      return packet(r, "working");
    },
  );
  vi.mocked(gitCommitFileDiff).mockImplementation(async (p, h, path, iw) => {
    const r = rows.find((r) => r.path === path);
    if (!r || p !== repo || h !== hash || iw) return fail("wrong commit diff");
    return packet(r, "commit");
  });
  vi.mocked(gitFileBase64).mockImplementation(async (p, rev, path) => {
    const scope = rev === hash || rev === hash + "~1" ? "commit" : "working";
    const r = rows.find((r) => r.path === path || r.oldPath === path);
    if (!r || p !== repo) return fail("wrong file read");
    const old = scope === "commit" ? hash + "~1" : r.staged ? "HEAD" : ":0",
      next = scope === "commit" ? hash : r.staged ? ":0" : null;
    const side = rev === old ? "old" : rev === next ? "new" : null;
    if (!side || path !== (side === "old" ? (r.oldPath ?? r.path) : r.path))
      return fail(
        "wrong source revision/path " + JSON.stringify({ p, rev, path }),
      );
    const value = text(r, side, scope);
    return value === null
      ? null
      : {
          base64: btoa(value),
          mime: null,
          size: value.length,
          tooLarge: false,
        };
  });
  useUiStore.setState({
    repoPath: repo,
    repoName: "repo",
    repoTab: "changes",
    selectedFile: null,
  });
});
afterEach(() => {
  cleanup();
  for (const c of clients.splice(0)) c.clear();
  expect(violations).toEqual([]);
  expect(gitApplyPartial).not.toHaveBeenCalled();
  expect(gitStage).not.toHaveBeenCalled();
  expect(gitUnstage).not.toHaveBeenCalled();
  expect(
    unmockedCommands.filter((c) =>
      /^(?:git_(?:stage|unstage|apply|checkout|commit$|push)|forge_.*(?:comment_create|approve))/.test(
        c,
      ),
    ),
  ).toEqual([]);
});
function provider(children: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(client);
  client.setQueryData(settingsKeys.settings, settings);
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
function WorkingFixture({ r }: { r: Row }) {
  const selected = useUiStore((s) => s.selectedFile);
  return (
    <>
      <FileRow
        entry={entries[rows.indexOf(r)]}
        kind={r.kind}
        staged={r.staged}
        selected={selected?.path === r.path}
        active={selected?.path === r.path}
        disabled={false}
        checking={false}
        tabStop={true}
        stat={stats[rows.indexOf(r)]}
        onSelect={(entry, stage) =>
          useUiStore
            .getState()
            .selectFile({ path: entry.path, staged: stage, untracked: false })
        }
        onToggle={() => fail("unexpected toggle")}
        onOpen={() => fail("unexpected open")}
      />
      <DiffViewer repoPath={repo} />
    </>
  );
}
function HistoryFixture() {
  const [changes, setChanges] = useState<HistoryChangesSelection | null>(null);
  return (
    <HistoryWorkspaceDetail
      repoPath={repo}
      hash={hash}
      currentHash={hash}
      changes={changes}
      onChange={setChanges}
    />
  );
}
function countLabel(r: Row) {
  return `${r.added} ${r.added === 1 ? "line" : "lines"} added, ${r.deleted} ${r.deleted === 1 ? "line" : "lines"} deleted`;
}
function lineRows(host: Element, side: "old" | "new") {
  return [...host.querySelectorAll("tr[data-line]")].flatMap((row) => {
    const split = row.querySelector(
      `td.diff-line-${side}-num [data-line-num],td[data-side="${side}"] [data-line-num]`,
    );
    const unified = row.querySelector(
      `td.diff-line-num [data-line-${side}-num]`,
    );
    const n = Number(
      split?.getAttribute("data-line-num") ??
        unified?.getAttribute(`data-line-${side}-num`),
    );
    if (!Number.isFinite(n) || n <= 0) return [];
    const cell =
      split?.closest("td")?.nextElementSibling ??
      row.querySelector("td.diff-line-content") ??
      unified?.closest("td")?.nextElementSibling;
    const value = cell?.querySelector("[data-template]")?.textContent;
    return value === undefined
      ? []
      : [
          [
            n,
            value,
            cell
              ?.querySelector("[data-operator]")
              ?.getAttribute("data-operator") ?? "",
          ],
        ];
  });
}
async function exactPaint(
  container: HTMLElement,
  r: Row,
  scope: "working" | "commit",
) {
  const expected = (side: "old" | "new") => {
    const v = text(r, side, scope);
    return v === null
      ? []
      : v
          .trimEnd()
          .split("\n")
          .map((line, i) => [i + 1, line])
          .filter(
            ([n]) =>
              r.kind === "added" ||
              r.kind === "deleted" ||
              [1, 2, 3, 10, 11, 12].includes(Number(n)),
          );
  };
  await waitFor(
    () => {
      const roots = [
        ...container.querySelectorAll(`[data-diff-file-path="${r.path}"]`),
      ];
      const host = roots.find((e) => e.querySelector("tr[data-line]"));
      expect(host).toBeTruthy();
      if (!host) throw Error("missing exact paint");
      for (const side of ["old", "new"] as const)
        expect(lineRows(host, side).map((x) => x.slice(0, 2))).toEqual(
          expected(side),
        );
      expect(lineRows(host, "old").filter((x) => x[2] === "-")).toHaveLength(
        r.deleted,
      );
      expect(lineRows(host, "new").filter((x) => x[2] === "+")).toHaveLength(
        r.added,
      );
    },
    { timeout: 6000 },
  );
  if (r.oldPath)
    expect(gitFileBase64).toHaveBeenCalledWith(
      repo,
      scope === "commit" ? hash + "~1" : r.staged ? "HEAD" : ":0",
      r.oldPath,
      false,
    );
  if (r.kind !== "deleted")
    expect(gitFileBase64).toHaveBeenCalledWith(
      repo,
      scope === "commit" ? hash : r.staged ? ":0" : null,
      r.path,
      false,
    );
}
describe("exact local and historical Diff contract", () => {
  it.each(rows)(
    "paints $kind Repo index/worktree with exact path counts hunk rows and revision reads",
    async (r) => {
      const v = render(provider(<WorkingFixture r={r} />));
      const row = screen.getByRole("option");
      expect(within(row).getByText(countLabel(r))).toBeInTheDocument();
      await userEvent.click(row);
      await exactPaint(v.container, r, "working");
      expect(gitDiffFile).toHaveBeenCalledWith(
        repo,
        r.path,
        r.staged,
        false,
        false,
      );
    },
  );
  it.each(rows)(
    "paints $kind Commit Detail with exact parent and commit path counts hunk rows",
    async (r) => {
      const v = render(provider(<HistoryFixture />));
      const overview = await screen.findByTitle(r.path);
      expect(within(overview).getByText(countLabel(r))).toBeInTheDocument();
      await userEvent.click(overview);
      await exactPaint(v.container, r, "commit");
      expect(gitCommitFiles).toHaveBeenCalledWith(repo, hash);
      expect(gitCommitFileDiff).toHaveBeenCalledWith(repo, hash, r.path, false);
      const diff = await screen.findByRole("group", {
        name: `Diff of ${r.path}`,
      });
      expect(diff).toHaveAttribute("data-diff-file-path", r.path);
      if (r.kind === "renamed")
        expect(diff).toHaveAttribute("data-diff-old-file-path", r.oldPath);
    },
  );
});
