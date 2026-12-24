import {
  gitCodeSnapshotFile,
  gitCodeSnapshotListing,
} from "@/lib/git/api/pr-snapshot";
import { FULL_OID_RE } from "@/lib/git/oid";
import type { ExternalRevision } from "./resolve-external-revision";
import { DEFINITION_FILE_RE, isSourceConfig } from "./review-definition-types";
import type { PackageSourceOrigin } from "./review-external-sources";

const PRIVATE_SOURCE_ROOT = /(?:^|\/)node_modules\//;
const PACKAGE_NAME = /^(?:@[a-z0-9_.-]+\/)?[a-z0-9][a-z0-9_.-]*$/;
const MAX_PATHS = 2_000;

/** Read-only virtual package at a pinned source revision. Only requested blobs
 * are read, including inherited JSON configs. */
export async function loadPackageSource(
  revision: ExternalRevision,
  packageName: string,
  current: () => boolean,
  decode: (
    data: Awaited<ReturnType<typeof gitCodeSnapshotFile>>,
  ) => string | null,
) {
  if (
    !current() ||
    !FULL_OID_RE.test(revision.commit) ||
    !PACKAGE_NAME.test(packageName)
  )
    return null;
  const tree = await gitCodeSnapshotListing(revision.repoPath, revision.commit);
  if (!current() || tree.revision !== revision.commit) return null;
  const manifest = revision.packageDirectory + "package.json";
  const prefix = `node_modules/${packageName}/`;
  const origins = new Map<string, PackageSourceOrigin>();
  for (const { path, undecodable } of tree.paths) {
    if (undecodable || !path.startsWith(revision.packageDirectory)) continue;
    const inside = path.slice(revision.packageDirectory.length);
    if (
      PRIVATE_SOURCE_ROOT.test(inside) ||
      !(
        path === manifest ||
        DEFINITION_FILE_RE.test(inside) ||
        isSourceConfig(inside)
      )
    )
      continue;
    origins.set(prefix + inside, {
      repoPath: revision.repoPath,
      commit: revision.commit,
      path,
    });
    if (origins.size > MAX_PATHS) return null;
  }
  if (!origins.has(prefix + "package.json")) return null;
  return {
    origins,
    async read(name: string) {
      const origin = origins.get(name);
      if (!origin || !current()) return null;
      const file = await gitCodeSnapshotFile(
        origin.repoPath,
        origin.commit,
        origin.path,
      );
      if (!current()) return null;
      const text = decode(file);
      if (text === null || name !== prefix + "package.json") return text;
      try {
        const data = JSON.parse(text);
        const source =
          typeof data.source === "string"
            ? data.source.replace(/^\.\//, "")
            : null;
        // An explicit source entry can replace a missing build output at the
        // pinned revision. Do not guess exports or map arbitrary dist paths.
        const built = data.types ?? data.typings ?? data.main;
        if (
          source &&
          DEFINITION_FILE_RE.test(source) &&
          origins.has(prefix + source) &&
          !data.exports &&
          typeof built === "string" &&
          !origins.has(prefix + built.replace(/^\.\//, ""))
        )
          return JSON.stringify({ ...data, types: "./" + source });
      } catch {
        // TypeScript can still handle the original manifest.
      }
      return text;
    },
  };
}
