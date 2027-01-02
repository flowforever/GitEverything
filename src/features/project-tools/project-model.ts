/** Host-only project discovery contracts. Snapshot identity is minted by the
 * native host, never a path/identity claimed by a plugin or repository file.
 * A model/catalog is descriptive metadata: it conveys NO process authority. */
export const PROJECT_CATALOG_SCHEMA = 1 as const;
/** UTF-16 offsets, end-exclusive, and 1-based human display positions. */
export type SourceLocation = Readonly<{
  offset: number;
  line: number;
  column: number;
}>;
export type SourceRange = Readonly<{
  start: SourceLocation;
  end: SourceLocation;
}>;
export type SnapshotIdentity = Readonly<{
  checkoutId: string;
  worktreeId: string;
  generation: string;
  revision: string;
}>;
export type ManifestSnapshot = Readonly<{
  path: string;
  digest: string;
  /** Evidence-only files (locks, PnP loader) carry no text. */
  text?: string;
}>;
export type ProjectSnapshot = Readonly<{
  identity: SnapshotIdentity;
  files: readonly ManifestSnapshot[];
  complete: boolean;
}>;
export type PackageManager = "npm" | "pnpm" | "yarn";
export type ToolchainResolution =
  | {
      status: "declared";
      manager: PackageManager;
      version: string;
      evidence: readonly string[];
    }
  | { status: "detected"; manager: PackageManager; evidence: readonly string[] }
  | {
      status: "ambiguous";
      evidence: readonly string[];
      reason: string;
    }
  | {
      status: "unavailable";
      evidence: readonly string[];
      reason: string;
    };
export type ProjectTaskSelector = Readonly<{
  kind: "package-script";
  /** Exact key from the verified manifest. Never a command string or regex. */
  name: string;
}>;
export type ProjectTaskDescriptor = Readonly<{
  providerId: string;
  /** Stable within the exact checkout, descriptive only (not a permission). */
  id: string;
  projectRoot: string;
  selector: ProjectTaskSelector;
  manifestPath: string;
  manifestDigest: string;
  location: Readonly<{ keyRange: SourceRange; valueRange: SourceRange }>;
  title: string;
  status: "discovered" | "unavailable";
  reason?: string;
}>;
export type ProjectModel = Readonly<{
  providerId: string;
  root: string;
  name: string;
  manifestPath: string;
  manifestDigest: string;
  workspaceRoot?: string;
  manager: ToolchainResolution;
  linker: "pnp" | "node-modules" | "pnpm" | "unknown";
  tasks: readonly ProjectTaskDescriptor[];
}>;
export type DiscoveryProblem = Readonly<{ path: string; code: string }>;
export type ProjectCatalog = Readonly<{
  schemaVersion: typeof PROJECT_CATALOG_SCHEMA;
  providerId: string;
  identity: SnapshotIdentity;
  complete: boolean;
  projects: readonly ProjectModel[];
  problems: readonly DiscoveryProblem[];
}>;
export interface ProjectTaskProvider {
  readonly id: string;
  /** Pure bounded projection of host-supplied files. No IO, callbacks or subprocess. */
  discover(snapshot: ProjectSnapshot): ProjectCatalog;
}

/** Identity of the actual displayed full config text, supplied by the host
 * renderer, never inferred from a selected file name or local path. */
export type VisibleProjectManifest = Readonly<{
  identity: SnapshotIdentity;
  manifestPath: string;
  manifestDigest: string;
  source: "worktree" | "historical";
}>;
export type InlineProjectTask = Readonly<{
  task: ProjectTaskDescriptor;
  execution: "unavailable";
  reason: string;
}>;

export function projectTasksForVisibleManifest(
  catalog: ProjectCatalog,
  visible: VisibleProjectManifest,
): readonly InlineProjectTask[] {
  const a = catalog.identity;
  const b = visible.identity;
  if (
    a.checkoutId !== b.checkoutId ||
    a.worktreeId !== b.worktreeId ||
    a.generation !== b.generation ||
    a.revision !== b.revision
  )
    return [];
  return catalog.projects
    .flatMap((project) => project.tasks)
    .filter(
      (task) =>
        task.manifestPath === visible.manifestPath &&
        task.manifestDigest === visible.manifestDigest,
    )
    .map((task) => ({
      task,
      execution: "unavailable",
      reason:
        visible.source === "historical"
          ? "Historical comparison is not a local execution source"
          : (task.reason ?? "Project task execution broker is not connected"),
    }));
}

/** Common rail projection: enabled, recognized project only; identity-scoped
 * persisted disclosure key. Render tasks and toolchain status in existing
 * resizable/collapsible rail, not a parallel task execution system. */
export type ProjectTaskRailGroup = Readonly<{
  id: string;
  providerId: string;
  title: string;
  projects: readonly ProjectTaskRailProject[];
}>;
export type ProjectTaskRailProject = Readonly<{
  id: string;
  project: ProjectModel;
  children: readonly ProjectTaskRailProject[];
}>;
export function projectTaskRailGroups(
  catalog: ProjectCatalog,
  enabled: boolean,
): readonly ProjectTaskRailGroup[] {
  if (!enabled || catalog.projects.length === 0) return [];
  const { checkoutId, worktreeId } = catalog.identity;
  const key = (root: string) =>
    JSON.stringify([checkoutId, worktreeId, catalog.providerId, root]);
  // The provider contract guarantees a workspace parent is a strictly
  // shallower relative directory. Recheck before grouping to prevent cycles.
  const byRoot = new Map(catalog.projects.map((p) => [p.root, p]));
  const children = new Map<string, ProjectModel[]>();
  const roots: ProjectModel[] = [];
  for (const project of catalog.projects) {
    const parent = project.workspaceRoot;
    if (
      parent !== undefined &&
      parent !== project.root &&
      byRoot.has(parent) &&
      (!parent || project.root.startsWith(parent + "/"))
    ) {
      const list = children.get(parent) ?? [];
      list.push(project);
      children.set(parent, list);
    } else roots.push(project);
  }
  function group(project: ProjectModel): ProjectTaskRailProject {
    return {
      id: key(project.root),
      project,
      children: (children.get(project.root) ?? []).map(group),
    };
  }
  return [
    {
      id: JSON.stringify([checkoutId, worktreeId, catalog.providerId]),
      providerId: catalog.providerId,
      title:
        catalog.providerId === "ge.project.node"
          ? "NPM Scripts"
          : catalog.providerId,
      projects: roots.map(group),
    },
  ];
}
