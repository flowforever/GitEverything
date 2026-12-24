import { invoke, isTauri } from "@tauri-apps/api/core";

// Only allowlisted event codes and bounded telemetry cross this boundary;
// never an error message, file path, source code or API payload.
type DiagnosticEvent =
  | "update_available"
  | "update_not_available"
  | "update_check_failed"
  | "update_install_started"
  | "update_installer_ready"
  | "update_install_failed"
  | "release_notes_api_loaded"
  | "release_notes_api_rate_limited"
  | "release_notes_api_timeout"
  | "release_notes_api_failed"
  | "release_notes_feed_loaded"
  | "release_notes_feed_failed"
  | "ui_error";

export function recordDiagnostic(event: DiagnosticEvent) {
  if (!isTauri()) return;
  void invoke("record_diagnostic_event", { event }).catch(() => undefined);
}

const navigationModes = [
  "definition",
  "references",
  "quick_open",
  "peek",
] as const;
const navigationStages = [
  "start",
  "snapshot",
  "read",
  "resolve",
  "worker",
  "source",
  "result",
  "api_listing",
  "api_file",
  "api_comparison",
  "api_settings",
  "api_package_source",
] as const;
const navigationOutcomes = [
  "started",
  "progress",
  "success",
  "failed",
  "partial",
  "cancelled",
] as const;
const navigationReasons = [
  "timeout",
  "file_limit",
  "manifest_limit",
  "char_limit",
  "round_limit",
  "no_progress",
  "snapshot_unavailable",
  "snapshot_mismatch",
  "unsupported",
  "worker_failed",
  "read_failed",
  "no_definition",
  "no_references",
  "workspace_package_unavailable",
  "external_source_unavailable",
  "source_picker",
  "unknown",
] as const;

export type NavigationDiagnostic = {
  mode: (typeof navigationModes)[number];
  stage: (typeof navigationStages)[number];
  outcome: (typeof navigationOutcomes)[number];
  reason?: (typeof navigationReasons)[number];
  elapsedMs?: number;
  reads?: number;
  manifests?: number;
  chars?: number;
  rounds?: number;
  targets?: number;
};

function bounded(value: number | undefined, max: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(0, Math.floor(value)))
    : undefined;
}

/**
 * Record a navigation action or an aggregate API stage, never a file-by-file
 * payload. Explicitly project known fields so an object with extra properties
 * cannot leak source text or repository paths into the native IPC.
 */
export function recordNavigationDiagnostic(diagnostic: NavigationDiagnostic) {
  if (!isTauri()) return;
  const { mode, stage, outcome, reason } = diagnostic;
  if (
    !navigationModes.includes(mode) ||
    !navigationStages.includes(stage) ||
    !navigationOutcomes.includes(outcome) ||
    (reason !== undefined && !navigationReasons.includes(reason))
  )
    return;
  const navigation = {
    mode,
    stage,
    outcome,
    reason,
    elapsed_ms: bounded(diagnostic.elapsedMs, 3_600_000),
    reads: bounded(diagnostic.reads, 16_384),
    manifests: bounded(diagnostic.manifests, 16_384),
    chars: bounded(diagnostic.chars, 20_000_000),
    rounds: bounded(diagnostic.rounds, 1024),
    targets: bounded(diagnostic.targets, 16_384),
  };
  void invoke("record_diagnostic_event", { event: { navigation } }).catch(
    () => undefined,
  );
}
