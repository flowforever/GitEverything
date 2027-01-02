// Shared host-side data contract. These types do not register providers,
// grant process access, or convert an unverified renderer path into authority.
export type ProjectSnapshot =
  | {
      kind: "mr";
      repoPath: string;
      baseOid: string;
      headOid: string;
      side: "old" | "new";
    }
  | {
      kind: "local";
      repoPath: string;
      revision: string;
      workingTreeGeneration: string;
    };
export type ReadOnlyProjectRequest = {
  requestId: string;
  providerId: string;
  providerVersion: string;
  activationEpoch: number;
  snapshot: ProjectSnapshot;
  projectFingerprint: string;
  deadlineMs: number;
  // CancelSignal is out-of-band in the host supervisor; never serialized
  // as a provider grant. Paths and file bytes are host-resolved input only.
};
export type SourceLocation = {
  rootRelativePath: string;
  line: number;
  column: number;
  positionEncoding: "utf-16" | "utf-8" | "utf-32";
  revision: string;
};
export type DependencyLocator = {
  ecosystem: string;
  packageName: string;
  version: string;
  issuer: string;
  integrity?: string;
  provenance: "lockfile" | "manifest" | "verified-host-artifact";
};
export type ProjectModel = {
  projectId: string;
  rootRelativePath: string;
  languageIds: string[];
  dependencies: DependencyLocator[];
};
export type ProjectTaskDescriptor = {
  taskId: string;
  groupId: string;
  projectId: string;
  label: string;
  manifestPath: string;
  discoveryFingerprint: string;
  manifestDigest: string;
  range: {
    startLine: number;
    endLine: number;
    startColumn: number;
    endColumn: number;
  };
  // Explicit Run uses the host task state machine and current identity check.
  // No shell string, callback, or executable command crosses discovery.
};
export type ReadOnlyProjectResult<T> =
  | { status: "complete" | "partial"; requestId: string; value: T }
  | { status: "unavailable" | "cancelled"; requestId: string; reason: string };
