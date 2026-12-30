import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/runtime";
import { invoke } from "@/lib/tauri/invoke";

type LocalStatus = { prepared: boolean; expiresInSeconds: number };

// Status is advisory UI only. Never infer or present connection authority
// from a malformed, future, stale or unexpectedly elevated native response.
export function parseLocalCompanionStatus(raw: unknown): LocalStatus | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const fields = [
    "prepared",
    "expiresInSeconds",
    "providerAccountVerified",
    "connectionAuthorized",
    "productionAuthority",
  ];
  if (
    Object.keys(raw).length !== fields.length ||
    !fields.every((key) => Object.hasOwn(raw, key))
  )
    return null;
  const status = raw as Record<string, unknown>;
  const ttl = status.expiresInSeconds;
  if (
    typeof status.prepared !== "boolean" ||
    typeof ttl !== "number" ||
    !Number.isInteger(ttl) ||
    ttl < 0 ||
    ttl > 600 ||
    (status.prepared ? ttl === 0 : ttl !== 0) ||
    status.providerAccountVerified !== false ||
    status.connectionAuthorized !== false ||
    status.productionAuthority !== false
  )
    return null;
  return { prepared: status.prepared, expiresInSeconds: ttl };
}

type Action = "prepare" | "status" | "revoke";
// Literal, exhaustive no-input dispatch makes the actual native command
// allowlist visible to the existing IPC surface guard. No arbitrary command
// name is accepted; all authority remains in the preview-only native host.
function invokeAction(action: Action): Promise<unknown> {
  switch (action) {
    case "prepare":
      return invoke<unknown>("preview_prepare_companion_context");
    case "status":
      return invoke<unknown>("preview_companion_context_status");
    case "revoke":
      return invoke<unknown>("preview_revoke_companion_context");
  }
}

export function LocalCompanionContextPanel() {
  const t = useT();
  const [status, setStatus] = useState<LocalStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef({ generation: 0, busy: false });
  const run = useCallback(async (action: Action) => {
    if (request.current.busy) return;
    request.current.busy = true;
    const generation = ++request.current.generation;
    setBusy(true);
    // A pending operation or failed refresh must never present a previous
    // prepared result as current. The host remains authoritative.
    setStatus(null);
    try {
      const result = await invokeAction(action);
      if (request.current.generation !== generation) return;
      setStatus(parseLocalCompanionStatus(result));
    } catch {
      if (request.current.generation === generation) setStatus(null);
    } finally {
      if (request.current.generation === generation) {
        request.current.busy = false;
        setBusy(false);
      }
    }
  }, []);
  useEffect(() => {
    void run("status");
    const refresh = () => {
      if (document.visibilityState === "visible") void run("status");
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      request.current.generation++;
      request.current.busy = false;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [run]);
  useEffect(() => {
    if (!status?.prepared) return;
    const timer = window.setTimeout(
      () => setStatus(null),
      status.expiresInSeconds * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [status]);
  return (
    <section
      aria-label={t("Local companion context")}
      className="space-y-3 rounded-xl border bg-card p-4"
    >
      <div className="space-y-1">
        <h2 className="text-sm font-semibold">
          {t("Local companion context")}
        </h2>
        <p className="text-xs text-muted-foreground">
          {t(
            "Choose a checkout in the native folder picker and confirm the exact local account and revision. This prepares local context only.",
          )}
        </p>
        <p className="text-xs font-medium" role="status">
          {busy
            ? t("Checking native context…")
            : status?.prepared
              ? t("Local checkout prepared")
              : status
                ? t("No local checkout prepared")
                : t("Local context status unavailable")}
        </p>
        <p className="text-xs text-muted-foreground">
          {t(
            "Connection unavailable. Provider account is not verified; no process or data access is authorized.",
          )}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || status?.prepared !== false}
          onClick={() => void run("prepare")}
        >
          {t("Prepare local context")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void run("revoke")}
        >
          {t("Revoke local context")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void run("status")}
        >
          {t("Refresh")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          "The prepared selection expires after 10 minutes or when the main window closes. Refresh checks the current checkout.",
        )}
      </p>
    </section>
  );
}
