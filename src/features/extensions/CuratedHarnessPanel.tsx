import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/runtime";

// Only currently representable native statuses are accepted. An unknown
// host revision, duplicate row, extra field, cached failure or apparent
// grant does not upgrade the renderer to an execution authority.
export function curatedOpenCodeStatus(raw: unknown) {
  if (!Array.isArray(raw) || raw.length !== 1) return null;
  const row: unknown = raw[0];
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
    Object.keys(row).length !== fields.length ||
    !fields.every((key) => Object.hasOwn(row, key))
  )
    return null;
  const status = row as Record<string, unknown>;
  if (
    status.id !== "giteverything.opencode" ||
    status.provider !== "opencode" ||
    status.source !== "host-catalog" ||
    status.existingIntegration !== "unchanged" ||
    status.grant !== "unavailable" ||
    status.executionAuthorized !== false ||
    (status.readiness !== "native-selection-unavailable" &&
      status.readiness !== "signed-profile-unverified")
  )
    return null;
  // A constant presentation-only result, not the raw transport object.
  return { readiness: status.readiness } as const;
}

export function CuratedHarnessPanel({
  status,
  onOpenAiSettings,
}: {
  status: unknown;
  onOpenAiSettings?: () => void;
}) {
  const t = useT();
  const opencode = curatedOpenCodeStatus(status);
  return (
    <section
      aria-label={t("Host-managed Harness integrations")}
      className="space-y-2 rounded-xl border bg-card p-4"
    >
      <h2 className="text-sm font-semibold">
        {t("Host-managed Harness integrations")}
      </h2>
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
    </section>
  );
}
