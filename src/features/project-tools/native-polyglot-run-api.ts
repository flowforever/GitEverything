import { invoke } from "@/lib/tauri/invoke";
import type { PolyglotActivation, ProviderScope } from "./native-polyglot-api";
import { projectId } from "./native-project-contract";
import {
  decodeProjectRunStatus,
  type ProjectRunStatus,
} from "./native-project-run-contract";
import type {
  PolyglotCatalog,
  PolyglotTaskDescriptor,
} from "./polyglot-project-model";
export type LanguageRunCapability = Readonly<{
  profileSupported: boolean;
  available: boolean;
  toolchainLabel: string | null;
}>;
export const noLanguageRun: LanguageRunCapability = {
  profileSupported: false,
  available: false,
  toolchainLabel: null,
};
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
function scopeArgs(activation: PolyglotActivation, scope: ProviderScope) {
  if (
    !activation.scopes.includes(scope) ||
    !projectId(activation.leaseId) ||
    !projectId(scope.scopeId)
  )
    throw Error("Language task scope changed");
  return {
    leaseId: activation.leaseId,
    providerId: scope.providerId,
    scopeId: scope.scopeId,
  };
}
export function languageRunSource(
  catalog: PolyglotCatalog,
  task: PolyglotTaskDescriptor,
  cap: LanguageRunCapability,
) {
  if (
    !catalog.complete ||
    !cap.available ||
    !cap.profileSupported ||
    catalog.providerId !== task.providerId ||
    !catalog.projects.some((p) => p.tasks.includes(task))
  )
    return null;
  const { kind, name } = task.selector;
  const supported =
    (task.providerId === "ge.project.maven" &&
      kind === "maven-phase" &&
      ["validate", "compile", "test", "package", "verify"].includes(name) &&
      cap.toolchainLabel === "Maven") ||
    (task.providerId === "ge.project.gradle" &&
      cap.toolchainLabel === "Gradle" &&
      ((kind === "gradle-discovery" && name === "tasks") ||
        (kind === "gradle-task" &&
          task.source === "native-discovered" &&
          validGradleTask(name)))) ||
    (task.providerId === "ge.project.cargo" &&
      kind === "cargo-command" &&
      ["check", "build", "test"].includes(name) &&
      cap.toolchainLabel === "Cargo") ||
    (task.providerId === "ge.project.go" &&
      kind === "go-command" &&
      ["build", "test"].includes(name) &&
      cap.toolchainLabel === "Go") ||
    (task.providerId === "ge.project.python" &&
      kind === "python-command" &&
      name === "unittest" &&
      cap.toolchainLabel === "Python");
  return supported
    ? {
        revision: catalog.identity.revision,
        manifestPath: task.manifestPath,
        manifestDigest: task.manifestDigest,
        selectorKind: kind,
        selectorName: name,
      }
    : null;
}
export async function readLanguageCapability(
  activation: PolyglotActivation,
  scope: ProviderScope,
): Promise<LanguageRunCapability> {
  const value = await invoke<unknown>(
    "polyglot_tools_run_capability",
    scopeArgs(activation, scope),
  );
  if (
    !object(value) ||
    typeof value.profileSupported !== "boolean" ||
    typeof value.available !== "boolean" ||
    (value.toolchainLabel !== null &&
      !(
        ["Cargo", "Go", "Python", "Maven", "Gradle"].includes(
          String(value.toolchainLabel),
        ) && typeof value.toolchainLabel === "string"
      )) ||
    (value.available &&
      (!value.profileSupported || value.toolchainLabel === null))
  )
    throw Error("Language Runner unavailable");
  return {
    profileSupported: value.profileSupported,
    available: value.available,
    toolchainLabel: value.toolchainLabel as string | null,
  };
}
export const trustLanguageTool = (
  activation: PolyglotActivation,
  scope: ProviderScope,
) => invoke<void>("polyglot_tools_trust_tool", scopeArgs(activation, scope));
export async function runLanguageTask(
  activation: PolyglotActivation,
  scope: ProviderScope,
  source: NonNullable<ReturnType<typeof languageRunSource>>,
) {
  const value = await invoke<unknown>("polyglot_tools_run", {
    ...scopeArgs(activation, scope),
    ...source,
  });
  if (!object(value) || !projectId(value.runId))
    throw Error("Language run receipt unavailable");
  return value.runId;
}
export function validGradleTask(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 192 &&
    value.startsWith(":") &&
    value
      .slice(1)
      .split(":")
      .every(
        (p) =>
          p !== "." &&
          p !== ".." &&
          !p.startsWith("-") &&
          /^[A-Za-z0-9_.-]+$/.test(p),
      )
  );
}
export type LanguageRunStatus = ProjectRunStatus & {
  discoveredTasks?: readonly string[];
};
export async function languageRunStatus(
  activation: PolyglotActivation,
  scope: ProviderScope,
  id: string,
): Promise<LanguageRunStatus> {
  if (!projectId(id)) throw Error("Language run receipt unavailable");
  const raw = await invoke<unknown>("polyglot_tools_run_status", {
    ...scopeArgs(activation, scope),
    runId: id,
  });
  const status = decodeProjectRunStatus(raw);
  if (!status || !object(raw)) throw Error("Language run unavailable");
  if (raw.discoveredTasks === undefined) return status;
  if (
    scope.providerId !== "ge.project.gradle" ||
    status.phase !== "succeeded" ||
    status.truncated ||
    !Array.isArray(raw.discoveredTasks) ||
    raw.discoveredTasks.length > 256 ||
    !raw.discoveredTasks.every(validGradleTask) ||
    new Set(raw.discoveredTasks).size !== raw.discoveredTasks.length
  )
    throw Error("Gradle task discovery receipt unavailable");
  return { ...status, discoveredTasks: raw.discoveredTasks };
}
export const stopLanguageTask = (
  activation: PolyglotActivation,
  scope: ProviderScope,
  id: string,
) => {
  if (!projectId(id)) throw Error("Language run receipt unavailable");
  const { leaseId, scopeId } = scopeArgs(activation, scope);
  return invoke<void>("polyglot_tools_stop", { leaseId, scopeId, runId: id });
};
