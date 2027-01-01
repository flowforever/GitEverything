import type { ChangedSearchResult } from "@/features/pulls/PrDiffSearch";
import {
  type RepoSearchSnapshot,
  repoSearchKey,
  searchRepoChanges,
} from "@/features/repository/repo-keyword-search";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  forgeStatus,
  gitBranches,
  gitFindCommitsByPrefix,
  gitGrepAtRef,
  gitListFilesAtCommit,
  gitLog,
  gitStatus,
  validateRepo,
} from "@/lib/git/api";
import { gitlabWorkAccounts, gitlabWorkItems } from "@/lib/git/api/gitlab-work";
import { githubWorkAccounts, githubWorkItems } from "@/lib/git/api/work-paging";
import { isSessionBranchName } from "@/lib/git/ref-name";
import type { MyWorkItem, RepoStatus } from "@/lib/git/types";
import { listUserWorktrees } from "@/lib/git/worktree";
import { queryTokens } from "@/lib/hotkeys/search";
import type { AppSettings, RecentRepo } from "@/lib/settings/api";
import { documentId, repositoryDocumentId } from "@/lib/stores/work-documents";
import { invoke } from "@/lib/tauri/invoke";
import {
  type GlobalResult,
  grepLocations,
  rankResults,
  scoreResult,
  searchablePath,
} from "./results";

export interface SearchReport {
  results: GlobalResult[];
  partial: boolean;
  failures: number;
  continuation?: LocalContinuation[];
}
type LocalContinuation =
  | { kind: "commits"; repo: RecentRepo; head: string; skip: number }
  | {
      kind: "changes";
      snapshot: RepoSearchSnapshot;
      scope: string;
      previous: ChangedSearchResult;
    };
const sha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const noReport = (): SearchReport => ({
  results: [],
  partial: false,
  failures: 0,
});

export function workResult(item: MyWorkItem): GlobalResult {
  return {
    key: `${item.isPullRequest ? "review" : "issue"}:${documentId(item)}`,
    label: item.title,
    detail: `${item.repoFullName} · ${item.isPullRequest ? "!" : "#"}${item.number}`,
    keywords: `${item.host} ${item.number} ${item.authorLogin ?? ""} ${item.labels?.join(" ") ?? ""}`,
    category: item.isPullRequest ? "MR / PR" : "Issues",
    target: { kind: "work", item },
  };
}

// Native APIs do not expose AbortSignal. Keep a process-wide limited queue:
// cancellation drops queued and late results, but an in-flight backend read
// owns its slot until settled. Typing quickly cannot spawn unlimited git/forge
// processes even when an older query has been retired.
const queue: (() => void)[] = [];
let running = 0;
function slot<T>(signal: AbortSignal, read: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      if (signal.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      running++;
      Promise.resolve()
        .then(read)
        .then(resolve, reject)
        .finally(() => {
          running--;
          const next = queue.shift();
          next?.();
        });
    };
    if (running < 3) start();
    else {
      const queued = () => {
        signal.removeEventListener("abort", cancel);
        start();
      };
      const cancel = () => {
        const index = queue.indexOf(queued);
        if (index >= 0) queue.splice(index, 1);
        reject(new DOMException("Aborted", "AbortError"));
      };
      if (signal.aborted) cancel();
      else {
        queue.push(queued);
        signal.addEventListener("abort", cancel, { once: true });
      }
    }
  });
}
export async function collectRepo(
  repo: RecentRepo,
  query: string,
  signal: AbortSignal,
): Promise<SearchReport> {
  const report = noReport();
  const read = async <T>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (signal.aborted) return;
    try {
      return await slot(signal, fn);
    } catch {
      if (!signal.aborted) {
        report.failures++;
        report.partial = true;
      }
    }
  };
  const tokens = queryTokens(query);
  const add = (entry: GlobalResult) => {
    if (scoreResult(tokens, entry) !== null) report.results.push(entry);
  };
  const scope = repo.alias || repo.name;
  const path = repo.path;
  // Explicit added checkout root only; never scan siblings or arbitrary paths.
  const info = await read(() => validateRepo(path));
  if (
    !info ||
    repositoryDocumentId({ repoPath: info.root }) !==
      repositoryDocumentId({ repoPath: path })
  ) {
    report.partial = true;
    return report;
  }
  const statusPromise = read(() => gitStatus(path));
  const branchPromise = read(() => gitBranches(path));
  const commitPromise = read(() =>
    /^[a-f\d]{4,64}$/i.test(query)
      ? gitFindCommitsByPrefix(path, query).then((rows) =>
          rows.map((row) => row.commit),
        )
      : gitLog(path, 60, 0, query),
  );
  const worktreePromise = read(() => listUserWorktrees(path, { prune: false }));
  const [status, branches, commits, worktrees] = await Promise.all([
    statusPromise,
    branchPromise,
    commitPromise,
    worktreePromise,
  ]);
  if (signal.aborted) return noReport();
  for (const branch of branches ?? [])
    if (!isSessionBranchName(branch.name) && !branch.archived) {
      add({
        key: `branch:${path}:${branch.name}`,
        label: branch.name,
        detail: scope,
        category: "Branches",
        target: { kind: "branch", repo: path, ref: branch.name },
      });
    }
  for (const commit of commits ?? [])
    if (sha.test(commit.hash)) {
      add({
        key: `commit:${path}:${commit.hash}`,
        label: commit.subject,
        detail: `${scope} · ${commit.hash.slice(0, 12)}`,
        keywords: `${commit.hash} ${query}`,
        category: "Commits",
        target: { kind: "commit", repo: path, hash: commit.hash },
      });
    }
  if ((commits?.length ?? 0) >= 60) {
    if (status?.branch.oid && !/^[a-f\d]{4,64}$/i.test(query))
      (report.continuation ??= []).push({
        kind: "commits",
        repo,
        head: status.branch.oid,
        skip: 60,
      });
    else report.partial = true;
  }
  for (const worktree of worktrees ?? [])
    if (!worktree.isMain && !isSessionBranchName(worktree.branch)) {
      add({
        key: `worktree:${worktree.path}`,
        label: worktree.branch || "Detached worktree",
        detail: `${scope} · ${worktree.path}`,
        category: "Worktrees",
        target: { kind: "worktree", path: worktree.path, repo: path },
      });
    }
  if (status?.branch.oid && sha.test(status.branch.oid)) {
    const commit = status.branch.oid;
    const tree = await read(() => gitListFilesAtCommit(path, commit));
    const files = new Set(
      (tree ?? [])
        .filter((row) => !row.undecodable && searchablePath(row.path))
        .map((row) => row.path),
    );
    for (const file of files) {
      add({
        key: `file:${path}:${commit}:${file}`,
        label: file,
        detail: scope,
        category: "Files",
        target: {
          kind: "source",
          repo: path,
          commit,
          path: file,
          line: 1,
          column: 1,
        },
      });
    }
    if (query.length >= 3 && tree) {
      // Case-sensitive literal search uses the existing immutable Git API.
      // Do not display snippets or persist any repository text.
      const raw = await read(() => gitGrepAtRef(path, query, commit, 60));
      if (raw !== undefined) {
        const locations = grepLocations(raw, files, query);
        report.partial ||= locations.partial;
        for (const result of locations.results) {
          add({
            key: `content:${path}:${commit}:${result.path}:${result.line}:${result.column}`,
            label: `${result.path}:${result.line}`,
            detail: `${scope} · committed content`,
            keywords: query,
            category: "Content",
            target: { kind: "source", repo: path, commit, ...result },
          });
        }
      }
    }
  }
  if (status)
    await collectChanges(path, scope, status, query, signal, report, read);
  const total = report.results.length;
  report.results = rankResults(query, report.results, 5_000);
  // The global result cap is per group; always surface bounded search horizon.
  report.partial ||= total > report.results.length;
  return signal.aborted ? noReport() : report;
}

async function collectChanges(
  path: string,
  scope: string,
  status: RepoStatus,
  query: string,
  signal: AbortSignal,
  report: SearchReport,
  read: <T>(fn: () => Promise<T>) => Promise<T | undefined>,
) {
  // Searching live patches is bounded to smaller status sets. Larger changes
  // remain searchable via the existing Changes surface's scoped search.
  const snapshot = { kind: "worktree" as const, repoPath: path, status };
  for (const entry of status.entries) {
    if (!searchablePath(entry.path) || entry.submodule) continue;
    // Changed-path result remains a direct diff target even before content is read.
    const side = !!entry.staged;
    report.results.push({
      key: `changed-path:${path}:${entry.path}`,
      label: entry.path,
      detail: `${scope} · working changes`,
      category: "Changes",
      target: {
        kind: "diff",
        snapshot,
        match: {
          path: entry.path,
          staged: side,
          side: "new",
          query: "",
          line: 1,
          column: 1,
          text: "",
        },
      },
    });
  }
  if (query.length < 3 || !status.entries.length) return;
  const found = await read(() =>
    searchRepoChanges(snapshot, query, false, signal),
  );
  if (!found) return;
  report.partial ||= found.partial || found.total > found.matches.length;
  if (found.nextOffset != null)
    (report.continuation ??= []).push({
      kind: "changes",
      snapshot,
      scope,
      previous: found,
    });
  for (const match of found.matches)
    if (searchablePath(match.path)) {
      report.results.push({
        key: `diff:${path}:${match.staged}:${match.side}:${match.path}:${match.line}:${match.column}`,
        label: `${match.path}:${match.line}`,
        detail: `${scope} · ${match.staged ? "staged" : "unstaged"} ${match.side === "old" ? "before" : "after"}`,
        keywords: query,
        category: "Changes",
        target: { kind: "diff", snapshot, match },
      });
    }
}

// Each query scans the actual repository lists, not a fixed recent sample.
// A wave reads only one page per source; explicit continuation preserves the
// cursors and previously earned matches without refetching those pages.
export async function* remoteRepositoryWaves(
  recents: RecentRepo[],
  query: string,
  signal: AbortSignal,
  discussions = false,
): AsyncGenerator<SearchReport & { more: boolean }> {
  const report = noReport();
  type Source = {
    repoPath: string;
    provider: "github" | "gitlab" | "bitbucket";
    host: string;
    repoFullName: string;
    login: string;
    review: boolean;
    cursor: string | null;
  };
  const sources: Source[] = [];
  const pending = [...recents];
  const read = async <T>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (signal.aborted) return;
    try {
      return await slot(signal, fn);
    } catch {
      if (!signal.aborted) {
        report.failures++;
        report.partial = true;
      }
    }
  };
  const discover = async () => {
    while (!signal.aborted) {
      const repo = pending.shift();
      if (!repo) return;
      const info = await read(() => validateRepo(repo.path));
      if (
        !info ||
        repositoryDocumentId({ repoPath: info.root }) !==
          repositoryDocumentId({ repoPath: repo.path })
      )
        continue;
      const forge = await read(() => forgeStatus(repo.path));
      if (!forge?.provider) continue;
      if (
        !forge.authenticated ||
        (forge.provider !== "bitbucket" && !forge.login) ||
        !forge.host ||
        !forge.repo ||
        (forge.provider !== "github" &&
          forge.provider !== "gitlab" &&
          forge.provider !== "bitbucket")
      ) {
        report.partial = true;
        continue;
      }
      const login =
        forge.provider === "bitbucket"
          ? await read(() =>
              invoke<string>("forge_bitbucket_global_search_identity", {
                repoPath: repo.path,
              }),
            )
          : forge.login;
      if (!login) {
        report.partial = true;
        continue;
      }
      // Cloud has no issue tracker; only submit genuine PR collection reads.
      for (const review of forge.provider === "bitbucket"
        ? [true]
        : [true, false]) {
        const source = {
          repoPath: repo.path,
          provider: forge.provider,
          host: forge.host,
          repoFullName: forge.repo,
          login,
          review,
          cursor: null,
        } as Source;
        if (
          !sources.some(
            (s) =>
              s.provider === source.provider &&
              s.host === source.host &&
              s.repoFullName === source.repoFullName &&
              s.login === source.login &&
              s.review === review,
          )
        )
          sources.push(source);
      }
    }
  };
  await Promise.all([discover(), discover()]);
  do {
    const wave = sources.splice(0);
    const consume = async () => {
      while (!signal.aborted) {
        const source = wave.shift();
        if (!source) return;
        const page = await read(() =>
          invoke<{
            items: { item: MyWorkItem; contentMatch: boolean }[];
            nextCursor: string | null;
            partial: boolean;
          }>("forge_global_repo_search_page", {
            request: { ...source, query, discussions },
          }),
        );
        if (page && !signal.aborted) {
          report.partial ||= page.partial;
          const candidates = [
            ...report.results,
            ...page.items.map(({ item, contentMatch }) => {
              const result = workResult(item);
              return contentMatch
                ? {
                    ...result,
                    keywords: `${result.keywords ?? ""} ${query}`,
                    detail: `${result.detail} · matching description/discussion`,
                  }
                : result;
            }),
          ];
          report.results = rankResults(query, candidates, 5_000);
          report.partial ||= report.results.length >= 5_000;
          if (page.nextCursor && page.nextCursor !== source.cursor)
            sources.push({ ...source, cursor: page.nextCursor });
          else if (page.nextCursor) report.partial = true;
        }
      }
    };
    await Promise.all([consume(), consume()]);
    if (signal.aborted) return;
    yield { ...report, results: [...report.results], more: sources.length > 0 };
  } while (sources.length && !signal.aborted);
}

// One read at opening for each connected inbox scope; account identity is
// re-read before accepting the batch. No cached rows from an old account.
export async function collectWork(
  settings: AppSettings,
  signal: AbortSignal,
): Promise<SearchReport> {
  const report = noReport();
  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
    } catch {
      if (!signal.aborted) {
        report.partial = true;
        report.failures++;
      }
    }
  };
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(a) === JSON.stringify(b);
  await Promise.all([
    run(async () => {
      if (!settings.myWorkIncludeGitHub) return;
      const accounts = await slot(signal, githubWorkAccounts);
      if (!accounts.length || signal.aborted) return;
      const pages = await Promise.all(
        (["open", "merged", "closed"] as const).map((status) =>
          slot(signal, () => githubWorkItems(accounts, "mine", status)),
        ),
      );
      if (!same(accounts, await slot(signal, githubWorkAccounts))) {
        report.partial = true;
        return;
      }
      for (const page of pages) {
        report.partial ||= page.truncated;
        report.results.push(...page.items.map(workResult));
      }
    }),
    run(async () => {
      const accounts = await slot(signal, gitlabWorkAccounts);
      if (!accounts.length || signal.aborted) return;
      const labels = settings.myWorkTeamLabels ?? [];
      const watches = settings.myWorkWatchedMergeRequests ?? [];
      const scopes = [
        "mine",
        "mentioned",
        "issues",
        ...(labels.length ? ["team" as const] : []),
        ...(watches.length ? ["watched" as const] : []),
      ] as const;
      const pages = await Promise.all(
        scopes.flatMap((scope) =>
          (scope === "issues"
            ? ["open" as const]
            : (["open", "merged", "closed"] as const)
          ).map((status) =>
            slot(signal, () => gitlabWorkItems(scope, labels, status, watches)),
          ),
        ),
      );
      if (!same(accounts, await slot(signal, gitlabWorkAccounts))) {
        report.partial = true;
        return;
      }
      for (const page of pages) {
        report.partial ||= page.truncated;
        report.results.push(...page.items.map(workResult));
      }
    }),
  ]);
  return signal.aborted ? noReport() : report;
}

export async function searchRepositories(
  recents: RecentRepo[],
  query: string,
  signal: AbortSignal,
  publish: (result: SearchReport) => void,
) {
  const report = noReport();
  const pending = [...recents];
  if (!query.trim()) return;
  recordDiagnostic("global_search_read_started");
  const consume = async () => {
    while (!signal.aborted) {
      const repo = pending.shift();
      if (!repo) return;
      const next = await collectRepo(repo, query, signal);
      if (signal.aborted) return;
      report.results = rankResults(
        query,
        [...report.results, ...next.results],
        5_000,
      );
      report.partial ||= report.results.length >= 5_000;
      report.failures += next.failures;
      report.partial ||= next.partial;
      (report.continuation ??= []).push(...(next.continuation ?? []));
      publish({ ...report });
    }
  };
  await Promise.all([consume(), consume()]);
  if (!signal.aborted)
    recordDiagnostic(
      report.failures
        ? "global_search_read_partial"
        : "global_search_read_completed",
    );
}

export async function continueLocalSearch(
  previous: SearchReport,
  query: string,
  signal: AbortSignal,
): Promise<SearchReport> {
  const report: SearchReport = {
    results: [...previous.results],
    failures: previous.failures,
    partial: previous.partial,
    continuation: [],
  };
  const pending = [...(previous.continuation ?? [])];
  const consume = async () => {
    while (!signal.aborted) {
      const next = pending.shift();
      if (!next) return;
      try {
        if (next.kind === "commits") {
          const path = next.repo.path;
          if (
            repositoryDocumentId({
              repoPath: (await slot(signal, () => validateRepo(path))).root,
            }) !== repositoryDocumentId({ repoPath: path }) ||
            (await slot(signal, () => gitStatus(path))).branch.oid !== next.head
          ) {
            report.partial = true;
            continue;
          }
          const rows = await slot(signal, () =>
            gitLog(path, 60, next.skip, query),
          );
          if (
            (await slot(signal, () => gitStatus(path))).branch.oid !== next.head
          ) {
            report.partial = true;
            continue;
          }
          for (const commit of rows)
            if (sha.test(commit.hash))
              report.results.push({
                key: `commit:${path}:${commit.hash}`,
                label: commit.subject,
                detail: `${next.repo.alias || next.repo.name} · ${commit.hash.slice(0, 12)}`,
                keywords: `${commit.hash} ${query}`,
                category: "Commits",
                target: { kind: "commit", repo: path, hash: commit.hash },
              });
          if (rows.length === 60)
            report.continuation?.push({ ...next, skip: next.skip + 60 });
        } else {
          const snapshot = next.snapshot;
          if (snapshot.kind !== "worktree") continue;
          const path = snapshot.repoPath;
          const status = await slot(signal, () => gitStatus(path));
          if (
            repoSearchKey({ ...snapshot, status }) !== repoSearchKey(snapshot)
          ) {
            report.partial = true;
            continue;
          }
          const found = await slot(signal, () =>
            searchRepoChanges(snapshot, query, false, signal, next.previous),
          );
          report.partial ||=
            found.partial || found.total > found.matches.length;
          if (found.nextOffset != null)
            report.continuation?.push({ ...next, previous: found });
          for (const match of found.matches)
            if (searchablePath(match.path))
              report.results.push({
                key: `diff:${path}:${match.staged}:${match.side}:${match.path}:${match.line}:${match.column}`,
                label: `${match.path}:${match.line}`,
                detail: `${next.scope} · working changes`,
                keywords: query,
                category: "Changes",
                target: { kind: "diff", snapshot, match },
              });
        }
      } catch {
        if (!signal.aborted) {
          report.failures++;
          report.partial = true;
        }
      }
    }
  };
  await Promise.all([consume(), consume()]);
  if (signal.aborted) return noReport();
  report.results = rankResults(query, report.results, 5_000);
  return report;
}
