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

type CoreRepoMetadata = { revision: string; generation: string };

export function parseCoreRepoMetadata(raw: unknown): CoreRepoMetadata | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const fields = [
    "capability",
    "revision",
    "generation",
    "fileContentAccess",
    "connectionAuthorized",
    "productionAuthority",
  ];
  if (
    Object.keys(raw).length !== fields.length ||
    !fields.every((key) => Object.hasOwn(raw, key))
  )
    return null;
  const value = raw as Record<string, unknown>;
  if (
    value.capability !== "giteverything.repo-context" ||
    typeof value.revision !== "string" ||
    ![40, 64].includes(value.revision.length) ||
    /[^a-f0-9]/.test(value.revision) ||
    typeof value.generation !== "string" ||
    value.generation.length === 0 ||
    value.generation.length > 20 ||
    value.generation.startsWith("0") ||
    /[^0-9]/.test(value.generation) ||
    BigInt(value.generation) > 18446744073709551615n ||
    value.fileContentAccess !== false ||
    value.connectionAuthorized !== false ||
    value.productionAuthority !== false
  )
    return null;
  return { revision: value.revision, generation: value.generation };
}

type Action = "prepare" | "status" | "revoke" | "metadata";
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
    case "metadata":
      return invoke<unknown>("preview_read_core_repo_metadata");
  }
}

export function LocalCompanionContextPanel({
  developerMode = false,
}: {
  developerMode?: boolean;
}) {
  const t = useT();
  const [status, setStatus] = useState<LocalStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [metadata, setMetadata] = useState<CoreRepoMetadata | null>(null);
  const mode = useRef(developerMode);
  mode.current = developerMode;
  const request = useRef({
    generation: 0,
    busy: false,
    action: null as Action | null,
  });
  const run = useCallback(async (action: Action) => {
    if (request.current.busy || (action === "metadata" && !mode.current))
      return;
    request.current.busy = true;
    request.current.action = action;
    const generation = ++request.current.generation;
    setBusy(true);
    // A pending operation or failed refresh must never present a previous
    // prepared result as current. The host remains authoritative.
    setMetadata(null);
    if (action !== "metadata") setStatus(null);
    try {
      const result = await invokeAction(action);
      if (request.current.generation !== generation) return;
      if (action === "metadata") {
        if (!mode.current) return;
        const observed = parseCoreRepoMetadata(result);
        setMetadata(observed);
        if (!observed) setStatus(null);
      } else {
        setStatus(parseLocalCompanionStatus(result));
      }
    } catch {
      if (request.current.generation === generation) setStatus(null);
    } finally {
      if (request.current.generation === generation) {
        request.current.busy = false;
        request.current.action = null;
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
    if (developerMode) return;
    setMetadata(null);
    if (request.current.action === "metadata") {
      request.current.generation++;
      request.current.busy = false;
      request.current.action = null;
      setBusy(false);
      setStatus(null);
    }
  }, [developerMode]);
  useEffect(() => {
    if (!status?.prepared) return;
    const timer = window.setTimeout(() => {
      setStatus(null);
      setMetadata(null);
      if (request.current.action === "metadata") {
        request.current.generation++;
        request.current.busy = false;
        request.current.action = null;
        setBusy(false);
      }
    }, status.expiresInSeconds * 1000);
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
            "Connection unavailable. Provider account is not verified; preparing context alone authorizes no file contents, provider or process access.",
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
        {developerMode && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy || status?.prepared !== true}
            onClick={() => void run("metadata")}
          >
            {t("Read prepared repository metadata")}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void run("status")}
        >
          {t("Refresh")}
        </Button>
      </div>
      {developerMode && metadata && (
        <div className="space-y-1 rounded-lg border p-2" role="status">
          <p className="text-xs font-medium">
            {t("Verified local repository metadata")}
          </p>
          <p className="break-all text-xs text-muted-foreground">
            {t("Revision")}: {metadata.revision}
          </p>
          <p className="text-xs text-muted-foreground">
            {t("Context generation")}: {metadata.generation}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(
              "Metadata only; no file contents, provider or execution access.",
            )}
          </p>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {t(
          "The prepared selection expires after 10 minutes or when the main window closes. Refresh checks the current checkout.",
        )}
      </p>
    </section>
  );
}
