import { describe, expect, it, vi } from "vitest";
import { refreshRegisteredPackages } from "@/features/pulls/definition/registered-package-catalog";
import {
  matchRegistryTag,
  pickExternalRevision,
} from "@/features/pulls/definition/resolve-external-revision";
import { installTransport } from "@/lib/transport";

const a = "a".repeat(40);
const b = "b".repeat(40);
const lock = JSON.stringify({
  packages: {
    "node_modules/@team/sdk": {
      version: "2.4.1",
      resolved: "https://registry.example/sdk/-/sdk-2.4.1.tgz",
    },
  },
});
const origin = "https://github.com/team/sdk";
const scope = {
  repos: [
    { path: "/sdk", name: "sdk" },
    { path: "/sdk-copy", name: "sdk copy" },
    { path: "/other", name: "other" },
  ],
  packageName: "@team/sdk",
  current: () => true,
  decode: (data: { base64?: string | null } | null) =>
    data?.base64 ? atob(data.base64) : null,
};

function setup(conflict = false) {
  const invoke = vi.fn(
    async (command: string, args?: Record<string, unknown>) => {
      const path = args?.repoPath;
      if (command === "git_remote_url") {
        return path === "/other" ? "https://github.com/fork/sdk" : origin;
      }
      if (command === "git_code_source_commit") {
        if (args?.kind === "branch") return b;
        if (args?.name !== "@team/sdk@2.4.1") throw new Error("missing ref");
        return conflict && path === "/sdk-copy" ? b : a;
      }
      if (command === "git_code_snapshot_listing") {
        return {
          revision: args?.revision,
          paths: [
            { path: "package.json", undecodable: false },
            { path: "packages/sdk/package.json", undecodable: false },
          ],
        };
      }
      if (command === "git_code_snapshot_file") {
        return {
          base64: btoa(
            JSON.stringify({
              name:
                args?.filePath === "package.json"
                  ? "workspace-root"
                  : "@team/sdk",
              version: "2.4.1",
            }),
          ),
        };
      }
      throw new Error(command);
    },
  );
  installTransport({
    invoke: <T>(command: string, args?: Record<string, unknown>) =>
      invoke(command, args) as Promise<T>,
  });
  return invoke;
}

describe("registered external revision resolution", () => {
  it("resolves a monorepo package and agrees across registered clone copies", async () => {
    const invoke = setup();
    expect(await matchRegistryTag(scope, lock, origin)).toMatchObject({
      commit: a,
      packageDirectory: "packages/sdk/",
      basis: "tag",
    });
    expect(invoke.mock.calls).not.toContainEqual([
      "git_code_source_commit",
      expect.objectContaining({ repoPath: "/other" }),
    ]);
  });

  it("rejects a conflicting tag or missing identity", async () => {
    const invoke = setup(true);
    expect(await matchRegistryTag(scope, lock, origin)).toBeNull();
    invoke.mockClear();
    expect(await matchRegistryTag(scope, lock, "")).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("only opens explicitly registered manual revisions and pins the commit", async () => {
    const invoke = setup();
    expect(
      await pickExternalRevision(scope, {
        path: "/not-added",
        kind: "branch",
        ref: "release",
      }),
    ).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
    expect(
      await pickExternalRevision(scope, {
        path: "/sdk",
        kind: "branch",
        ref: "release",
      }),
    ).toMatchObject({
      basis: "manual",
      commit: b,
      ref: "release",
      packageDirectory: "packages/sdk/",
    });
  });
});

it("labels an exact private npm version tag as a local candidate and rejects conflicts", async () => {
  setup();
  const { matchLocalPrivateVersionTag } = await import(
    "@/features/pulls/definition/resolve-external-revision"
  );
  expect(await matchLocalPrivateVersionTag(scope, lock)).toMatchObject({
    commit: a,
    basis: "local-tag",
    packageDirectory: "packages/sdk/",
  });
  setup(true);
  expect(await matchLocalPrivateVersionTag(scope, lock)).toBeNull();
});

it("declines a private tag inference when the registered repo cap would hide historical conflicts", async () => {
  const { matchLocalPrivateVersionTag } = await import(
    "@/features/pulls/definition/resolve-external-revision"
  );
  const repos = [
    { path: "/current-sdk", name: "Current SDK" },
    { path: "/former-sdk", name: "Former SDK" },
    ...Array.from({ length: 11 }, (_, i) => ({
      path: `/unrelated-${i}`,
      name: `Unrelated ${i}`,
    })),
  ];
  const invoke = vi.fn(
    async (command: string, args?: Record<string, unknown>) => {
      const current = args?.repoPath === repos[0].path;
      const former = args?.repoPath === repos[1].path;
      if (command === "git_code_snapshot_listing") {
        return {
          revision: args?.revision === "HEAD" ? "c".repeat(40) : args?.revision,
          paths: [{ path: "package.json", undecodable: false }],
        };
      }
      if (command === "git_code_snapshot_file") {
        const matched = current || (former && args?.revision === b);
        return {
          base64: btoa(
            JSON.stringify({
              name: matched ? "@team/sdk" : "other",
              version: "2.4.1",
            }),
          ),
        };
      }
      if (
        command === "git_code_source_commit" &&
        args?.name === "@team/sdk@2.4.1" &&
        (current || former)
      ) {
        return current ? a : b;
      }
      throw new Error("missing ref");
    },
  );
  installTransport({
    invoke: <T>(command: string, args?: Record<string, unknown>) =>
      invoke(command, args) as Promise<T>,
  });
  await refreshRegisteredPackages(repos);
  // The current HEAD index sees only the first Repo. Its historical tag
  // conflicts with the other Repo's historical tag, which also contains the package.
  expect(
    await matchLocalPrivateVersionTag(
      { ...scope, repos: repos.slice(0, 2) },
      lock,
    ),
  ).toBeNull();
  invoke.mockClear();
  expect(
    await matchLocalPrivateVersionTag({ ...scope, repos }, lock),
  ).toBeNull();
  // Do not fall back to an incomplete HEAD-only candidate search.
  expect(invoke).not.toHaveBeenCalled();
});

it("matches a Git-pinned monorepo package at the exact recorded commit", async () => {
  const invoke = setup();
  const { matchPinnedGitSource } = await import(
    "@/features/pulls/definition/resolve-external-revision"
  );
  const gitLock = JSON.stringify({
    packages: {
      "node_modules/@team/sdk": {
        resolved: `git+https://github.com/team/sdk.git#${a}`,
      },
    },
  });
  expect(await matchPinnedGitSource(scope, gitLock)).toMatchObject({
    commit: a,
    basis: "git-pin",
    packageDirectory: "packages/sdk/",
  });
  expect(
    invoke.mock.calls.some(([command]) => command === "git_code_source_commit"),
  ).toBe(false);
});
