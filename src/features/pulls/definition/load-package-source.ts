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
const ROOT = "/snapshot/";

// Resolve metadata paths against their declaring location in the selected
// revision. Never consult a working copy or let a path leave that revision.
function relativeTo(file: string, value: string) {
  if (
    !value ||
    value.startsWith("/") ||
    /[\\\0]/.test(value) ||
    /^[\w+.-]+:/.test(value)
  )
    return null;
  const pieces = file.split("/").slice(0, -1);
  for (const part of value.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!pieces.length) return null;
      pieces.pop();
    } else pieces.push(part);
  }
  return pieces.join("/");
}

function validTreePath(path: string) {
  return (
    path
      .split("/")
      .every(
        (part) => !!part && part !== "." && part !== ".." && part !== ".git",
      ) &&
    !/[\\\0]/.test(path) &&
    !PRIVATE_SOURCE_ROOT.test(path)
  );
}

/** Read-only virtual package at a pinned source revision. Only requested blobs
 * are read, including inherited JSON configs. */
export async function loadPackageSource(
  revision: ExternalRevision,
  packageName: string,
  current: () => boolean,
  decode: (
    data: Awaited<ReturnType<typeof gitCodeSnapshotFile>>,
  ) => string | null,
  /** Exact npm virtual location from an already proven immutable lock issuer. */
  virtualLocation?: string,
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
  const location = virtualLocation ?? `node_modules/${packageName}`;
  if (
    location.length > 2048 ||
    !(
      location === `node_modules/${packageName}` ||
      location.endsWith(`/node_modules/${packageName}`)
    ) ||
    location.includes("\\") ||
    location.includes(":") ||
    [...location].some(
      (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
    ) ||
    !location
      .split("/")
      .every((p) => p && p !== "." && p !== ".." && p.toLowerCase() !== ".git")
  )
    return null;
  const prefix = location + "/";
  const configPrefix = `node_modules/.giteverything-config/${encodeURIComponent(virtualLocation ? location : packageName)}/`;
  const toVirtual = (path: string) =>
    path === revision.packageDirectory.replace(/\/$/, "")
      ? prefix
      : path.startsWith(revision.packageDirectory)
        ? prefix + path.slice(revision.packageDirectory.length)
        : configPrefix + path;
  const origins = new Map<string, PackageSourceOrigin>();
  const siblingConfigs: string[] = [];
  for (const { path, undecodable } of tree.paths) {
    if (undecodable || !validTreePath(path)) continue;
    if (!path.startsWith(revision.packageDirectory)) {
      // The full list is only a bounded metadata inventory. Outside-source
      // bodies never enter the resolver; sibling JSON is fetched lazily.
      if (
        isSourceConfig(path) &&
        !/(?:^|\/)package\.json$/i.test(path) &&
        siblingConfigs.length <= MAX_PATHS
      )
        siblingConfigs.push(path);
      continue;
    }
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
  // Avoid turning a large monorepo's unrelated JSON into an unbounded read.
  // When this inventory cannot fit, missing inherited configs remain missing.
  if (origins.size + siblingConfigs.length <= MAX_PATHS)
    for (const path of siblingConfigs)
      origins.set(toVirtual(path), {
        repoPath: revision.repoPath,
        commit: revision.commit,
        path,
      });

  async function relocateConfig(
    file: string,
    text: string,
  ): Promise<string | null> {
    const ts = (await import("typescript")).default;
    if (!current()) return null;
    const parsed = ts.parseConfigFileTextToJson(file, text);
    if (parsed.error || !parsed.config || typeof parsed.config !== "object")
      return text;
    const data = parsed.config;
    let changed = false;
    let invalidExtends = false;
    const mapRelative = (value: string) => {
      const path = relativeTo(file, value);
      return path === null ? null : ROOT + toVirtual(path);
    };
    const translateExtends = (value: unknown) => {
      if (typeof value !== "string" || !revision.packageDirectory) return value;
      if (
        value.startsWith("/") ||
        /[\\\0]/.test(value) ||
        /^[\w+.-]+:/.test(value)
      ) {
        invalidExtends = true;
        return value;
      }
      if (!value.startsWith(".")) return value;
      const path = relativeTo(file, value);
      if (path === null) {
        invalidExtends = true;
        return value;
      }
      // TypeScript supports omitted .json and directory tsconfig.json. Only
      // remap a tracked candidate from this same checked commit.
      const exact = [path, path + ".json", path + "/tsconfig.json"].find(
        (candidate) => origins.has(toVirtual(candidate)),
      );
      if (!exact) {
        if (
          !file.startsWith(revision.packageDirectory) ||
          !path.startsWith(revision.packageDirectory)
        )
          invalidExtends = true;
        return value;
      }
      // In-package relatives already have their original relative geometry.
      if (
        file.startsWith(revision.packageDirectory) &&
        exact.startsWith(revision.packageDirectory)
      )
        return value;
      changed = true;
      return ROOT + toVirtual(exact);
    };
    if (Array.isArray(data.extends))
      data.extends = data.extends.map(translateExtends);
    else if (data.extends !== undefined)
      data.extends = translateExtends(data.extends);
    if (invalidExtends) return null;

    if (!file.startsWith(revision.packageDirectory)) {
      // The sibling config is relocated for isolation. Preserve the declared
      // base for filesystem-valued options; only tracked package source files
      // may participate in output mapping, even if an inherited glob is broad.
      const translatePath = (value: unknown) => {
        if (typeof value !== "string") return value;
        const mapped = mapRelative(value);
        if (mapped !== null) {
          changed = true;
          return mapped;
        }
        return value;
      };
      const options = data.compilerOptions;
      if (options && typeof options === "object") {
        for (const key of [
          "rootDir",
          "outDir",
          "declarationDir",
          "baseUrl",
          "outFile",
          "tsBuildInfoFile",
          "mapRoot",
          "sourceRoot",
        ])
          if (typeof options[key] === "string")
            options[key] = translatePath(options[key]);
        for (const key of ["rootDirs", "typeRoots"])
          if (Array.isArray(options[key]))
            options[key] = options[key].map(translatePath);
        // With a declared baseUrl, TypeScript already interprets relative paths
        // against its remapped base. Without it, translate their declaration base.
        if (
          !options.baseUrl &&
          options.paths &&
          typeof options.paths === "object"
        )
          for (const [key, values] of Object.entries(options.paths))
            if (Array.isArray(values))
              options.paths[key] = values.map(translatePath);
      }
      for (const key of ["files", "include", "exclude"])
        if (Array.isArray(data[key])) data[key] = data[key].map(translatePath);
      if (Array.isArray(data.references))
        data.references = data.references.map((entry: unknown) =>
          entry && typeof entry === "object" && "path" in entry
            ? { ...entry, path: translatePath(entry.path) }
            : entry,
        );
    }
    return changed ? JSON.stringify(data) : text;
  }
  return {
    origins,
    configPrefix,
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
      if (text === null) return null;
      if (name !== prefix + "package.json")
        return isSourceConfig(name) && revision.packageDirectory
          ? relocateConfig(origin.path, text)
          : text;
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
