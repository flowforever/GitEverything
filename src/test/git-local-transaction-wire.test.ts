/**
 * Real isolated Git repositories at the existing frontend/native API boundary.
 * The installed app's Rust implementation is not mocked as a passing native
 * result: this contract checks exact production wire payloads plus independent
 * real Git fixture invariants, no provider/account/network or user's repo.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, type PropsWithChildren } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { refuseWhilePublishing } from "@/features/repository/PublishPendingBanner";
import {
  gitDiscardPaths,
  gitFetch,
  gitPull,
  gitStashAll,
  gitStashApply,
  gitStashPaths,
} from "@/lib/git/api";
import {
  refuseWhileBranchPushes,
  refuseWhilePushRuns,
  usePublishRepo,
  usePush,
  useRepoIdentity,
} from "@/lib/git/queries";
import { refuseWhileOffline } from "@/lib/offline-writes";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tauri/invoke", async (original) => ({
  ...(await original<typeof import("@/lib/tauri/invoke")>()),
  invoke,
}));
const roots: string[] = [];
const clients: QueryClient[] = [];
afterEach(() => {
  onlineManager.setOnline(true);
  for (const client of clients.splice(0)) client.clear();
  vi.resetAllMocks();
  for (const root of roots.splice(0)) {
    expect(path.basename(root)).toMatch(/^ge-wire-git-/);
    rmSync(root, { recursive: true, force: false });
  }
});
function fixture() {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), "ge-wire-git-")));
  roots.push(root);
  const home = path.join(root, "home");
  mkdirSync(home);
  const config = path.join(root, "config");
  writeFileSync(config, "");
  const env = {
    PATH: process.env.PATH ?? "",
    HOME: home,
    XDG_CONFIG_HOME: home,
    GIT_CONFIG_GLOBAL: config,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_ALLOW_PROTOCOL: "file",
    GIT_TERMINAL_PROMPT: "0",
    GIT_OPTIONAL_LOCKS: "0",
    LC_ALL: "C",
  };
  const inside = (p: string) => {
    expect(path.relative(root, p)).not.toMatch(/^\.\.(?:[/\\]|$)/);
    expect(path.isAbsolute(p)).toBe(true);
    if (existsSync(p)) expect(realpathSync(p)).toBe(p);
  };
  const git = (repo: string, ...args: string[]) => {
    inside(repo);
    return execFileSync("git", ["-C", repo, ...args], {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 15000,
    }).trimEnd();
  };
  const local = path.join(root, "local"),
    bare = path.join(root, "remote.git"),
    other = path.join(root, "other");
  mkdirSync(local);
  mkdirSync(bare);
  git(bare, "init", "--bare", "-b", "main");
  git(local, "init", "-b", "main");
  function identity(repo: string) {
    git(repo, "config", "user.name", "Synthetic Test");
    git(repo, "config", "user.email", "synthetic@example.invalid");
    git(repo, "config", "commit.gpgsign", "false");
    git(repo, "config", "core.autocrlf", "false");
  }
  identity(local);
  const write = (
    repo: string,
    file: "shared.txt" | "local.txt",
    value: string,
  ) => {
    inside(repo);
    writeFileSync(path.join(repo, file), value);
  };
  const commit = (
    repo: string,
    file: "shared.txt" | "local.txt",
    value: string,
  ) => {
    write(repo, file, value);
    git(repo, "add", "--", file);
    git(repo, "commit", "-m", "fixture " + file + " " + value.trim());
    return git(repo, "rev-parse", "HEAD");
  };
  write(local, "shared.txt", "base\n");
  write(local, "local.txt", "protected original\n");
  git(local, "add", "--", "shared.txt", "local.txt");
  git(local, "commit", "-m", "fixture initial");
  git(local, "remote", "add", "origin", bare);
  git(local, "push", "-u", "origin", "main");
  git(root, "clone", "--no-hardlinks", bare, other);
  identity(other);
  const snapshot = () => ({
    head: git(local, "rev-parse", "HEAD"),
    index: git(local, "ls-files", "--stage"),
    status: git(local, "status", "--porcelain=v1"),
    refs: git(local, "for-each-ref", "--format=%(refname) %(objectname)"),
    bare: git(bare, "for-each-ref", "--format=%(refname) %(objectname)"),
    shared: readFileSync(path.join(local, "shared.txt"), "utf8"),
    working: readFileSync(path.join(local, "local.txt"), "utf8"),
  });
  const trace: { cmd: string; args: unknown }[] = [];
  // Only exact synthetic repo/path/branch can cross this adapter. All commands
  // are fixed argument vectors; no shell, no ambient Git config or credentials.
  invoke.mockImplementation(
    async (cmd: string, args: Record<string, unknown>) => {
      expect(args.repoPath).toBe(local);
      if (cmd === "git_repo_identity") {
        expect(args).toEqual({ repoPath: local });
        return realpathSync(path.join(local, ".git"));
      }
      trace.push({ cmd, args: structuredClone(args) });
      switch (cmd) {
        case "git_fetch":
          expect(args).toEqual({ repoPath: local });
          return git(local, "fetch", "--prune", "--no-prune-tags", "origin");
        case "git_pull": {
          expect(args).toEqual({ repoPath: local, mode: args.mode });
          expect(["ffOnly", "merge"]).toContain(args.mode);
          return git(
            local,
            "pull",
            args.mode === "ffOnly" ? "--ff-only" : "--no-rebase",
            "origin",
            "main",
          );
        }
        case "git_push": {
          expect(args).toEqual({
            repoPath: local,
            setUpstream: false,
            force: false,
            branch: "main",
            remote: "origin",
            remoteBranch: "main",
          });
          return git(
            local,
            "push",
            "origin",
            "refs/heads/main:refs/heads/main",
          );
        }
        case "git_stash_all":
          expect(args).toEqual({ repoPath: local });
          return git(
            local,
            "stash",
            "push",
            "--include-untracked",
            "-m",
            "synthetic all",
          );
        case "git_stash_paths":
          expect(args).toEqual({ repoPath: local, paths: ["shared.txt"] });
          git(
            local,
            "stash",
            "push",
            "-m",
            "synthetic exact file",
            "--",
            "shared.txt",
          );
          return true;
        case "git_stash_apply":
          expect(args).toEqual({ repoPath: local, index: 0, pop: args.pop });
          expect(typeof args.pop).toBe("boolean");
          return git(local, "stash", args.pop ? "pop" : "apply", "stash@{0}");
        case "git_discard_paths":
          expect(args).toEqual({
            repoPath: local,
            paths: [{ path: "shared.txt", untracked: false }],
          });
          return git(local, "restore", "--worktree", "--", "shared.txt");
        default:
          throw new Error("unexpected fixture command " + cmd);
      }
    },
  );
  return { root, local, bare, other, git, write, commit, snapshot, trace };
}
describe("protected local Git wire transactions", () => {
  it("sends exact Fetch Pull Push targets, refuses offline and divergent updates, and preserves real index and dirty bytes", async () => {
    const f = fixture();
    const { local, bare, other, git, write, commit, snapshot } = f;
    // The same production write hook as the actual Sync/Branch routes, with
    // their fire-time offline, publishing and branch hold gates in front of
    // every named request. This private Git adapter is not a product route.
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    clients.push(client);
    onlineManager.setOnline(true);
    const hook = renderHook(
      () => {
        const realPushMutation = usePush(local);
        return {
          pushExact: () =>
            realPushMutation.mutateAsync({
              setUpstream: false,
              force: false,
              branch: "main",
              remote: "origin",
              remoteBranch: "main",
            }),
          publish: usePublishRepo(local),
          identity: useRepoIdentity(local),
        };
      },
      {
        wrapper: ({ children }: PropsWithChildren) =>
          createElement(QueryClientProvider, { client }, children),
      },
    );
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("git_repo_identity", {
        repoPath: local,
      }),
    );
    await waitFor(() =>
      expect(hook.result.current.identity.data).toBe(
        realpathSync(path.join(local, ".git")),
      ),
    );
    const pushExact = async () => {
      if (
        refuseWhileOffline() ||
        refuseWhilePushRuns(client, local) ||
        refuseWhilePublishing(client, local) ||
        refuseWhileBranchPushes(client, local, "main", "main")
      )
        return false;
      await act(async () => {
        await hook.result.current.pushExact();
      });
      return true;
    };
    const init = snapshot();
    // Actual cache-backed publishing hold: no real provider call and no push
    // reaches the private Git adapter while the repository publish is pending.
    let rejectPublish!: (reason: Error) => void;
    const publishArgs = {
      provider: "github" as const,
      name: "synthetic-private",
      isPrivate: true,
      description: "",
      homepage: "",
      topics: [],
    };
    const syntheticPublishError = new Error(
      "synthetic publication stopped before remote creation",
    );
    const fixtureInvoke = invoke.getMockImplementation();
    expect(fixtureInvoke).toBeDefined();
    const publishRequests: unknown[] = [];
    invoke.mockImplementation(
      async (cmd: string, args: Record<string, unknown>) => {
        if (cmd !== "forge_publish_repo") return fixtureInvoke?.(cmd, args);
        expect(args).toEqual({
          provider: "github",
          repoPath: local,
          name: "synthetic-private",
          private: true,
          description: "",
          homepage: "",
          topics: [],
          workspace: undefined,
        });
        publishRequests.push(structuredClone(args));
        return new Promise<string>((_resolve, reject) => {
          rejectPublish = reject;
        });
      },
    );
    let publishing!: Promise<unknown>;
    act(() => {
      publishing = hook.result.current.publish
        .mutateAsync(publishArgs)
        .catch((error: unknown) => error);
    });
    try {
      await waitFor(() => {
        expect(hook.result.current.publish.isPending).toBe(true);
        expect(publishRequests).toHaveLength(1);
      });
      expect(refuseWhilePublishing(client, local)).toBeTruthy();
      expect(await pushExact()).toBe(false);
      expect(snapshot()).toEqual(init);
      expect(f.trace).toEqual([]);
    } finally {
      await act(async () => {
        rejectPublish(syntheticPublishError);
        expect(await publishing).toBe(syntheticPublishError);
      });
    }
    expect(refuseWhilePublishing(client, local)).toBeFalsy();
    expect(snapshot()).toEqual(init);
    // The user-side offline gate refuses instead of parking a future write.
    onlineManager.setOnline(false);
    try {
      expect(await pushExact()).toBe(false);
      expect(snapshot()).toEqual(init);
      expect(f.trace).toEqual([]);
    } finally {
      onlineManager.setOnline(true);
    }
    const remote = commit(other, "shared.txt", "incoming\n");
    git(other, "push", "origin", "main");
    write(local, "shared.txt", "dirty overlap\n");
    write(local, "local.txt", "unrelated dirty bytes\n");
    const dirty = snapshot();
    await gitFetch(local);
    const fetched = snapshot();
    expect(fetched.head).toBe(init.head);
    expect(fetched.index).toBe(dirty.index);
    expect(fetched.shared).toBe(dirty.shared);
    expect(fetched.working).toBe(dirty.working);
    expect(git(local, "rev-parse", "refs/remotes/origin/main")).toBe(remote);
    await expect(gitPull(local)).rejects.toThrow();
    expect(snapshot()).toEqual(fetched);
    // Private fixture reset only to prepare explicit next user/API operation.
    git(local, "restore", "--worktree", "--", "shared.txt");
    await gitPull(local, "ffOnly");
    expect(snapshot().head).toBe(remote);
    expect(snapshot().working).toBe(dirty.working);
    expect(snapshot().shared).toBe("incoming\n");
    const successful = commit(local, "shared.txt", "successful wire push\n");
    const beforePush = snapshot();
    expect(await pushExact()).toBe(true);
    expect(git(bare, "rev-parse", "refs/heads/main")).toBe(successful);
    expect(snapshot().head).toBe(beforePush.head);
    expect(snapshot().index).toBe(beforePush.index);
    expect(snapshot().working).toBe(beforePush.working);
    git(other, "pull", "--ff-only", "origin", "main");
    const localCommit = commit(local, "shared.txt", "local committed\n");
    const peerCommit = commit(other, "shared.txt", "peer committed\n");
    git(other, "push", "origin", "main");
    const beforeRejected = snapshot();
    expect(beforeRejected.head).toBe(localCommit);
    expect(beforeRejected.bare).toContain(peerCommit);
    await expect(pushExact()).rejects.toThrow();
    expect(snapshot()).toEqual(beforeRejected);
    await gitFetch(local);
    const diverged = snapshot();
    await expect(gitPull(local, "ffOnly")).rejects.toThrow();
    expect(snapshot()).toEqual(diverged);
    await expect(gitPull(local, "merge")).rejects.toThrow();
    expect(
      git(local, "ls-files", "-u", "--", "shared.txt").split("\n"),
    ).toHaveLength(3);
    expect(git(local, "rev-parse", "MERGE_HEAD")).toBe(peerCommit);
    expect(snapshot().head).toBe(localCommit);
    expect(snapshot().working).toBe(dirty.working);
    git(local, "merge", "--abort");
    expect(snapshot()).toEqual(diverged);
    const unavailable = bare + ".offline";
    renameSync(bare, unavailable);
    try {
      await expect(gitFetch(local)).rejects.toThrow();
      await expect(pushExact()).rejects.toThrow();
    } finally {
      renameSync(unavailable, bare);
    }
    expect(snapshot()).toEqual(diverged);
    expect(f.trace.map((x) => x.cmd)).toEqual([
      "git_fetch",
      "git_pull",
      "git_pull",
      "git_push",
      "git_push",
      "git_fetch",
      "git_pull",
      "git_pull",
      "git_fetch",
      "git_push",
    ]);
  });
  it("creates exact stash entries, applies without dropping, preserves sibling on failed Pop, and discards only the selected tracked file", async () => {
    const { local, git, write, snapshot, trace } = fixture();
    const initial = snapshot();
    write(local, "shared.txt", "first stash content\n");
    write(local, "local.txt", "protected unrelated dirty\n");
    await gitStashPaths(local, ["shared.txt"]);
    const older = git(local, "rev-parse", "refs/stash");
    expect(snapshot().shared).toBe(initial.shared);
    expect(snapshot().working).toBe("protected unrelated dirty\n");
    write(local, "shared.txt", "latest stash content\n");
    await gitStashAll(local);
    const latest = git(local, "rev-parse", "refs/stash");
    expect(latest).not.toBe(older);
    expect(git(local, "stash", "list", "--format=%H").split("\n")).toEqual([
      latest,
      older,
    ]);
    expect(snapshot().status).toBe("");
    await gitStashApply(local, 0, false);
    expect(snapshot().shared).toBe("latest stash content\n");
    expect(git(local, "stash", "list", "--format=%H").split("\n")).toEqual([
      latest,
      older,
    ]);
    await gitDiscardPaths(local, [{ path: "shared.txt", untracked: false }]);
    expect(snapshot().shared).toBe(initial.shared);
    expect(snapshot().working).toBe("protected unrelated dirty\n");
    // An overlapping dirty file refuses the pop and retains both stash SHAs.
    write(local, "shared.txt", "protect current dirty bytes\n");
    const before = snapshot();
    await expect(gitStashApply(local, 0, true)).rejects.toThrow();
    expect(snapshot()).toEqual(before);
    expect(git(local, "stash", "list", "--format=%H").split("\n")).toEqual([
      latest,
      older,
    ]);
    git(local, "restore", "--worktree", "--", "shared.txt", "local.txt");
    await gitStashApply(local, 0, true);
    expect(snapshot().shared).toBe("latest stash content\n");
    expect(snapshot().working).toBe("protected unrelated dirty\n");
    expect(git(local, "stash", "list", "--format=%H")).toBe(older);
    expect(snapshot().head).toBe(initial.head);
    expect(snapshot().index).toBe(initial.index);
    git(local, "add", "--", "shared.txt");
    git(local, "commit", "-m", "synthetic diverging stash fixture");
    const conflictHead = git(local, "rev-parse", "HEAD");
    await expect(gitStashApply(local, 0, true)).rejects.toThrow();
    expect(git(local, "stash", "list", "--format=%H")).toBe(older);
    const stages = git(local, "ls-files", "-u", "--", "shared.txt").split("\n");
    expect(stages).toHaveLength(3);
    expect(stages.map((x) => x.match(/ ([123])\t/)?.[1])).toEqual([
      "1",
      "2",
      "3",
    ]);
    expect(snapshot().head).toBe(conflictHead);
    expect(snapshot().working).toBe("protected unrelated dirty\n");
    expect(snapshot().shared).toContain("<<<<<<<");
    expect(snapshot().shared).toContain("first stash content");
    expect(trace.map((x) => x.cmd)).toEqual([
      "git_stash_paths",
      "git_stash_all",
      "git_stash_apply",
      "git_discard_paths",
      "git_stash_apply",
      "git_stash_apply",
      "git_stash_apply",
    ]);
  });
});
