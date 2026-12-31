import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/runtime";
import { invoke } from "@/lib/tauri/invoke";

type SidecarResult = Readonly<{
  revision: string;
  generation: string;
  summary: "clean" | "dirty" | "conflicted";
  osContainment: true;
  protectedMode: false;
}>;

/** A native, fixed-reference receipt is presentation, never an execution grant. */
export function decodeUserLocalSidecarResult(
  raw: unknown,
): SidecarResult | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    return null;
  const value = raw as Record<string, unknown>;
  const keys = [
    "revision",
    "generation",
    "summary",
    "osContainment",
    "protectedMode",
  ];
  if (
    Object.keys(value).length !== keys.length ||
    !keys.every((key) => Object.hasOwn(value, key)) ||
    typeof value.revision !== "string" ||
    !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value.revision) ||
    /^0+$/.test(value.revision) ||
    typeof value.generation !== "string" ||
    !/^[1-9][0-9]{0,19}$/.test(value.generation) ||
    BigInt(value.generation) > 18446744073709551615n ||
    !(
      value.summary === "clean" ||
      value.summary === "dirty" ||
      value.summary === "conflicted"
    ) ||
    value.osContainment !== true ||
    value.protectedMode !== false
  )
    return null;
  return {
    revision: value.revision,
    generation: value.generation,
    summary: value.summary,
    osContainment: true,
    protectedMode: false,
  };
}

/** The parent remounts this lane on every native checkout observation change.
 * No executable path, command, provider credentials or guest input enters it. */
export function UserLocalSidecarPanel({
  prepared,
  blocked,
}: {
  prepared: boolean;
  blocked: boolean;
}) {
  const t = useT();
  const [available, setAvailable] = useState<boolean | null>(null);
  const [pending, setPending] = useState<"check" | "run" | null>(null);
  const [result, setResult] = useState<SidecarResult | null>(null);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const busy = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current++;
      busy.current = false;
      // The native sidecar retains its own process/cleanup lease after an
      // abandoned IPC. Dropping the renderer is not a cancellation receipt.
    };
  }, []);
  async function perform(action: "check" | "run") {
    if (
      blocked ||
      busy.current ||
      (action === "run" && (!prepared || available !== true))
    )
      return;
    busy.current = true;
    const request = ++generation.current;
    const current = () => mounted.current && generation.current === request;
    setPending(action);
    setError("");
    setResult(null);
    if (action === "check") setAvailable(null);
    try {
      if (action === "check") {
        const raw = await invoke<unknown>("user_local_sidecar_available");
        if (!current()) return;
        if (typeof raw !== "boolean")
          throw Error("Invalid Sidecar availability");
        setAvailable(raw);
      } else {
        const raw = await invoke<unknown>("user_local_sidecar_run");
        if (!current()) return;
        const receipt = decodeUserLocalSidecarResult(raw);
        if (!receipt) throw Error("Invalid Sidecar result");
        setResult(receipt);
      }
    } catch {
      if (current()) {
        setAvailable(null);
        setError(
          "Native Sidecar operation not confirmed. Check availability and the prepared checkout before trying again.",
        );
      }
    } finally {
      if (current()) {
        busy.current = false;
        setPending(null);
      }
    }
  }
  return (
    <section
      aria-label={t("Fixed native Sidecar reference")}
      className="space-y-2 rounded-md border bg-background p-3"
    >
      <h3 className="text-sm font-medium">
        {t("Fixed native Sidecar reference")}
      </h3>
      <p className="text-xs text-muted-foreground">
        {t(
          "Separate first-party read-only Worktree status reference. Native package verification and explicit confirmation are required; no paths, commands, credentials or generic native plugins. Linux syscall confinement after verified startup, not protected mode or protection against a compromised OS account.",
        )}
      </p>
      <p role="status" className="text-xs text-muted-foreground">
        {t(
          available === null
            ? "Native Sidecar availability has not been checked."
            : available
              ? "Fixed native Sidecar reference available; execution still requires a prepared checkout and separate native approval."
              : "Fixed native Sidecar unavailable on this host. Use Rust WASM instead.",
        )}
      </p>
      {!prepared && (
        <p className="text-xs text-muted-foreground">
          {t(
            "Prepare the local Harness checkout above before running this reference.",
          )}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={blocked || pending !== null}
          onClick={() => void perform("check")}
        >
          {t("Check native Sidecar availability")}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={
            blocked || pending !== null || available !== true || !prepared
          }
          onClick={() => void perform("run")}
        >
          {t("Run read-only Worktree Sidecar")}
        </Button>
      </div>
      {pending && (
        <p role="status" className="text-xs">
          {t(
            pending === "check"
              ? "Checking native Sidecar package…"
              : "Waiting for native Sidecar confirmation and result…",
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {t(error)}
        </p>
      )}
      {result && (
        <section
          aria-label={t("Native Sidecar result")}
          className="rounded border p-2 text-xs space-y-1"
        >
          <p className="font-medium">
            {t(
              result.summary === "clean"
                ? "Clean"
                : result.summary === "dirty"
                  ? "Dirty"
                  : "Conflicted",
            )}
          </p>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            <dt>{t("Revision")}</dt>
            <dd className="break-all font-mono">{result.revision}</dd>
            <dt>{t("Generation")}</dt>
            <dd className="break-all font-mono">{result.generation}</dd>
          </dl>
          <p className="text-muted-foreground">
            {t(
              "Native confirmed Linux syscall confinement; protected mode false.",
            )}
          </p>
        </section>
      )}
    </section>
  );
}
