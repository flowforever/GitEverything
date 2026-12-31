import { Button } from "@/components/ui/button";
import { curatedLocalHarnessLifecycleStatus } from "@/lib/extensions/agent-harness-provider-mapping";
import { useT } from "@/lib/i18n/runtime";
import { PiLocalProfileObservationPanel } from "./PiLocalProfileObservationPanel";
import {
  OpenCodeObservationPanel,
  PiObservationPanel,
} from "./PiObservationPanel";

// Only currently representable native statuses are accepted. An unknown
// host revision, duplicate row, extra field, cached failure or apparent
// grant does not upgrade the renderer to an execution authority.
function parseStatus(row: unknown, provider: "opencode" | "pi") {
  if (row === null || typeof row !== "object" || Array.isArray(row))
    return null;
  const fields = [
    "id",
    "provider",
    "source",
    "existingIntegration",
    "readiness",
    "grant",
    "executionAuthorized",
  ];
  if (
    (Object.keys(row).length !== fields.length &&
      Object.keys(row).length !== fields.length + 1) ||
    !fields.every((key) => Object.hasOwn(row, key))
  )
    return null;
  const status = row as Record<string, unknown>;
  const nativeSession = status.nativeSession;
  // Existing Preview hosts have the seven-field status. A new host may
  // add only this exact closed lifecycle status, never an active grant.
  if (Object.keys(row).length === fields.length + 1) {
    if (
      !Object.hasOwn(status, "nativeSession") ||
      nativeSession === null ||
      typeof nativeSession !== "object" ||
      Array.isArray(nativeSession)
    )
      return null;
    const value = nativeSession as Record<string, unknown>;
    if (
      Object.keys(value).length !== 6 ||
      value.state !== "native-authority-unavailable" ||
      !["attach", "send", "cancel", "resume", "stream"].every(
        (key) => Object.hasOwn(value, key) && value[key] === false,
      )
    )
      return null;
  }
  if (
    status.id !== `giteverything.${provider}` ||
    status.provider !== provider ||
    status.source !== "host-catalog" ||
    status.existingIntegration !==
      (provider === "opencode" ? "unchanged" : "not-integrated") ||
    status.grant !== "unavailable" ||
    status.executionAuthorized !== false ||
    (status.readiness !== "native-selection-unavailable" &&
      status.readiness !== "signed-profile-unverified")
  )
    return null;
  // A constant presentation-only result, not the raw transport object.
  return {
    readiness: status.readiness,
    ...(nativeSession === undefined
      ? {}
      : { nativeSessionUnavailable: true as const }),
  } as const;
}

// Older preview hosts returned one OpenCode row. Accept only that exact
// legacy shape or the new complete ordered two-provider roster. A fake Pi
// row, reversed, duplicate or extra entry invalidates the whole receipt.
export function curatedHarnessStatus(raw: unknown) {
  if (!Array.isArray(raw) || (raw.length !== 1 && raw.length !== 2))
    return null;
  const opencode = parseStatus(raw[0], "opencode");
  if (!opencode) return null;
  if (raw.length === 1) return { opencode, pi: null };
  const pi = parseStatus(raw[1], "pi");
  return pi ? { opencode, pi } : null;
}

// Presentation only: source policy never upgrades the exact native closed receipt.
// Existing or malformed host receipts must not reveal invented session state.
export function curatedClosedSessionPresentation(
  raw: unknown,
  provider: "opencode" | "pi",
) {
  const status = curatedHarnessStatus(raw)?.[provider];
  if (!status?.nativeSessionUnavailable) return null;
  const policy = curatedLocalHarnessLifecycleStatus(provider);
  if (
    policy.productionAttachAvailable !== false ||
    policy.productionLaunchAvailable !== false ||
    policy.developerExecutionAuthorized !== false
  )
    return null;
  return Object.freeze({
    operations: ["Attach", "Send", "Cancel", "Stream", "Resume"] as const,
    localDeveloperLaunch: policy.localDeveloperLaunch,
  });
}

function ClosedNativeSessionDetails({
  raw,
  provider,
}: {
  raw: unknown;
  provider: "opencode" | "pi";
}) {
  const t = useT();
  const state = curatedClosedSessionPresentation(raw, provider);
  if (!state) return null;
  return (
    <div className="space-y-1 text-xs text-muted-foreground">
      <p>
        {t(
          "Native account, signed provider profile and authenticated bounded peer are required before session operations can be enabled.",
        )}
      </p>
      <p>
        {t("Native session operations unavailable")}:{" "}
        {state.operations.join(" · ")}
      </p>
      <p>
        {state.localDeveloperLaunch ===
        "fixed-recipe-awaiting-independent-native-launch-authority"
          ? t(
              "Local Pi launch awaits independent native launch authority; unavailable.",
            )
          : t(
              "External OpenCode is attach-only; verified isolated startup is unavailable.",
            )}
      </p>
    </div>
  );
}

export function CuratedHarnessPanel({
  status,
  onOpenAiSettings,
  previewObservation = false,
  localDeveloperProfile = false,
}: {
  status: unknown;
  onOpenAiSettings?: () => void;
  previewObservation?: boolean;
  localDeveloperProfile?: boolean;
}) {
  const t = useT();
  const catalog = curatedHarnessStatus(status);
  const opencode = catalog?.opencode;
  const pi = catalog?.pi;
  return (
    <section
      aria-label={t("Host-managed Harness integrations")}
      className="space-y-2 rounded-xl border bg-card p-4"
    >
      <h2 className="text-sm font-semibold">
        {t("Host-managed Harness integrations")}
      </h2>
      <p className="text-xs text-muted-foreground">
        {t(
          "This is the protected Host catalog. User-local adapters, when available, use a separate native approval and do not activate this catalog.",
        )}
      </p>
      <div className="flex flex-wrap items-start justify-between gap-3 border-t pt-3">
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium">
              {t("OpenCode (Core adapter)")}
            </h3>
            {opencode && (
              <span className="rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">
                {t("Host catalog")}
              </span>
            )}
          </div>
          <p className="text-xs font-medium">
            {t("Plugin activation unavailable")}
          </p>
          <p className="text-xs text-muted-foreground">
            {opencode
              ? opencode.readiness === "native-selection-unavailable"
                ? t(
                    "The signed, version-pinned adapter and native selection authority are not available.",
                  )
                : t(
                    "The signed, version-pinned adapter and exact native execution grant are not verified.",
                  )
              : t("Activation status unavailable.")}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(
              "Installing or enabling declarative extensions does not grant Harness execution.",
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(
              "Existing OpenCode integration remains available from AI settings when configured.",
            )}
          </p>
          <ClosedNativeSessionDetails raw={status} provider="opencode" />
          {previewObservation && opencode && <OpenCodeObservationPanel />}
        </div>
        {onOpenAiSettings && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => onOpenAiSettings()}
          >
            {t("Open AI settings")}
          </Button>
        )}
      </div>
      {pi && (
        <div className="space-y-2 border-t pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-medium">
              {t("Pi Agent (adapter preview)")}
            </h3>
            <span className="rounded-md border px-1.5 py-0.5 text-xs text-muted-foreground">
              {t("Host catalog")}
            </span>
          </div>
          <p className="text-xs font-medium">
            {t("Pi Agent activation unavailable")}
          </p>
          <p className="text-xs text-muted-foreground">
            {pi.readiness === "native-selection-unavailable"
              ? t(
                  "The signed, version-pinned adapter and native selection authority are not available.",
                )
              : t(
                  "The signed, version-pinned adapter and exact native execution grant are not verified.",
                )}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(
              "Pi Agent has no built-in execution route. Preparing a local context does not connect a provider or authorize a run.",
            )}
          </p>
          <ClosedNativeSessionDetails raw={status} provider="pi" />
          {previewObservation && <PiObservationPanel />}
          {previewObservation && localDeveloperProfile && (
            <PiLocalProfileObservationPanel />
          )}
        </div>
      )}
    </section>
  );
}
