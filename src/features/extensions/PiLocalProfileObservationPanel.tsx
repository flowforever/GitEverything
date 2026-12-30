import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/runtime";
import { invoke } from "@/lib/tauri/invoke";

type Status = {
  platformSupported: boolean;
  contextPrepared: boolean;
  observed: boolean;
  expiresInSeconds: number;
  declaredProviderVersion: "1.12.0" | null;
  executionAuthorized: false;
  providerVerified: false;
  sandboxVerified: false;
};
const fields = [
  "platformSupported",
  "contextPrepared",
  "observed",
  "expiresInSeconds",
  "declaredProviderVersion",
  "executionAuthorized",
  "providerVerified",
  "sandboxVerified",
] as const;
export function parsePiLocalProfileStatus(raw: unknown): Status | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    return null;
  const value = raw as Record<string, unknown>;
  if (
    Object.keys(value).length !== fields.length ||
    !fields.every((key) => Object.hasOwn(value, key)) ||
    typeof value.platformSupported !== "boolean" ||
    typeof value.contextPrepared !== "boolean" ||
    typeof value.observed !== "boolean" ||
    typeof value.expiresInSeconds !== "number" ||
    !Number.isSafeInteger(value.expiresInSeconds) ||
    value.expiresInSeconds < 0 ||
    value.expiresInSeconds > 600 ||
    value.executionAuthorized !== false ||
    value.providerVerified !== false ||
    value.sandboxVerified !== false
  )
    return null;
  if (!value.platformSupported && value.contextPrepared) return null;
  if (value.observed) {
    if (
      !value.platformSupported ||
      !value.contextPrepared ||
      value.declaredProviderVersion !== "1.12.0" ||
      value.expiresInSeconds === 0
    )
      return null;
  } else if (
    value.declaredProviderVersion !== null ||
    value.expiresInSeconds !== 0
  )
    return null;
  return {
    platformSupported: value.platformSupported,
    contextPrepared: value.contextPrepared,
    observed: value.observed,
    expiresInSeconds: value.expiresInSeconds,
    declaredProviderVersion: value.observed ? "1.12.0" : null,
    executionAuthorized: false,
    providerVerified: false,
    sandboxVerified: false,
  };
}
type Action = "observe" | "status" | "revoke";
function request(action: Action) {
  // Native picker owns the candidate. There is deliberately no renderer
  // path, hash, provider credential, session ID or launch argument.
  if (action === "observe")
    return invoke<unknown>("preview_observe_pi_local_profile");
  if (action === "revoke")
    return invoke<unknown>("preview_revoke_pi_local_profile");
  return invoke<unknown>("preview_pi_local_profile_status");
}
export function PiLocalProfileObservationPanel() {
  const t = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const generation = useRef({ id: 0, busy: false });
  const run = useCallback(async (action: Action) => {
    if (generation.current.busy) return;
    generation.current.busy = true;
    const id = ++generation.current.id;
    setBusy(true);
    setStatus(null);
    try {
      const raw = await request(action);
      if (generation.current.id === id)
        setStatus(parsePiLocalProfileStatus(raw));
    } catch {
      if (generation.current.id === id) setStatus(null);
    } finally {
      if (generation.current.id === id) {
        generation.current.busy = false;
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
      generation.current.id++;
      generation.current.busy = false;
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [run]);
  useEffect(() => {
    if (!status?.observed) return;
    const timer = window.setTimeout(
      () => setStatus(null),
      status.expiresInSeconds * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [status]);
  return (
    <div
      className="space-y-2 rounded-lg border p-3"
      aria-label={t("Local Pi developer profile")}
    >
      <h4 className="text-xs font-medium">{t("Local Pi developer profile")}</h4>
      <p className="text-xs font-medium" role="status">
        {busy
          ? t("Checking local profile…")
          : !status
            ? t("Local profile observation unavailable")
            : !status.platformSupported
              ? t(
                  "Private local profile observation is unavailable on this platform.",
                )
              : status.observed
                ? t("Pinned local profile observed (metadata only)")
                : status.contextPrepared
                  ? t("No local profile observed")
                  : t("Prepare local context before selecting a profile.")}
      </p>
      <p className="text-xs text-muted-foreground">
        {t(
          "Select a private profile folder through the native picker. This checks declared file identities only; no provider, sandbox or execution authority is verified.",
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={
            busy ||
            !status?.platformSupported ||
            !status.contextPrepared ||
            status.observed
          }
          onClick={() => void run("observe")}
        >
          {t("Select local profile")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy || !status?.observed}
          onClick={() => void run("revoke")}
        >
          {t("Revoke local profile observation")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void run("status")}
        >
          {t("Refresh local profile")}
        </Button>
      </div>
    </div>
  );
}
