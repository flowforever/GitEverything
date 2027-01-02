import { invoke } from "@/lib/tauri/invoke";
import {
  nativeProjectActivation,
  nativeProjectSnapshot,
  nativeSelectionRequest,
  type ProjectActivation,
  projectId,
} from "./native-project-contract";

function exactId(id: string): string {
  if (!projectId(id)) throw new Error("Project selection unavailable.");
  return id;
}
export async function beginProjectSelection(expectedRepoPath: string) {
  const result = nativeSelectionRequest(
    await invoke<unknown>("project_tools_begin", { expectedRepoPath }),
  );
  if (!result) throw new Error("Project selection unavailable.");
  return result;
}
export async function activateProject(
  requestId: string,
  expectedRepoPath: string,
) {
  const result = nativeProjectActivation(
    await invoke<unknown>("project_tools_activate", {
      requestId: exactId(requestId),
    }),
    expectedRepoPath,
  );
  if (!result) throw new Error("Project activation changed.");
  return result;
}
export async function selectProject(
  requestId: string,
  registrationId: string,
  expectedRepoPath: string,
) {
  const result = nativeProjectActivation(
    await invoke<unknown>("project_tools_select", {
      requestId: exactId(requestId),
      registrationId: exactId(registrationId),
    }),
    expectedRepoPath,
  );
  if (!result) throw new Error("Project activation changed.");
  return result;
}
export async function scanProject(activation: ProjectActivation) {
  const value = nativeProjectSnapshot(
    await invoke<unknown>("project_tools_scan", {
      leaseId: exactId(activation.leaseId),
    }),
    activation,
  );
  if (!value) throw new Error("Project snapshot changed.");
  return value;
}
export const cancelProjectSelection = (requestId: string) =>
  invoke<void>("project_tools_cancel", { requestId: exactId(requestId) });
export const retireProject = (leaseId: string) =>
  invoke<void>("project_tools_retire", { leaseId: exactId(leaseId) });
