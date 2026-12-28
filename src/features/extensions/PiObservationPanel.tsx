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
type ObservationProvider = "pi" | "opencode";
function invokeAction(
  provider: ObservationProvider,
  action: Action,
): Promise<unknown> {
  if (provider === "opencode") {
    switch (action) {
      case "observe":
        return invoke<unknown>("preview_observe_opencode_executable");
      case "status":
        return invoke<unknown>("preview_opencode_executable_status");
      case "revoke":
        return invoke<unknown>("preview_revoke_opencode_executable");
    }
  }
  switch (action) {
    case "observe":
      return invoke<unknown>("preview_observe_pi_executable");
    case "status":
      return invoke<unknown>("preview_pi_executable_status");
    case "revoke":
      return invoke<unknown>("preview_revoke_pi_executable");
  }
}

const labels = {
  pi: {
    checking: "Checking Pi observation…",
    unavailable: "Pi observation unavailable",
    observed: "Candidate executable observed",
    empty: "No candidate executable observed",
    prepare: "Prepare local context, then refresh Pi observation",
    help: "Observe a candidate in the native picker only. This does not verify Pi, connect a provider, or authorize execution.",
    select: "Select executable",
    revoke: "Revoke Pi observation",
    refresh: "Refresh Pi observation",
  },
  opencode: {
    checking: "Checking OpenCode observation…",
    unavailable: "OpenCode observation unavailable",
    observed: "OpenCode candidate executable observed",
    empty: "No OpenCode candidate executable observed",
    prepare: "Prepare local context, then refresh OpenCode observation",
    help: "Observe an OpenCode candidate in the native picker only. This does not verify OpenCode, connect a provider, authorize execution, or change the existing Core adapter.",
    select: "Select OpenCode executable",
    revoke: "Revoke OpenCode observation",
    refresh: "Refresh OpenCode observation",
  },
} as const;

function ObservationPanel({ provider }: { provider: ObservationProvider }) {
  const label = labels[provider];
  const t = useT();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const request = useRef({ generation: 0, busy: false });
  const run = useCallback(
    async (action: Action) => {
      if (request.current.busy) return;
      request.current.busy = true;
      const generation = ++request.current.generation;
      setBusy(true);
      setStatus(null);
      try {
        const result = await invokeAction(provider, action);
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
    },
    [provider],
  );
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
          ? t(label.checking)
          : !status
            ? t(label.unavailable)
            : status.observed
              ? t(label.observed)
              : status.contextPrepared
                ? t(label.empty)
                : t(label.prepare)}
      </p>
      <p className="text-xs text-muted-foreground">{t(label.help)}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || !status?.contextPrepared || status.observed}
          onClick={() => void run("observe")}
        >
          {t(label.select)}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => void run("revoke")}
        >
          {t(label.revoke)}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => void run("status")}
        >
          {t(label.refresh)}
        </Button>
      </div>
    </div>
  );
}

export function PiObservationPanel() {
  return <ObservationPanel provider="pi" />;
}
export function OpenCodeObservationPanel() {
  return <ObservationPanel provider="opencode" />;
}
