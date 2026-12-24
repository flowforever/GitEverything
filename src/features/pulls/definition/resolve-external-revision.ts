import {
  type CodeSourceRefKind,
  gitCodeSnapshotFile,
  gitCodeSnapshotListing,
  gitCodeSourceCommit,
} from "@/lib/git/api/pr-snapshot";
import { gitRemoteUrl } from "@/lib/git/api/remotes";
import { FULL_OID_RE } from "@/lib/git/oid";
import {
  exactPackageManifests,
  isPackageManifest,
} from "./registered-package-catalog";
import {
  lockedRegistryVersion,
  registryVersionTagNames,
} from "./registry-source-tags";
import {
  dependencySourceIdentity,
  pinnedGitDependencies,
} from "./review-external-sources";

type ReadFile = Awaited<ReturnType<typeof gitCodeSnapshotFile>>;
type RegisteredRepo = { path: string; name: string };
export type ExternalRevision = {
  repoPath: string;
  repoName: string;
  commit: string;
  ref: string;
  basis: "tag" | "manual" | "local-tag" | "git-pin";
  packageDirectory: string;
};

type Scope = {
  repos: readonly RegisteredRepo[];
  packageName: string;
  current: () => boolean;
  decode: (input: ReadFile) => string | null;
};

async function packageDirectory(
  scope: Scope,
  repoPath: string,
  commit: string,
  version?: string,
): Promise<string | null> {
  if (!scope.current() || !FULL_OID_RE.test(commit)) return null;
  let manifests = exactPackageManifests(repoPath, commit, scope.packageName);
  if (manifests === null) {
    const tree = await gitCodeSnapshotListing(repoPath, commit);
    if (tree.revision !== commit || !scope.current()) return null;
    manifests = tree.paths
      .filter(
        ({ undecodable, path }) => !undecodable && isPackageManifest(path),
      )
      .map(({ path }) => path);
  }
  // If the repo is too large to check candidates for uniqueness, decline to guess.
  if (manifests.length > 80) return null;
  let directory: string | null = null;
  for (let i = 0; i < manifests.length && scope.current(); i += 8) {
    const values = await Promise.all(
      manifests.slice(i, i + 8).map(async (file) => {
        const data = scope.decode(
          await gitCodeSnapshotFile(repoPath, commit, file),
        );
        if (data === null) return { unreadable: true } as const;
        try {
          const json = JSON.parse(data);
          return json?.name === scope.packageName &&
            (version === undefined || json.version === version)
            ? { directory: file.slice(0, -"package.json".length) }
            : {};
        } catch {
          return {};
        }
      }),
    );
    for (const result of values) {
      if ("unreadable" in result) return null;
      if (result.directory === undefined) continue;
      if (directory !== null) return null;
      directory = result.directory;
    }
  }
  return scope.current() ? directory : null;
}

export async function pickExternalRevision(
  scope: Scope,
  choice: { path: string; kind: CodeSourceRefKind | "commit"; ref: string },
): Promise<ExternalRevision | null> {
  const repo = scope.repos.find((candidate) => candidate.path === choice.path);
  if (!repo || !scope.current()) return null;
  const commit = await gitCodeSourceCommit(repo.path, choice.kind, choice.ref);
  const dir = await packageDirectory(scope, repo.path, commit);
  return dir === null
    ? null
    : {
        repoPath: repo.path,
        repoName: repo.name,
        commit,
        ref: choice.ref,
        basis: "manual",
        packageDirectory: dir,
      };
}

/** Resolve a full Git dependency pin through registered matching remotes,
 * including a package inside a monorepo, without checking out the commit. */
export async function matchPinnedGitSource(
  scope: Scope,
  lockfile: string,
): Promise<ExternalRevision | null> {
  const pin = pinnedGitDependencies(lockfile).find(
    (entry) => entry.name === scope.packageName,
  );
  if (!pin || scope.repos.length > 256 || !scope.current()) return null;
  for (let i = 0; i < scope.repos.length && scope.current(); i += 8) {
    const matches = await Promise.allSettled(
      scope.repos.slice(i, i + 8).map(async (repo) => {
        if (
          dependencySourceIdentity(await gitRemoteUrl(repo.path, "origin")) !==
          pin.remote
        )
          return null;
        const dir = await packageDirectory(scope, repo.path, pin.commit);
        return dir === null
          ? null
          : {
              repoPath: repo.path,
              repoName: repo.name,
              commit: pin.commit,
              ref: pin.commit,
              basis: "git-pin" as const,
              packageDirectory: dir,
            };
      }),
    );
    if (!scope.current()) return null;
    for (const match of matches)
      if (match.status === "fulfilled" && match.value) return match.value;
  }
  return null;
}

export async function matchRegistryTag(
  scope: Scope,
  lockfile: string,
  expectedRemote: string,
): Promise<ExternalRevision | null> {
  // The caller must obtain this from independent package metadata, never from
  // whichever same-named checkout or tag was encountered first.
  const origin = dependencySourceIdentity(expectedRemote);
  const version = lockedRegistryVersion(lockfile, scope.packageName);
  if (!version || !origin || !scope.current() || scope.repos.length > 256)
    return null;
  const repos = [];
  for (let i = 0; i < scope.repos.length && scope.current(); i += 8) {
    const items = await Promise.allSettled(
      scope.repos
        .slice(i, i + 8)
        .map(async (repo) =>
          dependencySourceIdentity(await gitRemoteUrl(repo.path, "origin")) ===
          origin
            ? repo
            : null,
        ),
    );
    for (const item of items) {
      if (item.status === "fulfilled" && item.value) repos.push(item.value);
    }
  }
  if (repos.length > 12) return null;
  return findVersionTag(scope, repos, version);
}

/** A private registry cannot be queried for independent provenance. A unique
 * exact tag among added repositories is a local source candidate, not proof
 * of the original tarball identity. Never query or send private names outside
 * the machine. Ambiguous candidates require the existing revision picker. */
export async function matchLocalPrivateVersionTag(
  scope: Scope,
  lockfile: string,
): Promise<ExternalRevision | null> {
  const version = lockedRegistryVersion(lockfile, scope.packageName);
  if (!version || !scope.current()) return null;
  try {
    const { packages } = JSON.parse(lockfile);
    const suffix = `node_modules/${scope.packageName}`;
    const entries = Object.entries(
      packages as Record<string, { resolved?: string }>,
    )
      .filter(([path]) => path === suffix || path.endsWith(`/${suffix}`))
      .map(([, entry]) => entry.resolved);
    const first = entries[0];
    if (
      !first ||
      entries.some((item) => item !== first) ||
      new URL(first).hostname === "registry.npmjs.org"
    )
      return null;
    // HEAD package names cannot exclude historical matches, and an incomplete
    // repository search cannot establish that a private version tag is unique.
    // If the bounded search cannot cover every registered repository, let the
    // caller use its explicit source-revision picker or report partial coverage.
    if (scope.repos.length === 0 || scope.repos.length > 12) return null;
    const match = await findVersionTag(scope, scope.repos, version);
    return match ? { ...match, basis: "local-tag" } : null;
  } catch {
    return null;
  }
}

/** Repo identity is explicitly supplied by the user; the npm version picks the tag. */
export async function suggestVersionTag(
  scope: Scope,
  repoPath: string,
  version: string,
) {
  const repo = scope.repos.find((candidate) => candidate.path === repoPath);
  return repo ? findVersionTag(scope, [repo], version) : null;
}

async function findVersionTag(
  scope: Scope,
  repos: readonly RegisteredRepo[],
  version: string,
): Promise<ExternalRevision | null> {
  const refs = registryVersionTagNames(scope.packageName, version);
  const found = new Map<string, ExternalRevision>();
  for (const repo of repos) {
    for (const ref of refs) {
      if (!scope.current()) return null;
      try {
        const commit = await gitCodeSourceCommit(repo.path, "tag", ref);
        const dir = await packageDirectory(scope, repo.path, commit, version);
        if (dir !== null && !found.has(commit)) {
          found.set(commit, {
            repoPath: repo.path,
            repoName: repo.name,
            commit,
            ref,
            basis: "tag",
            packageDirectory: dir,
          });
        }
      } catch {
        // A missing tag/object does not rule out a matching clone.
      }
      if (found.size > 1) return null;
    }
  }
  return scope.current() && found.size === 1 ? [...found.values()][0] : null;
}
