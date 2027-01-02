import { decodeSafeProjectYaml } from "../../lib/extensions/safe-project-yaml.ts";
import { type JsonPropertyLocation, parseUniqueJson } from "./node-json.ts";
import {
  hasControlCharacters,
  inWorkspace,
  pnpmPatterns,
  safeRelativePath,
  workspacePatterns,
} from "./node-workspaces.ts";
import type {
  DiscoveryProblem,
  ManifestSnapshot,
  PackageManager,
  ProjectCatalog,
  ProjectModel,
  ProjectSnapshot,
  ProjectTaskDescriptor,
  ProjectTaskProvider,
  ToolchainResolution,
} from "./project-model.ts";

export const NODE_PROJECT_PROVIDER_ID = "ge.project.node";
const MAX_FILES = 4096;
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_PROJECTS = 512;
const MAX_TASKS = 4096;
const TYPES = new Set([
  "package.json",
  "pnpm-workspace.yaml",
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  ".pnp.cjs",
  ".pnp.js",
  ".yarnrc.yml",
]);
const parent = (path: string) =>
  path.slice(0, Math.max(0, path.lastIndexOf("/")));
const join = (root: string, basename: string) =>
  root ? root + "/" + basename : basename;
const relative = (ancestor: string, child: string) =>
  !ancestor
    ? child
    : child.startsWith(ancestor + "/")
      ? child.slice(ancestor.length + 1)
      : null;
const object = (candidate: unknown): candidate is Record<string, unknown> =>
  candidate !== null &&
  typeof candidate === "object" &&
  !Array.isArray(candidate);
const safeName = (v: string) =>
  v.length > 0 && v.length <= 256 && !hasControlCharacters(v);
type Parsed = {
  file: ManifestSnapshot;
  root: string;
  value: Record<string, unknown>;
  locations: ReadonlyMap<string, JsonPropertyLocation>;
  patterns: string[];
  validPatterns: boolean;
};

function resolveManager(
  files: ReadonlyMap<string, ManifestSnapshot>,
  roots: string[],
  declarations: { path: string; value: unknown }[],
): ToolchainResolution {
  const evidence: string[] = [];
  const managers = new Set<PackageManager>();
  const versions = new Set<string>();
  let invalid = false;
  for (const item of declarations) {
    if (item.value === undefined) continue;
    evidence.push(item.path);
    const result =
      typeof item.value === "string"
        ? /^(npm|pnpm|yarn)@([0-9][0-9A-Za-z.+_-]{0,127})$/.exec(item.value)
        : null;
    if (!result) {
      invalid = true;
      continue;
    }
    managers.add(result[1] as PackageManager);
    versions.add(result[2]);
  }
  const locks: readonly [string, PackageManager][] = [
    ["package-lock.json", "npm"],
    ["npm-shrinkwrap.json", "npm"],
    ["pnpm-lock.yaml", "pnpm"],
    ["pnpm-workspace.yaml", "pnpm"],
    ["yarn.lock", "yarn"],
    [".pnp.cjs", "yarn"],
    [".pnp.js", "yarn"],
  ];
  for (const root of roots)
    for (const [name, manager] of locks) {
      const path = join(root, name);
      if (files.has(path)) {
        managers.add(manager);
        evidence.push(path);
      }
    }
  const unique = [...new Set(evidence)].sort();
  if (invalid || managers.size > 1 || versions.size > 1)
    return {
      status: "ambiguous",
      evidence: unique,
      reason: "Conflicting or unsupported package manager evidence",
    };
  if (managers.size !== 1)
    return {
      status: "unavailable",
      evidence: unique,
      reason:
        "No package manager evidence; choose an installed manager explicitly",
    };
  const manager = [...managers][0];
  return versions.size === 1
    ? {
        status: "declared",
        manager,
        version: [...versions][0],
        evidence: unique,
      }
    : { status: "detected", manager, evidence: unique };
}
function linker(
  files: ReadonlyMap<string, ManifestSnapshot>,
  roots: string[],
  manager: ToolchainResolution,
  problems: DiscoveryProblem[],
): ProjectModel["linker"] {
  if (manager.status === "ambiguous" || manager.status === "unavailable")
    return "unknown";
  if (manager.manager !== "yarn")
    return manager.manager === "pnpm" ? "pnpm" : "node-modules";
  const modes = new Set<ProjectModel["linker"]>();
  for (const root of roots) {
    if (files.has(join(root, ".pnp.cjs")) || files.has(join(root, ".pnp.js")))
      modes.add("pnp");
    const rc = files.get(join(root, ".yarnrc.yml"));
    if (!rc) continue;
    const parsed =
      rc.text === undefined ? undefined : decodeSafeProjectYaml(rc.text);
    if (!parsed || parsed.status !== "parsed" || !object(parsed.value)) {
      problems.push({
        path: rc.path,
        code: "unsupported-or-malformed-yarn-config",
      });
      return "unknown";
    }
    const mode = parsed.value.nodeLinker;
    if (mode !== undefined) {
      if (mode !== "pnp" && mode !== "node-modules" && mode !== "pnpm") {
        problems.push({ path: rc.path, code: "unsupported-node-linker" });
        return "unknown";
      }
      modes.add(mode);
    }
  }
  return modes.size === 1 ? [...modes][0] : "unknown";
}
function parseManifest(
  file: ManifestSnapshot,
  files: ReadonlyMap<string, ManifestSnapshot>,
  problems: DiscoveryProblem[],
): Parsed | null {
  const root = parent(file.path);
  let document: ReturnType<typeof parseUniqueJson>;
  try {
    document = parseUniqueJson(file.text ?? "");
  } catch {
    problems.push({ path: file.path, code: "malformed-or-duplicate-json" });
    return null;
  }
  const value = document.value;
  if (!object(value)) {
    problems.push({ path: file.path, code: "invalid-manifest" });
    return null;
  }
  let patterns: string[] = [];
  let validPatterns = true;
  const yamlPath = join(root, "pnpm-workspace.yaml");
  try {
    const yaml = files.get(yamlPath);
    if (yaml) {
      if (yaml.text === undefined) throw Error("unavailable yaml");
      patterns = pnpmPatterns(yaml.text);
    } else if (value.workspaces !== undefined) {
      patterns = workspacePatterns(
        object(value.workspaces) ? value.workspaces.packages : value.workspaces,
      );
    }
  } catch {
    validPatterns = false;
    problems.push({
      path: files.has(yamlPath) ? yamlPath : file.path,
      code: "unsupported-or-malformed-workspaces",
    });
  }
  return {
    file,
    root,
    value,
    locations: document.scripts,
    patterns,
    validPatterns,
  };
}
/** Strict projection: a package.json script is only a selector and source
 * fingerprint. No script body is returned, no inferred default command.
 * Parsed rows cannot be submitted to the existing personal TaskDef runner. */
function discover(snapshot: ProjectSnapshot): ProjectCatalog {
  const problems: DiscoveryProblem[] = [];
  const files = new Map<string, ManifestSnapshot>();
  const duplicates = new Set<string>();
  let totalBytes = 0;
  const report = (path: string, code: string) => {
    if (problems.length < 256) problems.push({ path, code });
  };
  if (snapshot.files.length > MAX_FILES) report("", "file-budget");
  for (const file of snapshot.files.slice(0, MAX_FILES)) {
    if (
      !safeRelativePath(file.path) ||
      !TYPES.has(file.path.split("/").at(-1) ?? "") ||
      !/^[0-9a-f]{64}$/.test(file.digest)
    ) {
      // Never echo a rejected arbitrary path.
      report("", "invalid-host-file");
      continue;
    }
    if (files.has(file.path) || duplicates.has(file.path)) {
      files.delete(file.path);
      duplicates.add(file.path);
      report(file.path, "duplicate-host-file");
      continue;
    }
    // Lock and PnP evidence are presence-only. Never use or return their source.
    const mayParse =
      /(?:^|\/)(package\.json|pnpm-workspace\.yaml|\.yarnrc\.yml)$/.test(
        file.path,
      );
    const text = mayParse ? file.text : undefined;
    if (text !== undefined) {
      totalBytes += text.length * 2;
      if (text.length > 256 * 1024 || totalBytes > MAX_BYTES) {
        report(file.path, "text-budget");
        files.set(file.path, { path: file.path, digest: file.digest });
        continue;
      }
    }
    files.set(file.path, { path: file.path, digest: file.digest, text });
  }
  const manifests = [...files.values()]
    .filter((f) => /(?:^|\/)package\.json$/.test(f.path))
    .sort((a, b) => a.path.localeCompare(b.path));
  if (manifests.length > MAX_PROJECTS) report("", "project-budget");
  const parsed = manifests
    .slice(0, MAX_PROJECTS)
    .map((f) => parseManifest(f, files, problems))
    .filter((p): p is Parsed => p !== null);
  // A pnpm workspace may legitimately have no root package.json. Retain the
  // workspace root as a non-runnable group, backed by the declared YAML file.
  for (const file of files.values()) {
    if (!/(?:^|\/)pnpm-workspace\.yaml$/.test(file.path)) continue;
    const root = parent(file.path);
    if (files.has(join(root, "package.json"))) continue;
    if (parsed.length >= MAX_PROJECTS) {
      report(file.path, "project-budget");
      break;
    }
    let patterns: string[] = [];
    let validPatterns = true;
    try {
      if (file.text === undefined) throw Error("missing");
      patterns = pnpmPatterns(file.text);
    } catch {
      validPatterns = false;
      report(file.path, "unsupported-or-malformed-workspaces");
    }
    parsed.push({
      file,
      root,
      value: {},
      locations: new Map(),
      patterns,
      validPatterns,
    });
  }
  const models: ProjectModel[] = [];
  let taskCount = 0;
  for (const pkg of parsed) {
    const owners = parsed.filter((p) => {
      if (p === pkg || !p.validPatterns) return false;
      const path = relative(p.root, pkg.root);
      return path !== null && path !== "" && inWorkspace(p.patterns, path);
    });
    const owner = owners.length === 1 ? owners[0] : undefined;
    const unresolvedAncestor = parsed.some(
      (p) =>
        p !== pkg && !p.validPatterns && relative(p.root, pkg.root) !== null,
    );
    const roots = owner ? [owner.root, pkg.root] : [pkg.root];
    let manager = resolveManager(
      files,
      roots,
      owner
        ? [
            { path: owner.file.path, value: owner.value.packageManager },
            { path: pkg.file.path, value: pkg.value.packageManager },
          ]
        : [{ path: pkg.file.path, value: pkg.value.packageManager }],
    );
    if (owners.length > 1 || unresolvedAncestor) {
      report(pkg.file.path, "ambiguous-workspace-owner");
      manager = {
        status: "ambiguous",
        evidence: manager.evidence,
        reason: "Workspace ownership unresolved",
      };
    }
    const tasks: ProjectTaskDescriptor[] = [];
    if (pkg.value.scripts !== undefined && !object(pkg.value.scripts))
      report(pkg.file.path, "invalid-scripts");
    if (object(pkg.value.scripts)) {
      for (const key of Object.keys(pkg.value.scripts).sort()) {
        if (taskCount >= MAX_TASKS) {
          report(pkg.file.path, "task-budget");
          break;
        }
        const body = pkg.value.scripts[key];
        const location = pkg.locations.get(key);
        if (!safeName(key) || typeof body !== "string" || !location) {
          report(pkg.file.path, "invalid-script");
          continue;
        }
        taskCount++;
        // These names can be interpreted as CLI options or regex-like selectors
        // in a package manager. Show their exact provenance but do not run.
        const unsafe =
          key.startsWith("-") || key.startsWith("/") || key.trim() !== key;
        const unavailable =
          unsafe ||
          !snapshot.complete ||
          duplicates.size > 0 ||
          manager.status === "ambiguous" ||
          manager.status === "unavailable";
        tasks.push({
          providerId: NODE_PROJECT_PROVIDER_ID,
          id: JSON.stringify([
            NODE_PROJECT_PROVIDER_ID,
            snapshot.identity.checkoutId,
            snapshot.identity.worktreeId,
            pkg.root,
            key,
          ]),
          projectRoot: pkg.root,
          location: {
            keyRange: location.keyRange,
            valueRange: location.valueRange,
          },
          selector: { kind: "package-script", name: key },
          manifestPath: pkg.file.path,
          manifestDigest: pkg.file.digest,
          title: key,
          status: unavailable ? "unavailable" : "discovered",
          ...(unsafe
            ? { reason: "Selector requires explicit safe toolchain support" }
            : !snapshot.complete || duplicates.size > 0
              ? { reason: "Host manifest snapshot incomplete" }
              : manager.status === "ambiguous" ||
                  manager.status === "unavailable"
                ? { reason: manager.reason }
                : {}),
        });
      }
    }
    models.push({
      providerId: NODE_PROJECT_PROVIDER_ID,
      root: pkg.root,
      name:
        typeof pkg.value.name === "string" && safeName(pkg.value.name)
          ? pkg.value.name
          : pkg.root || "Repository",
      manifestPath: pkg.file.path,
      manifestDigest: pkg.file.digest,
      ...(owner ? { workspaceRoot: owner.root } : {}),
      manager,
      linker: linker(files, roots, manager, problems),
      tasks,
    });
  }
  return {
    schemaVersion: 1,
    providerId: NODE_PROJECT_PROVIDER_ID,
    identity: { ...snapshot.identity },
    complete: snapshot.complete && problems.length === 0,
    projects: models,
    problems: problems.slice(0, 256),
  };
}
export const nodeProjectProvider: ProjectTaskProvider = Object.freeze({
  id: NODE_PROJECT_PROVIDER_ID,
  discover,
});
