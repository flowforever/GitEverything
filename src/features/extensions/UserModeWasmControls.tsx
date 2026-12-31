import { Button } from "@/components/ui/button";
import type {
  DisabledExecutableExact,
  ExecutablePackageInspection,
} from "@/lib/extensions/executable-quarantine-inspection";
import type {
  UserModeWasmResult,
  UserModeWasmStatus,
} from "@/lib/extensions/user-mode-wasm";
import { useT } from "@/lib/i18n/runtime";

export type UserModeWasmAction = "status" | "enable" | "disable" | "run";

export function UserModeWasmControls({
  exact,
  status,
  result,
  noteOutcome,
  onReviewNote,
  inspection,
  developerMode,
  running,
  cancelPending,
  cancelRequested,
  onCancel,
  onPrepare,
  onRevokeTarget,
  disabled,
  onAction,
}: {
  exact: DisabledExecutableExact;
  status: UserModeWasmStatus | null;
  result: UserModeWasmResult | null;
  noteOutcome?: "created" | "dismissed" | "unconfirmed";
  onReviewNote: (action: "create" | "dismiss") => void;
  inspection: ExecutablePackageInspection | null;
  developerMode: boolean;
  running: boolean;
  cancelPending: boolean;
  cancelRequested: boolean;
  onCancel: () => void;
  onPrepare: () => void;
  onRevokeTarget: () => void;
  disabled: boolean;
  onAction: (action: UserModeWasmAction) => void;
}) {
  const t = useT();
  const identity = exact.identity;
  const canUse =
    inspection?.package.appVersionMatches === true &&
    (inspection.package.sourceKind !== "local-directory" || developerMode);
  const runnable =
    status?.reason === "ready" &&
    status.targetPrepared &&
    (status.role === "pure-transform" || status.role === "typed-consumer");
  return (
    <section
      aria-label={t("User-mode WASM sandbox")}
      className="basis-full space-y-2 rounded-md border bg-background p-3"
    >
      <h3 className="text-sm font-medium">{t("User-mode WASM sandbox")}</h3>
      <p className="text-xs text-muted-foreground">
        {t(
          "Language sandbox only. Not OS confinement, publisher trust, or protected execution.",
        )}
      </p>
      <p className="text-xs text-muted-foreground">
        {t(
          "The native host selects the current prepared checkout and requests separate approval for each run.",
        )}
      </p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
        <dt>{t("Publisher")}</dt>
        <dd className="break-words">{identity.publisher}</dd>
        <dt>{t("Source lock SHA-256")}</dt>
        <dd className="break-all font-mono">{identity.sourceLockSha256}</dd>
        <dt>{t("Origin SHA-256")}</dt>
        <dd className="break-all font-mono">{identity.originSha256}</dd>
        <dt>{t("Result operation")}</dt>
        <dd>
          {status?.role === "action-only"
            ? t("Extension actions")
            : "giteverything.worktree-status"}
        </dd>
        {status && (
          <>
            <dt>{t("Profile role")}</dt>
            <dd>
              {t(
                status.role === "pure-transform"
                  ? "Pure transform"
                  : status.role === "typed-consumer"
                    ? "Typed consumer"
                    : status.role === "provider-only"
                      ? "Provider-only"
                      : status.role === "action-only"
                        ? "Action-only"
                        : "Unsupported mixed profile",
              )}
            </dd>
            <dt>{t("Prepared native checkout")}</dt>
            <dd>
              {status.targetPrepared
                ? t("Observed - rechecked at run")
                : t("Not prepared")}
            </dd>
          </>
        )}
      </dl>
      {status?.role === "action-only" && (
        <p className="text-xs text-muted-foreground">
          {t(
            "Use Extension actions to submit a typed form with native confirmation.",
          )}
        </p>
      )}
      {status?.role === "provider-only" && (
        <p className="text-xs text-muted-foreground">
          {t(
            "Provider-only packages run only through an explicitly approved consumer binding, never directly.",
          )}
        </p>
      )}
      {inspection && (
        <section
          aria-label={t("Verified user-mode package details")}
          className="space-y-1 rounded-md border p-2 text-xs"
        >
          <p className="text-muted-foreground">
            {t(
              "Immutable package metadata verified; component header only, no publisher trust or execution grant.",
            )}
          </p>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            <dt>{t("Source")}</dt>
            <dd>{inspection.package.sourceKind}</dd>
            <dt>{t("Runtime")}</dt>
            <dd>
              {inspection.package.runtimeKind} · {inspection.package.abi}
            </dd>
            <dt>{t("World")}</dt>
            <dd className="break-all">{inspection.package.world}</dd>
            <dt>{t("Component SHA-256")}</dt>
            <dd className="break-all font-mono">
              {inspection.package.componentSha256}
            </dd>
            <dt>{t("Manifest SHA-256")}</dt>
            <dd className="break-all font-mono">
              {inspection.package.manifestSha256}
            </dd>
            <dt>{t("Declared imports")}</dt>
            <dd className="break-all">
              {inspection.package.declaredImports.length
                ? inspection.package.declaredImports.join(", ")
                : t("None")}
            </dd>
            <dt>{t("Declared exports")}</dt>
            <dd className="break-words">
              {inspection.package.declaredExports.join(", ")}
            </dd>
            <dt>{t("Declared guest permissions")}</dt>
            <dd className="break-words">
              {inspection.package.declaredPermissions.length
                ? inspection.package.declaredPermissions.join(", ")
                : t("None")}
            </dd>
            <dt>{t("App/version lock")}</dt>
            <dd>
              {inspection.package.appVersionMatches
                ? t("Matches this app")
                : t("Incompatible with this app")}
            </dd>
          </dl>
        </section>
      )}
      {!inspection && (
        <p className="text-xs text-muted-foreground">
          {t(
            "Inspect the current exact package to review its runtime and declared permissions before enable or run.",
          )}
        </p>
      )}
      <p role="status" className="text-xs text-muted-foreground">
        {status === null
          ? t("Refresh user-mode status before enabling or running.")
          : status.reason === "ready"
            ? status.role === "provider-only"
              ? t(
                  "Provider enabled for explicit consumer selection; no direct run.",
                )
              : t(
                  "User-mode execution enabled. Each run requires native approval.",
                )
            : status.reason === "disabled"
              ? t("User-mode execution disabled.")
              : status.reason === "developer-mode-required"
                ? t(
                    "Developer Mode is required for this local-directory package. Revoke remains available.",
                  )
                : status.reason === "incompatible-package"
                  ? t(
                      "Package incompatible with the current app or source lock.",
                    )
                  : status.reason === "unsupported-profile"
                    ? t("Unsupported mixed profile; no user-mode execution.")
                    : t("User-mode Worker unavailable.")}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => onAction("status")}
        >
          {t("Refresh user-mode status")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={
            disabled ||
            !canUse ||
            status === null ||
            status.enabled ||
            status.reason !== "disabled" ||
            status.role === "unsupported-mixed"
          }
          onClick={() => onAction("enable")}
        >
          {t("Enable user-mode")}
        </Button>
        {status &&
          !status.targetPrepared &&
          (status.reason === "ready" || status.reason === "disabled") &&
          (status.role === "pure-transform" ||
            status.role === "typed-consumer" ||
            status.role === "action-only") && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={onPrepare}
            >
              {t("Prepare exact checkout")}
            </Button>
          )}
        {status?.targetPrepared && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={onRevokeTarget}
          >
            {t("Revoke prepared checkout")}
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || status?.enabled !== true}
          onClick={() => onAction("disable")}
        >
          {t("Revoke user-mode")}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={
            disabled || !inspection?.package.appVersionMatches || !runnable
          }
          onClick={() => onAction("run")}
        >
          {t("Run worktree status")}
        </Button>
        {running && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={cancelPending || cancelRequested}
            onClick={onCancel}
          >
            {t("Cancel run")}
          </Button>
        )}
      </div>
      {running && (
        <p role="status" className="text-xs text-muted-foreground">
          {cancelRequested
            ? t(
                "User-mode cancellation requested; waiting for native run settlement.",
              )
            : t("Waiting for native user-mode run…")}
        </p>
      )}
      {result && (
        <section
          aria-label={t("User-mode worktree status result")}
          className="space-y-1 border-t pt-2 text-xs"
        >
          <p className="text-muted-foreground">
            {t("Untrusted plugin summary")}
          </p>
          <p role="status" className="break-words font-medium">
            {result.summary}
          </p>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            <dt>{t("Revision")}</dt>
            <dd className="break-all font-mono">{result.revision}</dd>
            <dt>{t("Generation")}</dt>
            <dd className="break-all font-mono">{result.generation}</dd>
          </dl>
          {result.reviewNoteProposal && (
            <div className="space-y-2 rounded border p-2">
              <p className="text-muted-foreground">
                {t(
                  "The plugin proposed creating a local branch review note. The native confirmation will show the exact text. This creates only an absent note; no overwrite or remote submission.",
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={disabled}
                  onClick={() => onReviewNote("create")}
                >
                  {t("Create proposed review note")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={disabled}
                  onClick={() => onReviewNote("dismiss")}
                >
                  {t("Dismiss review note proposal")}
                </Button>
              </div>
            </div>
          )}
          {noteOutcome && (
            <p role="status" className="text-xs">
              {t(
                noteOutcome === "created"
                  ? "Local branch review note created. Nothing submitted remotely."
                  : noteOutcome === "dismissed"
                    ? "Review note proposal dismissed."
                    : "Review note outcome not confirmed. Check the current local note before trying again.",
              )}
            </p>
          )}
        </section>
      )}
    </section>
  );
}
