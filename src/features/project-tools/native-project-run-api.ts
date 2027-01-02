import { invoke } from "@/lib/tauri/invoke";
import { projectId } from "./native-project-contract";
import {
  decodeProjectRunCapability,
  decodeProjectRunStatus,
  type ProjectRunCapability,
  type ProjectRunStatus,
} from "./native-project-run-contract";

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const exactId = (value: string): string => {
  if (!projectId(value)) throw new Error("Project task context changed.");
  return value;
};
export type LocalTaskSource = Readonly<{
  revision: string;
  manifestPath: string;
  manifestDigest: string;
  script: string;
}>;
export async function trustNodeToolchain(leaseId: string): Promise<string> {
  const value = await invoke<unknown>("project_tools_trust_node_toolchain", {
    leaseId: exactId(leaseId),
  });
  if (
    !record(value) ||
    typeof value.label !== "string" ||
    value.label.length > 64
  )
    throw new Error("Installed toolchain trust unavailable.");
  return value.label;
}
export async function projectRunCapability(
  leaseId: string,
): Promise<ProjectRunCapability> {
  const value = decodeProjectRunCapability(
    await invoke<unknown>("project_tools_run_capability", {
      leaseId: exactId(leaseId),
    }),
  );
  if (!value) throw new Error("Project task capability unavailable.");
  return value;
}
export async function projectRunAvailable(leaseId: string): Promise<boolean> {
  return (
    (await invoke<unknown>("project_tools_run_available", {
      leaseId: exactId(leaseId),
    })) === true
  );
}
export async function runProjectTask(
  leaseId: string,
  source: LocalTaskSource,
): Promise<string> {
  // Source comes from exact current host Node catalog. Native revalidates it
  // and owns launch/approval; no executable, shell, CWD or argv crosses IPC.
  const value = await invoke<unknown>("project_tools_run", {
    leaseId: exactId(leaseId),
    revision: exactId(source.revision),
    manifestPath: source.manifestPath,
    manifestDigest: source.manifestDigest,
    script: source.script,
  });
  if (!record(value) || !projectId(value.runId))
    throw new Error("Project task unavailable.");
  return value.runId;
}
export async function projectRunStatus(
  leaseId: string,
  runId: string,
): Promise<ProjectRunStatus> {
  const value = decodeProjectRunStatus(
    await invoke<unknown>("project_tools_run_status", {
      leaseId: exactId(leaseId),
      runId: exactId(runId),
    }),
  );
  if (!value) throw new Error("Project task status unavailable.");
  return value;
}
export async function stopProjectTask(
  leaseId: string,
  runId: string,
): Promise<void> {
  await invoke<void>("project_tools_stop", {
    leaseId: exactId(leaseId),
    runId: exactId(runId),
  });
}
