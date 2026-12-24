import { useEffect } from "react";
import type { FileBytes } from "@/lib/git/api";
import {
  gitCodeSnapshotFile,
  gitCodeSnapshotListing,
} from "@/lib/git/api/pr-snapshot";
import { FULL_OID_RE } from "@/lib/git/oid";

type Repo = { path: string; name: string };
type Catalog = {
  revision: string;
  manifests: Map<string, string[]>;
  complete: boolean;
};
export const isPackageManifest = (path: string) =>
  /(?:^|\/)package\.json$/.test(path) && !/(?:^|\/)node_modules\//.test(path);
const catalogs = new Map<string, Catalog>();
const pending = new Map<string, Promise<void>>();
const MAX_MANIFESTS = 192;
const REFRESH_MS = 5 * 60 * 1000;

function readName(file: FileBytes | null): string | null {
  if (!file?.base64 || file.tooLarge || file.base64.length > 256_000)
    return null;
  try {
    const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
    const name = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    )?.name;
    return typeof name === "string" &&
      /^(?:@[a-z0-9_.-]+\/)?[a-z0-9][a-z0-9_.-]*$/.test(name)
      ? name
      : null;
  } catch {
    return null;
  }
}

async function indexRepo(path: string, current: () => boolean) {
  // Git tree only: never inspect node_modules, run scripts, fetch or change refs.
  const listing = await gitCodeSnapshotListing(path, "HEAD");
  if (!current() || !FULL_OID_RE.test(listing.revision)) return;
  if (catalogs.get(path)?.revision === listing.revision) return;
  const manifests = listing.paths.filter(
    ({ path, undecodable }) => !undecodable && isPackageManifest(path),
  );
  const matches = new Map<string, string[]>();
  let complete = manifests.length <= MAX_MANIFESTS;
  for (let i = 0; i < Math.min(manifests.length, MAX_MANIFESTS); i += 4) {
    if (!current()) return;
    const found = await Promise.all(
      manifests.slice(i, Math.min(i + 4, MAX_MANIFESTS)).map(async (entry) => ({
        manifest: entry.path,
        name: readName(
          await gitCodeSnapshotFile(path, listing.revision, entry.path).catch(
            () => null,
          ),
        ),
      })),
    );
    for (const { name, manifest } of found) {
      if (!name) {
        complete = false;
        continue;
      }
      const existing = matches.get(name) ?? [];
      existing.push(manifest);
      matches.set(name, existing);
    }
  }
  if (current())
    catalogs.set(path, {
      revision: listing.revision,
      manifests: matches,
      complete,
    });
}

export async function refreshRegisteredPackages(
  repos: readonly Repo[],
  current: () => boolean = () => true,
) {
  const paths = new Set(repos.map(({ path }) => path));
  for (const path of catalogs.keys())
    if (!paths.has(path)) catalogs.delete(path);
  // Yield between repositories, and bound native work even during bulk import.
  for (const path of paths) {
    if (!current()) return;
    const existing = pending.get(path);
    if (existing) await existing;
    if (!current()) return;
    const work = indexRepo(path, current).catch(() => {
      if (current()) catalogs.delete(path);
    });
    pending.set(path, work);
    await work;
    if (pending.get(path) === work) pending.delete(path);
  }
}

export function exactPackageManifests(
  path: string,
  commit: string,
  name: string,
): readonly string[] | null {
  const catalog = catalogs.get(path);
  return catalog?.complete && catalog.revision === commit
    ? (catalog.manifests.get(name) ?? [])
    : null;
}

/** Exact current package names from the local catalog are candidate hints;
 * each candidate is still revalidated against the selected version tag. */
export function registeredMatchingPackages<T extends Repo>(
  repos: readonly T[],
  name: string,
): T[] {
  return repos.filter((repo) => catalogs.get(repo.path)?.manifests.has(name));
}

export function prioritizePackageRepos<T extends Repo>(
  repos: readonly T[],
  name: string,
): T[] {
  // HEAD doesn't prove a historical package was absent. Keep unindexed and
  // nonmatching repos available for exact tag validation or an explicit choice.
  return [...repos].sort(
    (a, b) =>
      Number(catalogs.get(b.path)?.manifests.has(name) ?? false) -
      Number(catalogs.get(a.path)?.manifests.has(name) ?? false),
  );
}

export function useRegisteredPackageCatalog(
  repos: readonly Repo[] | undefined,
) {
  const paths = repos
    ? JSON.stringify([...new Set(repos.map(({ path }) => path))].sort())
    : null;
  useEffect(() => {
    if (paths === null) return;
    const entries = (JSON.parse(paths) as string[]).map((path) => ({
      path,
      name: "",
    }));
    let live = true;
    let running = false;
    const refresh = async () => {
      if (running) return;
      running = true;
      try {
        await refreshRegisteredPackages(entries, () => live);
      } finally {
        running = false;
      }
    };
    const startup = setTimeout(() => void refresh(), 250);
    const periodic = setInterval(() => void refresh(), REFRESH_MS);
    return () => {
      live = false;
      clearTimeout(startup);
      clearInterval(periodic);
    };
  }, [paths]);
}
