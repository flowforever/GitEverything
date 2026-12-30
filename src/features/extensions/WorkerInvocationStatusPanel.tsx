import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/runtime";
import { invoke } from "@/lib/tauri/invoke";
import {
  decodeWorkerInvocationAvailability,
  type WorkerInvocationAvailability,
} from "../../../packages/plugin-sdk/worker-invocation.mjs";

export function WorkerInvocationStatusPanel() {
  const t = useT();
  const [status, setStatus] = useState<WorkerInvocationAvailability>();
  const [state, setState] = useState<"idle" | "busy" | "failed" | "reported">(
    "idle",
  );
  const generation = useRef(0);
  const busy = useRef(false);
  useEffect(
    () => () => {
      generation.current++;
      busy.current = false;
    },
    [],
  );
  async function check() {
    if (busy.current) return;
    busy.current = true;
    const request = ++generation.current;
    setStatus(undefined);
    setState("busy");
    try {
      const raw = await invoke<unknown>(
        "preview_worker_invocation_availability",
      );
      if (generation.current !== request) return;
      const result = decodeWorkerInvocationAvailability(raw);
      setStatus(result);
      setState(result ? "reported" : "failed");
    } catch {
      if (generation.current === request) setState("failed");
    } finally {
      if (generation.current === request) busy.current = false;
    }
  }
  return (
    <section
      aria-label={t("Isolated Worker runtime")}
      className="space-y-2 rounded-xl border bg-card p-4"
    >
      <h2 className="text-sm font-semibold">{t("Isolated Worker runtime")}</h2>
      <p className="text-xs text-muted-foreground">
        {t(
          "Check native executable plugin support. This does not start a Worker or grant permissions.",
        )}
      </p>
      <Button
        size="sm"
        variant="outline"
        disabled={state === "busy"}
        onClick={() => void check()}
      >
        {t("Check Worker runtime")}
      </Button>
      <p role="status" className="text-xs font-medium">
        {state === "busy"
          ? t("Checking Worker runtime…")
          : state === "failed"
            ? t("Worker runtime status unavailable")
            : state === "reported"
              ? t("Worker execution unavailable")
              : t("Worker runtime not checked")}
      </p>
      {status && (
        <ul className="list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
          <li>{t("Signed installed deployment unavailable")}</li>
          <li>{t("Independent native owner issuer unavailable")}</li>
          <li>{t("Installed executable plugin unavailable")}</li>
          <li>{t("OS confinement unavailable")}</li>
          <li>{t("Hard resource limits unavailable")}</li>
          <li>{t("Verified output publication unavailable")}</li>
        </ul>
      )}
    </section>
  );
}
