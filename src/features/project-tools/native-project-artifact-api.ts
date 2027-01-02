import { invoke } from "@/lib/tauri/invoke";
import {
  type ArtifactRequest,
  artifactSourcePath,
  decodeArtifactText,
  decodeOpenedArtifact,
  type OpenedProjectArtifact,
} from "./native-project-artifact-contract";
import type { ProjectActivation } from "./native-project-contract";
import { projectId } from "./native-project-contract";

function exactId(value: string): string {
  if (!projectId(value)) throw new Error("Project artifact context changed.");
  return value;
}
export async function openProjectArtifact(
  activation: ProjectActivation,
  request: ArtifactRequest,
): Promise<OpenedProjectArtifact> {
  exactId(request.revision);
  const opened = decodeOpenedArtifact(
    await invoke<unknown>("project_tools_open_artifact", {
      leaseId: exactId(activation.leaseId),
      request,
    }),
    activation,
    request,
  );
  if (!opened) throw new Error("Installed package artifact unavailable.");
  return opened;
}
export async function readProjectArtifact(
  activation: ProjectActivation,
  opened: OpenedProjectArtifact,
  path: string,
) {
  if (!artifactSourcePath(path) || !opened.files.includes(path))
    throw new Error("Package source member unavailable.");
  const read = decodeArtifactText(
    await invoke<unknown>("project_tools_read_artifact", {
      leaseId: exactId(activation.leaseId),
      grantId: exactId(opened.grantId),
      path,
    }),
    activation,
    opened,
    path,
  );
  if (!read) throw new Error("Installed package source changed.");
  const bytes = new TextEncoder().encode(read.text);
  const checked = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  if (checked !== read.digest)
    throw new Error("Installed package source digest changed.");
  return read;
}
export async function closeProjectArtifact(
  activation: ProjectActivation,
  opened: OpenedProjectArtifact,
): Promise<void> {
  await invoke<void>("project_tools_close_artifact", {
    leaseId: exactId(activation.leaseId),
    grantId: exactId(opened.grantId),
  });
}
