import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { invoke } from "@/lib/tauri/invoke";

type Exact = {
  identity: {
    id: string;
    publisher: string;
    version: string;
    packageSha256: string;
    sourceLockSha256: string;
    originSha256: string;
    appSourceVersion: string;
    appBundleVersion: string;
    enabled: false;
  };
  incarnation: string;
  epoch: string;
};

export function ExecutableQuarantinePanel() {
  const [rows, setRows] = useState<Exact[]>([]);
  const [source, setSource] = useState("");
  const [replace, setReplace] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [activation, setActivation] = useState<string>("");
  const pending = useRef(false);

  async function run(action: () => Promise<Exact[]>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(false);
    setActivation("");
    try {
      const next = await action();
      if (
        !Array.isArray(next) ||
        next.some((row) => row.identity.enabled !== false)
      )
        throw new Error("Invalid disabled package response");
      setRows(next);
      setReplace("");
    } catch {
      setError(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function requestEnable(identity: Exact) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(false);
    setActivation("");
    try {
      const status = await invoke<{ enabled: false; kind: string }>(
        "executable_quarantine_request_enable",
        { identity },
      );
      if (status.enabled !== false || status.kind !== "unavailable")
        throw new Error("Invalid activation status");
      setActivation(
        "Activation unavailable: verified publisher, owner issuer, signed Worker deployment, confinement and output authority are required. No permission was remembered.",
      );
    } catch {
      setError(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const previous = rows.find((row) => row.incarnation === replace);
  function install(remote: boolean) {
    void run(() =>
      invoke<Exact[]>("executable_quarantine_install", {
        source: remote ? source.trim() : null,
        replace: previous ?? null,
      }),
    );
  }
  return (
    <section
      aria-label="Executable plugins"
      className="space-y-2 rounded-xl border bg-card p-4"
    >
      <h2 className="text-sm font-semibold">Executable plugins</h2>
      <p className="text-xs text-muted-foreground">
        Install immutable WASM packages from GitHub, npm, or a local directory
        in Developer Mode. Packages stay disabled; native confirmation is not
        publisher trust or execution permission.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            void run(() => invoke<Exact[]>("executable_quarantine_list"))
          }
        >
          Refresh installed packages
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => install(false)}
        >
          Choose local directory
        </Button>
      </div>
      <div className="flex gap-2">
        <Input
          aria-label="Public executable package source"
          placeholder="GitHub URL or npm:name@version"
          value={source}
          disabled={busy}
          onChange={(event) => setSource(event.target.value)}
        />
        <Button
          size="sm"
          disabled={busy || !source.trim()}
          onClick={() => install(true)}
        >
          Acquire
        </Button>
      </div>
      {rows.length > 0 && (
        <div className="space-y-1">
          <label className="text-xs">
            Install or upgrade
            <select
              aria-label="Upgrade exact disabled package"
              disabled={busy}
              value={replace}
              onChange={(event) => setReplace(event.target.value)}
              className="ml-2 rounded border bg-background p-1"
            >
              <option value="">Install new package</option>
              {rows.map((row) => (
                <option key={row.incarnation} value={row.incarnation}>
                  {row.identity.id} @ {row.identity.version}
                </option>
              ))}
            </select>
          </label>
          <ul className="space-y-2">
            {rows.map((row) => (
              <li
                key={row.incarnation}
                className="flex flex-wrap items-center justify-between gap-2 border-t pt-2"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {row.identity.id} @ {row.identity.version}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Disabled · Worker authority unavailable
                  </p>
                  <p className="break-all font-mono text-xs text-muted-foreground">
                    {row.identity.packageSha256}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => void requestEnable(row)}
                >
                  Request enable
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void run(() =>
                      invoke<Exact[]>("executable_quarantine_revoke", {
                        identity: row,
                      }),
                    )
                  }
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {activation && (
        <p role="status" className="text-xs text-muted-foreground">
          {activation}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          Operation cancelled or unavailable. Refresh before retrying; no
          package was enabled.
        </p>
      )}
      {busy && (
        <p role="status" className="text-xs text-muted-foreground">
          Waiting for native package operation…
        </p>
      )}
    </section>
  );
}
