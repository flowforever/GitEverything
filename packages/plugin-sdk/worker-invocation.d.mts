export type WorkerInvocationBlocker =
  | "signed-deployment-unavailable"
  | "native-owner-issuer-unavailable"
  | "installed-executable-unavailable"
  | "os-enforcement-unavailable"
  | "hard-resource-limits-unavailable"
  | "output-publication-unavailable";
export interface WorkerInvocationContract {
  readonly schemaVersion: 1;
  readonly purpose: "immutable-head-transform";
  readonly abi: "1.0.0";
  readonly maxInputBytes: 65536;
  readonly maxOutputBytes: 65536;
  readonly maxWallMillis: 10000;
}
/** This release has status only: neither a successful invocation nor a grant. */
export interface WorkerInvocationAvailability extends WorkerInvocationContract {
  readonly kind: "unavailable";
  readonly blockers: readonly WorkerInvocationBlocker[];
}
export declare const workerInvocationContract: WorkerInvocationContract;
/** Native local Preview main-window read-only command; accepts no payload. */
export declare const workerInvocationAvailabilityCommand: "preview_worker_invocation_availability";
export declare function decodeWorkerInvocationAvailability(value: unknown): WorkerInvocationAvailability | undefined;
