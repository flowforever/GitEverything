import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/runtime";
import { invoke } from "@/lib/tauri/invoke";

type Status = {
  contextPrepared: boolean;
  observed: boolean;
  expiresInSeconds: number;
};

// Deliberately reject every extra field and every claimed execution grant.
export function parsePiObservationStatus(raw: unknown): Status | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const fields = [
    "contextPrepared",
    "observed",
    "expiresInSeconds",
    "signedProfileVerified",
    "providerAccountVerified",
    "connectionAuthorized",
    "executionAuthorized",
    "productionAuthority",
  ];
  if (
    Object.keys(raw).length !== fields.length ||
    !fields.every((key) => Object.hasOwn(raw, key))
  )
    return null;
  const s = raw as Record<string, unknown>;
  const ttl = s.expiresInSeconds;
  if (
    typeof s.contextPrepared !== "boolean" ||
    typeof s.observed !== "boolean" ||
    typeof ttl !== "number" ||
    !Number.isInteger(ttl) ||
    ttl < 0 ||
    ttl > 600 ||
    (s.observed ? !s.contextPrepared || ttl === 0 : ttl !== 0) ||
    fields.slice(3).some((key) => s[key] !== false)
  )
    return null;
  return {
    contextPrepared: s.contextPrepared,
    observed: s.observed,
    expiresInSeconds: ttl,
  };
}

type Action = "observe" | "status" | "revoke";
function invokeAction(action: Action): Promise<unknown> {
  switch (action) {
    case "observe":
      return invoke<unknown>("preview_observe_pi_executable");
    case "status":
      return invoke<unknown>("preview_pi_executable_status");
    case "revoke":
      return invoke<unknown>("preview_revoke_pi_executable");
  }
}

export function PiObservationPanel() {
  const t = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef({ generation: 0, busy: false });
  const run = useCallback(async (action: Action) => {
    if (request.current.busy) return;
    request.current.busy = true;
    const generation = ++request.current.generation;
    setBusy(true);
    setStatus(null);
    try {
      const result = await invokeAction(action);
      if (request.current.generation === generation)
        setStatus(parsePiObservationStatus(result));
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
    if (!status?.observed) return;
    const timer = window.setTimeout(
      () => setStatus(null),
      status.expiresInSeconds * 1000,
    );
    return () => window.clearTimeout(timer);
  }, [status]);
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <p className="text-xs font-medium" role="status">
        {busy
          ? t("Checking Pi observation…")
          : !status
            ? t("Pi observation unavailable")
            : status.observed
              ? t("Candidate executable observed")
              : status.contextPrepared
                ? t("No candidate executable observed")
                : t("Prepare local context, then refresh Pi observation")}
      </p>
      <p className="text-xs text-muted-foreground">
        {t(
          "Observe a candidate in the native picker only. This does not verify Pi, connect a provider, or authorize execution.",
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || !status?.contextPrepared || status.observed}
          onClick={() => void run("observe")}
        >
          {t("Select executable")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void run("revoke")}
        >
          {t("Revoke Pi observation")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void run("status")}
        >
          {t("Refresh Pi observation")}
        </Button>
      </div>
    </div>
  );
}
