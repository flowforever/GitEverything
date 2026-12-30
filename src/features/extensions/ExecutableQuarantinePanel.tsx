import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  decodeExecutablePackageInspection,
  type DisabledExecutableExact as Exact,
  type ExecutablePackageInspection,
  sameDisabledExecutable,
} from "@/lib/extensions/executable-quarantine-inspection";
import { invoke } from "@/lib/tauri/invoke";

function DeclaredList({ values }: { values: readonly string[] }) {
  return <span>{values.length ? values.join(", ") : "None"}</span>;
}

function PackageInspectionDetails({
  report,
}: {
  report: ExecutablePackageInspection;
}) {
  const p = report.package;
  return (
    <section
      aria-label="Verified disabled package details"
      className="space-y-2 rounded-lg border bg-background p-3 text-xs"
    >
      <div>
        <p className="text-sm font-medium">
          {report.exact.identity.id} @ {report.exact.identity.version}
        </p>
        <p className="text-muted-foreground">
          Immutable package material verified. Component header only; runtime
          types and publisher trust are not verified. Package stays disabled.
        </p>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt>Source</dt>
        <dd>{p.sourceKind}</dd>
        <dt>Runtime</dt>
        <dd>
          {p.runtimeKind} · ABI {p.abi}
        </dd>
        <dt>Plugin API</dt>
        <dd>
          {p.pluginApiVersion} · manifest schema {p.schemaVersion}
        </dd>
        <dt>World</dt>
        <dd className="break-all">{p.world}</dd>
        <dt>Component</dt>
        <dd>
          {p.componentEntry} · {p.componentBytes.toLocaleString()} bytes
        </dd>
        <dt>Component SHA-256</dt>
        <dd className="break-all font-mono">{p.componentSha256}</dd>
        <dt>Manifest SHA-256</dt>
        <dd className="break-all font-mono">{p.manifestSha256}</dd>
        <dt>Declared imports</dt>
        <dd>
          <DeclaredList values={p.declaredImports} />
        </dd>
        <dt>Declared exports</dt>
        <dd>
          <DeclaredList values={p.declaredExports} />
        </dd>
        <dt>Declared permissions</dt>
        <dd>
          <DeclaredList values={p.declaredPermissions} />
        </dd>
        <dt>Activation events</dt>
        <dd>
          <DeclaredList values={p.declaredActivationEvents} />
        </dd>
        <dt>App/version lock</dt>
        <dd>
          {p.appVersionMatches
            ? "Matches this app"
            : "Different app version; stays disabled"}
        </dd>
      </dl>
    </section>
  );
}

export function ExecutableQuarantinePanel() {
  const [rows, setRows] = useState<Exact[]>([]);
  const [source, setSource] = useState("");
  const [replace, setReplace] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [activation, setActivation] = useState<string>("");
  const [inspection, setInspection] =
    useState<ExecutablePackageInspection | null>(null);
  const pending = useRef(false);
  const generation = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
      pending.current = false;
    },
    [],
  );

  async function run(action: () => Promise<Exact[]>) {
    if (pending.current) return;
    pending.current = true;
    const request = ++generation.current;
    setInspection(null);
    setBusy(true);
    setError(false);
    setActivation("");
    try {
      const next = await action();
      if (generation.current !== request) return;
      if (
        !Array.isArray(next) ||
        next.some((row) => row.identity.enabled !== false)
      )
        throw new Error("Invalid disabled package response");
      setRows(next);
      setReplace("");
    } catch {
      if (generation.current === request) setError(true);
    } finally {
      if (generation.current === request) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function requestEnable(identity: Exact) {
    if (pending.current) return;
    pending.current = true;
    const request = ++generation.current;
    setInspection(null);
    setBusy(true);
    setError(false);
    setActivation("");
    try {
      const status = await invoke<{ enabled: false; kind: string }>(
        "executable_quarantine_request_enable",
        { identity },
      );
      if (generation.current !== request) return;
      if (status.enabled !== false || status.kind !== "unavailable")
        throw new Error("Invalid activation status");
      setActivation(
        "Activation unavailable: verified publisher, owner issuer, signed Worker deployment, confinement and output authority are required. No permission was remembered.",
      );
    } catch {
      if (generation.current === request) setError(true);
    } finally {
      if (generation.current === request) {
        pending.current = false;
        setBusy(false);
      }
    }
  }
  async function inspect(identity: Exact) {
    if (pending.current) return;
    pending.current = true;
    const request = ++generation.current;
    setBusy(true);
    setError(false);
    setActivation("");
    setInspection(null);
    try {
      const raw = await invoke<unknown>("executable_quarantine_inspect", {
        identity,
      });
      if (generation.current !== request) return;
      const report = decodeExecutablePackageInspection(raw, identity);
      if (!report) throw new Error("Invalid exact disabled package inspection");
      setInspection(report);
    } catch {
      if (generation.current === request) setError(true);
    } finally {
      if (generation.current === request) {
        pending.current = false;
        setBusy(false);
      }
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
                  onClick={() => void inspect(row)}
                >
                  Inspect package
                </Button>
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
                {inspection &&
                  sameDisabledExecutable(inspection.exact, row) && (
                    <div className="basis-full">
                      <PackageInspectionDetails report={inspection} />
                    </div>
                  )}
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
