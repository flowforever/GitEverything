import type { LocalTaskSource } from "./native-project-run-api";
import type { ProjectCatalog, ProjectTaskDescriptor } from "./project-model";

export type RunCapability = Readonly<{
  platformAvailable: boolean;
  manager: "npm" | "pnpm" | "yarn" | null;
  available: boolean;
  toolchainLabel: string | null;
}>;

/** A renderer affordance, never an execution grant. Native re-proves the
 * exact observed manifest, selector, toolchain, and user authorization. */
export function taskRunSource(
  catalog: ProjectCatalog,
  task: ProjectTaskDescriptor,
  capability: RunCapability,
): LocalTaskSource | null {
  if (
    !catalog.complete ||
    !capability.available ||
    !capability.platformAvailable
  )
    return null;
  const project = catalog.projects.find((p) => p.tasks.includes(task));
  if (
    !project ||
    task.status !== "discovered" ||
    task.providerId !== catalog.providerId ||
    task.selector.kind !== "package-script" ||
    (project.manager.status !== "detected" &&
      project.manager.status !== "declared")
  )
    return null;
  const label = capability.toolchainLabel;
  if (
    capability.manager !== project.manager.manager ||
    !label?.startsWith(project.manager.manager + " ")
  )
    return null;
  if (
    project.manager.status === "declared" &&
    label !== `${project.manager.manager} ${project.manager.version}`
  )
    return null;
  return {
    revision: catalog.identity.revision,
    manifestPath: task.manifestPath,
    manifestDigest: task.manifestDigest,
    script: task.selector.name,
  };
}
