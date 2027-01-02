import {
  FolderSimpleIcon,
  MagnifyingGlassIcon,
  PuzzlePieceIcon,
} from "@phosphor-icons/react";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { UserModeActionSlot } from "@/features/extensions/UserModeActions";
import { isRefactorPreview } from "@/lib/app-display-name";
import { recordDiagnostic } from "@/lib/diagnostics";
import { builtinEntries } from "@/lib/extensions/builtin-contract";
import { useT } from "@/lib/i18n/runtime";
import { useMutation } from "@/lib/started-mutation";
import { errorMessage } from "@/lib/tauri/invoke";
import { decodeThemeResource } from "../../../packages/plugin-api/theme-resource.mjs";
import {
  agentAdapterDescriptor,
  cancelExtensionSource,
  changeExtensions,
  type DeclarativeSnapshotIdentity,
  declarativeSnapshotIdentity,
  type ExtensionAction,
  type ExtensionState,
  type ExtensionSummary,
  extensionKey,
  extensionKind,
  matchesDeclarativeSnapshot,
  previewExtensionDirectory,
  previewExtensionSource,
  retiredHarnessDescriptor,
  validExtensionSource,
  validSourcePreview,
} from "./api";
import { CuratedHarnessPanel } from "./CuratedHarnessPanel";
import { ExecutableQuarantinePanel } from "./ExecutableQuarantinePanel";
import {
  boundInstallPreviewDisposition,
  installPreviewDisposition,
} from "./install-preview";
import { LocalCompanionContextPanel } from "./LocalCompanionContextPanel";
import { useExtensionRegistry } from "./registry";
import { StructuredViewContent } from "./StructuredViewContent";
import { UserLocalHarnessPanel } from "./UserLocalHarnessPanel";
import { UserModeExecutablePanel } from "./UserModeExecutablePanel";
import { WorkerInvocationStatusPanel } from "./WorkerInvocationStatusPanel";

type PickedExtension =
  | {
      kind: "directory";
      path: string;
      manifest: ExtensionSummary;
      replaceIdentity: DeclarativeSnapshotIdentity | null;
    }
  | {
      kind: "remote";
      token: string;
      expiresAt: number;
      manifest: ExtensionSummary;
      replaceIdentity: DeclarativeSnapshotIdentity | null;
    };

function SourceDetails({ plugin }: { plugin: ExtensionSummary }) {
  const t = useT();
  const lock = plugin.sourceLock;
  if (!lock || !validExtensionSource(plugin)) return null;
  const rows = [
    [t("Canonical source"), lock.canonicalURL],
    [t("Publisher (manifest-declared)"), lock.publisher],
    [t("Resolved commit"), lock.resolvedCommit ?? lock.observedTagCommit],
    [t("Release ID"), lock.releaseId],
    [t("Asset ID"), lock.assetId],
    [t("Package name"), lock.packageName],
    [t("Resolved version"), lock.resolvedVersion],
    [t("Content integrity"), lock.integrity],
    [t("Archive SHA-256"), lock.archiveSha256],
    [t("Package SHA-256"), lock.packageDigest],
    [t("Source lock SHA-256"), plugin.lockDigest],
  ];
  return (
    <section
      className="space-y-2 border-t pt-3 text-xs"
      aria-label={t("Source identity")}
    >
      <h4 className="font-semibold">{t("Source identity")}</h4>
      <p className="rounded-md border bg-muted/40 p-2">
        {t("Content integrity verified. Publisher signature is unverified.")}
      </p>
      <dl className="space-y-2">
        {rows.map(
          ([label, value]) =>
            value !== undefined && (
              <div key={label} className="min-w-0">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-all font-mono">{value}</dd>
              </div>
            ),
        )}
      </dl>
    </section>
  );
}
const mutationKey = ["extensions", "mutation"] as const;

function InstallConflict({
  installed,
  sameSnapshot,
  updateAvailable,
}: {
  installed: ExtensionSummary;
  sameSnapshot: boolean;
  updateAvailable: boolean;
}) {
  const t = useT();
  return (
    <section
      aria-label={t("Installed snapshot conflict")}
      className="mb-4 space-y-2 rounded-md border bg-muted/40 p-3 text-xs"
    >
      <h4 className="font-semibold">
        {sameSnapshot
          ? t("This snapshot is already installed.")
          : updateAvailable
            ? t("A newer version can be installed.")
            : t("An extension with this ID is already installed.")}
      </h4>
      <p className="text-muted-foreground">
        {sameSnapshot
          ? t("View the installed extension to manage its enabled state.")
          : updateAvailable
            ? t(
                "Update replaces only the exact installed snapshot, disables it and requires new approval before enabling. Source code and settings are not changed.",
              )
            : t(
                "The installed snapshot will not be replaced. Review it and uninstall explicitly before reinstalling.",
              )}
      </p>
      <dl className="space-y-1">
        <div>
          <dt className="text-muted-foreground">{t("Installed version")}</dt>
          <dd className="break-all font-mono">{installed.version}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("Installed source")}</dt>
          <dd className="break-all">
            {installed.source === "local-directory"
              ? t("Local directory")
              : installed.source === "npm"
                ? t("npm")
                : installed.source === "github-asset"
                  ? t("GitHub release asset")
                  : t("GitHub repository directory")}
            {installed.sourceLock && validExtensionSource(installed) && (
              <code className="mt-1 block break-all">
                {installed.sourceLock.canonicalURL}
              </code>
            )}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {t("Installed package SHA-256")}
          </dt>
          <dd className="break-all font-mono">{installed.digest}</dd>
        </div>
        {installed.lockDigest && validExtensionSource(installed) && (
          <div>
            <dt className="text-muted-foreground">
              {t("Installed source lock SHA-256")}
            </dt>
            <dd className="break-all font-mono">{installed.lockDigest}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}

function HarnessDescriptorDetails({ plugin }: { plugin: ExtensionSummary }) {
  const t = useT();
  const adapter = agentAdapterDescriptor(plugin);
  if (retiredHarnessDescriptor(plugin) && validExtensionSource(plugin)) {
    return (
      <div className="min-w-0 space-y-3">
        <div>
          <h3 className="break-words text-sm font-semibold">
            {plugin.displayName}
          </h3>
          <p className="break-all text-xs text-muted-foreground">
            {plugin.publisher} · {plugin.version} · {plugin.id}
          </p>
        </div>
        <p role="status" className="text-xs font-medium">
          {t("Retired Harness descriptor · removal only")}
        </p>
        <p className="text-xs text-muted-foreground">
          {t(
            "This legacy descriptor is no longer supported. It cannot be installed, paired or activated.",
          )}
        </p>
        <dl className="text-xs">
          <dt className="text-muted-foreground">{t("Package SHA-256")}</dt>
          <dd className="break-all font-mono">{plugin.digest}</dd>
        </dl>
        <SourceDetails plugin={plugin} />
      </div>
    );
  }
  if (!adapter || !validExtensionSource(plugin))
    return <p role="alert">{t("Harness descriptor status unavailable.")}</p>;
  return (
    <div className="min-w-0 space-y-3">
      <div>
        <h3 className="break-words text-sm font-semibold">
          {plugin.displayName}
        </h3>
        <p className="break-all text-xs text-muted-foreground">
          {plugin.publisher} · {plugin.version} · {plugin.id}
        </p>
      </div>
      <p className="text-xs font-medium">
        {t("Not paired · activation unavailable")}
      </p>
      <p className="text-xs text-muted-foreground">
        {t(
          "This descriptor declares capabilities only. It cannot start a process, connect to a companion, send context or grant execution.",
        )}
      </p>
      {plugin.descriptorConflict === true && (
        <p role="alert" className="text-xs text-destructive">
          {t(
            "An existing extension has the same ID. This descriptor is isolated and cannot be activated.",
          )}
        </p>
      )}
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <dt className="text-muted-foreground">{t("Harness provider")}</dt>
          <dd>{adapter.provider}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {t("Declared provider version")}
          </dt>
          <dd>{adapter.providerVersion}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("Protocol")}</dt>
          <dd>v{adapter.protocolVersion}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("Declared transport")}</dt>
          <dd>{adapter.transport}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-muted-foreground">
            {t("Declared profile SHA-256 (unverified)")}
          </dt>
          <dd className="break-all font-mono">
            {adapter.declaredProfileSha256}
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-muted-foreground">{t("Package SHA-256")}</dt>
          <dd className="break-all font-mono">{plugin.digest}</dd>
        </div>
      </dl>
      <section
        className="space-y-2 text-xs"
        aria-label={t("Declared Harness capabilities (not granted)")}
      >
        <h4 className="font-semibold">
          {t("Declared Harness capabilities (not granted)")}
        </h4>
        <ul className="flex flex-wrap gap-1">
          {adapter.capabilities.map((cap) => (
            <li key={cap} className="rounded-md border px-2 py-1">
              {cap}
            </li>
          ))}
        </ul>
      </section>
      <SourceDetails plugin={plugin} />
    </div>
  );
}

function PluginDetails({ plugin }: { plugin: ExtensionSummary }) {
  const t = useT();
  const reviewProfiles = plugin.contributes.reviewProfiles ?? [];
  const views = plugin.contributes.views ?? [];
  const themes = Array.isArray(plugin.contributes.themes)
    ? plugin.contributes.themes
        .map(decodeThemeResource)
        .filter((x) => x !== null)
    : [];
  if (extensionKind(plugin) === "harness-descriptor")
    return <HarnessDescriptorDetails plugin={plugin} />;
  return (
    <div className="min-w-0 space-y-4">
      <div className="min-w-0">
        <h3 className="break-words text-sm font-semibold">
          {plugin.displayName}
        </h3>
        <p className="break-all text-xs text-muted-foreground">
          {plugin.publisher} · {plugin.version}
        </p>
        <p className="mt-1 break-all font-mono text-xs text-muted-foreground">
          {plugin.id}
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs">
        <span className="rounded-md border bg-muted/40 px-2 py-1">
          {plugin.source === "local-directory"
            ? t("Local directory")
            : plugin.source === "npm"
              ? t("npm")
              : t("GitHub")}
        </span>
        <span className="rounded-md border bg-muted/40 px-2 py-1">
          {t("Declarative")}
        </span>
      </div>
      <section
        className="space-y-2 border-t pt-3"
        aria-label={t("Requested permissions")}
      >
        <h4 className="text-xs font-semibold">{t("Requested permissions")}</h4>
        {plugin.permissions.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t("No permissions requested.")}
          </p>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {t(
                "Permission grants are not available in this preview. Extensions requesting permissions cannot be enabled.",
              )}
            </p>
            <ul className="space-y-1 text-xs">
              {plugin.permissions.map(({ capability, scope }, index) => (
                <li
                  key={`${capability}:${scope}:${index}`}
                  className="break-all rounded-md border bg-muted/40 px-2 py-1.5"
                >
                  <span className="font-medium">{capability}</span>
                  <span className="ml-2 text-muted-foreground">{scope}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section
        className="space-y-2 border-t pt-3"
        aria-label={t("Declared contributions")}
      >
        <h4 className="text-xs font-semibold">{t("Declared contributions")}</h4>
        <p className="text-xs text-muted-foreground">
          {t(
            "These declarations are preview metadata; unsupported actions are not executed.",
          )}
        </p>
        {reviewProfiles.length + views.length + themes.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t("No contributions declared.")}
          </p>
        ) : (
          <ul className="space-y-1.5">
            {themes.map((theme) => (
              <li
                key={`theme:${theme.id}`}
                className="flex items-center gap-2 rounded-md border px-3 py-2 text-xs"
              >
                <span
                  aria-hidden
                  className="size-3.5 rounded border border-foreground/25"
                  style={{ backgroundColor: theme.tokens.primary }}
                />
                <span className="break-words font-medium">{theme.title}</span>
                <span className="text-muted-foreground">
                  {t("Theme resource")} ·{" "}
                  {t(theme.mode === "light" ? "Light" : "Dark")}
                </span>
              </li>
            ))}
            {reviewProfiles.map((profile) => (
              <li
                key={`review:${profile.id}`}
                className="min-w-0 rounded-md border px-3 py-2 text-xs"
              >
                <span className="break-words font-medium">{profile.title}</span>
                <span className="ml-2 text-muted-foreground">
                  {t("Review profile")}
                </span>
                {profile.description && (
                  <p className="mt-1 break-words text-muted-foreground">
                    {profile.description}
                  </p>
                )}
                <details className="mt-1">
                  <summary className="cursor-pointer text-muted-foreground">
                    {t("Review prompt")}
                  </summary>
                  <p className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 p-2">
                    {profile.prompt}
                  </p>
                </details>
              </li>
            ))}
            {views.map((view) => (
              <li
                key={`view:${view.id}`}
                className="min-w-0 rounded-md border px-3 py-2 text-xs"
              >
                <span className="break-words font-medium">{view.title}</span>
                <span className="ml-2 text-muted-foreground">
                  {view.location === "myWork.queue"
                    ? t("My Work dashboard")
                    : view.location === "repo.tab"
                      ? t("Repository dashboard")
                      : view.location}
                  {view.kind === "structured" && ` · ${t("Structured view")}`}
                </span>
                {view.description && (
                  <p className="mt-1 break-words text-muted-foreground">
                    {view.description}
                  </p>
                )}
                <div className="mt-2 max-h-52 space-y-2 overflow-auto">
                  {view.kind === "structured" ? (
                    <StructuredViewContent view={view} />
                  ) : (
                    view.sections.map((section, index) => (
                      <section
                        key={`${section.title}:${index}`}
                        className="rounded-md bg-muted/40 p-2"
                      >
                        <h5 className="break-words font-medium">
                          {section.title}
                        </h5>
                        <dl className="mt-1 space-y-1">
                          {section.items.map((item, itemIndex) => (
                            <div
                              key={`${item.label}:${itemIndex}`}
                              className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2"
                            >
                              <dt className="break-words text-muted-foreground">
                                {item.label}
                              </dt>
                              <dd className="break-words text-right font-medium">
                                {item.value}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </section>
                    ))
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <SourceDetails plugin={plugin} />
      <details className="border-t pt-3 text-xs text-muted-foreground">
        <summary className="cursor-pointer">
          {t("Verified manifest digest")}
        </summary>
        <code className="mt-1 block break-all">{plugin.digest}</code>
      </details>
    </div>
  );
}

export function ExtensionsSection({
  onOpenAiSettings,
}: {
  onOpenAiSettings?: () => void;
} = {}) {
  const t = useT();
  const queryClient = useQueryClient();
  const registry = useExtensionRegistry();
  const writes = useIsMutating({ mutationKey, exact: true });
  const mutation = useMutation({
    mutationKey,
    scope: { id: "extension-manager" },
    onMutate: () => queryClient.cancelQueries({ queryKey: extensionKey }),
    mutationFn: changeExtensions,
    // Acquisition network I/O is completed before installSource; this mutation
    // only commits a validated local snapshot or changes local registry state.
    networkMode: "always",
    onSuccess: (state) => queryClient.setQueryData(extensionKey, state),
    // A backend failure could have occurred after a durable state transition.
    // Refresh before allowing another write; never invent optimistic state.
    onError: () => queryClient.invalidateQueries({ queryKey: extensionKey }),
  });
  const mounted = useRef(false);
  const actionLock = useRef(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [picked, setPicked] = useState<PickedExtension | null>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [source, setSource] = useState("");
  // A remote preview is an expiring, single-use native capability; never
  // store it in React Query, persisted Settings, or diagnostic messages.
  const pendingToken = useRef<string | null>(null);
  const generation = useRef(0);
  const [uninstall, setUninstall] = useState<ExtensionSummary | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      generation.current += 1;
      const token = pendingToken.current;
      pendingToken.current = null;
      if (token)
        void cancelExtensionSource(token).catch(() => {
          /* Native token expires even if cancellation fails. */
        });
    };
  }, []);

  const state = registry.data;
  const busy =
    reading || writes > 0 || mutation.isPending || registry.isFetching;
  const previewDisposition = picked
    ? boundInstallPreviewDisposition(
        registry.isSuccess && !registry.isFetching ? state : undefined,
        picked.manifest,
        picked.replaceIdentity,
      )
    : undefined;
  const previewExisting =
    previewDisposition?.kind === "already-installed" ||
    previewDisposition?.kind === "conflicting" ||
    previewDisposition?.kind === "upgradeable"
      ? previewDisposition.installed
      : null;
  const search = filter.trim().toLocaleLowerCase();
  const visible =
    state?.plugins.filter(
      (plugin) =>
        extensionKind(plugin) === "declarative" &&
        [plugin.displayName, plugin.publisher, plugin.id].some((value) =>
          value.toLocaleLowerCase().includes(search),
        ),
    ) ?? [];
  const selected =
    visible.find((plugin) => plugin.id === selectedId) ?? visible[0];
  const rawDescriptors =
    registry.isSuccess &&
    !registry.isFetching &&
    state?.harnessDescriptorRegistryAvailable === true
      ? state.harnessDescriptors
      : undefined;
  const rawPassiveConflicts = state?.passiveSlotConflicts ?? [];
  const passiveConflictsValid =
    Array.isArray(rawPassiveConflicts) &&
    rawPassiveConflicts.every(
      (plugin) =>
        plugin.passiveSlotSessionOnly === true &&
        plugin.enabled === false &&
        declarativeSnapshotIdentity(plugin) !== null,
    );
  const passiveConflicts = passiveConflictsValid ? rawPassiveConflicts : [];
  const descriptors =
    Array.isArray(rawDescriptors) &&
    rawDescriptors.every(
      (d) =>
        extensionKind(d) === "harness-descriptor" &&
        validExtensionSource(d) &&
        typeof d.descriptorConflict === "boolean",
    ) &&
    new Set(rawDescriptors.map((d) => d.id)).size === rawDescriptors.length
      ? rawDescriptors
      : null;

  function captureReplacement(manifest: ExtensionSummary) {
    const current = queryClient.getQueryState<ExtensionState>(extensionKey);
    if (
      current?.status !== "success" ||
      current.fetchStatus !== "idle" ||
      current.isInvalidated
    )
      return null;
    const d = installPreviewDisposition(current.data, manifest);
    return d.kind === "upgradeable" ? d.identity : null;
  }
  async function chooseDirectory() {
    if (actionLock.current || busy || !state?.developerMode) return;
    actionLock.current = true;
    setReading(true);
    setError(null);
    recordDiagnostic("extension_manager_started");
    let pickerFinished = false;
    try {
      const path = await openDialog({
        directory: true,
        multiple: false,
        title: t("Choose extension directory"),
      });
      pickerFinished = true;
      recordDiagnostic(
        typeof path === "string"
          ? "extension_manager_succeeded"
          : "extension_manager_cancelled",
      );
      if (!mounted.current || typeof path !== "string") return;
      const manifest = await previewExtensionDirectory(path);
      if (!mounted.current) return;
      if (
        manifest.enabled !== false ||
        manifest.descriptorRetired !== undefined ||
        manifest.builtIn !== false ||
        manifest.runtimeKind !== "declarative" ||
        manifest.source !== "local-directory" ||
        !validExtensionSource(manifest)
      ) {
        throw new Error(t("Extension preview is no longer valid."));
      }
      setPicked({
        kind: "directory",
        path,
        manifest,
        replaceIdentity: captureReplacement(manifest),
      });
    } catch (cause) {
      if (!pickerFinished) recordDiagnostic("extension_manager_failed");
      if (mounted.current) setError(errorMessage(cause));
    } finally {
      actionLock.current = false;
      if (mounted.current) setReading(false);
    }
  }

  function dismissPreview() {
    generation.current += 1;
    const token = pendingToken.current;
    pendingToken.current = null;
    setPicked(null);
    if (token)
      void cancelExtensionSource(token).catch(() => {
        /* Native token expires even if cancellation fails. */
      });
  }

  // The native expiration clock is authoritative; close the local receipt
  // no later than its stated TTL, including a backgrounded window.
  useEffect(() => {
    if (picked?.kind !== "remote") return;
    const remaining = Math.max(0, picked.expiresAt - Date.now());
    const timer = window.setTimeout(() => {
      if (pendingToken.current !== picked.token) return;
      pendingToken.current = null;
      setPicked(null);
      setError(t("Extension source preview expired. Preview again."));
      void cancelExtensionSource(picked.token).catch(() => {
        /* Native token expires even if cancellation fails. */
      });
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [picked, t]);

  async function chooseSource() {
    if (
      actionLock.current ||
      busy ||
      !state?.developerMode ||
      !source ||
      pendingToken.current
    )
      return;
    actionLock.current = true;
    const requestGeneration = ++generation.current;
    setReading(true);
    setError(null);
    try {
      // This is reached only from the explicit network-approved button.
      // The host validates origins, hashes, package contents and consent.
      const preview = await previewExtensionSource(source);
      if (
        !mounted.current ||
        generation.current !== requestGeneration ||
        !validSourcePreview(preview)
      ) {
        if (typeof preview?.token === "string")
          await cancelExtensionSource(preview.token).catch(() => {
            /* Native token expires even if cancellation fails. */
          });
        if (mounted.current && generation.current === requestGeneration)
          throw new Error(t("Extension preview is no longer valid."));
        return;
      }
      pendingToken.current = preview.token;
      setSourceOpen(false);
      setPicked({
        kind: "remote",
        token: preview.token,
        expiresAt: Date.now() + preview.expiresInSeconds * 1000,
        manifest: preview.summary,
        replaceIdentity: captureReplacement(preview.summary),
      });
    } catch (cause) {
      if (mounted.current && generation.current === requestGeneration)
        setError(errorMessage(cause));
    } finally {
      actionLock.current = false;
      if (mounted.current) setReading(false);
    }
  }

  async function apply(action: ExtensionAction) {
    if (actionLock.current || busy) return;
    if (action.kind === "install" || action.kind === "installSource") {
      // Re-read this exact registry cache at action time, not a prior render.
      // Another window may have installed that ID during preview. Native
      // still rechecks atomically if a write races the following IPC.
      const current = queryClient.getQueryState<ExtensionState>(extensionKey);
      const disposition =
        picked &&
        boundInstallPreviewDisposition(
          current?.data,
          picked.manifest,
          picked.replaceIdentity,
        );
      const updateMatches =
        disposition &&
        disposition.kind === "upgradeable" &&
        action.replaceIdentity !== undefined &&
        matchesDeclarativeSnapshot(
          disposition.installed,
          action.replaceIdentity,
        );
      if (
        !picked ||
        current?.status !== "success" ||
        current.fetchStatus !== "idle" ||
        current.isInvalidated ||
        !(
          updateMatches ||
          (disposition &&
            disposition.kind === "installable" &&
            action.replaceIdentity === undefined)
        ) ||
        action.expectedDigest !== picked.manifest.digest ||
        (action.kind === "install"
          ? picked.kind !== "directory" || action.path !== picked.path
          : picked.kind !== "remote" ||
            action.expectedLockDigest !== picked.manifest.lockDigest)
      ) {
        setError(t("Extension preview is no longer valid."));
        return;
      }
    }
    if (action.kind === "builtinEnabled") {
      const current = queryClient.getQueryState<ExtensionState>(extensionKey);
      const row = builtinEntries(current?.data?.builtIns)?.find(
        (e) => e.id === action.row.id,
      );
      if (
        current?.status !== "success" ||
        current.fetchStatus !== "idle" ||
        current.isInvalidated ||
        !row ||
        row.digest !== action.row.digest ||
        row.epoch !== action.row.epoch ||
        row.enabled !== action.row.enabled ||
        row.version !== action.row.version
      ) {
        setError(t("Extension preview is no longer valid."));
        return;
      }
    }
    if (action.kind === "enabled" || action.kind === "uninstall") {
      // A previously opened confirmation must never target a replacement
      // with the same ID. Even if an external write races this check, the
      // native registry repeats the exact identity comparison under lock.
      const current = queryClient.getQueryState<ExtensionState>(extensionKey);
      if (
        current?.status !== "success" ||
        current.fetchStatus !== "idle" ||
        current.isInvalidated ||
        !Array.isArray(current.data?.plugins) ||
        !Array.isArray(current.data.passiveSlotConflicts ?? []) ||
        [
          ...current.data.plugins,
          ...(current.data.passiveSlotConflicts ?? []),
        ].filter((plugin) =>
          matchesDeclarativeSnapshot(plugin, action.identity),
        ).length !== 1 ||
        (action.kind === "enabled" &&
          action.enabled &&
          (current.data.passiveSlotRegistryAvailable === false ||
            (current.data.passiveSlotConflicts ?? []).some(
              (plugin) => plugin.id === action.identity.id,
            )))
      ) {
        setError(t("Extension preview is no longer valid."));
        return;
      }
    }
    if (action.kind === "uninstallHarness") {
      const current = queryClient.getQueryState<ExtensionState>(extensionKey);
      if (
        current?.status !== "success" ||
        current.fetchStatus !== "idle" ||
        current.data?.harnessDescriptorRegistryAvailable !== true ||
        !Array.isArray(current.data.harnessDescriptors) ||
        current.data.harnessDescriptors.filter(
          (d) =>
            d.id === action.id &&
            d.version === action.version &&
            d.digest === action.expectedDigest &&
            extensionKind(d) === "harness-descriptor" &&
            validExtensionSource(d),
        ).length !== 1
      ) {
        setError(t("Extension preview is no longer valid."));
        return;
      }
    }
    if (action.kind === "installSource") {
      if (
        !state?.developerMode ||
        picked?.kind !== "remote" ||
        pendingToken.current !== action.token ||
        Date.now() >= picked.expiresAt
      ) {
        dismissPreview();
        setError(t("Extension source preview expired. Preview again."));
        return;
      }
      // The host consumes this token even if approval/identity fails.
      pendingToken.current = null;
    }
    actionLock.current = true;
    setError(null);
    try {
      const next = await mutation.mutateAsync(action);
      if (!mounted.current) return;
      if (action.kind === "install" || action.kind === "installSource") {
        const added = [
          ...next.plugins,
          ...(next.harnessDescriptors ?? []),
        ].find(
          (plugin) =>
            plugin.id === picked?.manifest.id &&
            plugin.digest === action.expectedDigest,
        );
        if (added && extensionKind(added) === "declarative")
          setSelectedId(added.id);
        setFilter("");
        setPicked(null);
        setSource("");
      } else if (
        action.kind === "uninstall" ||
        action.kind === "uninstallHarness"
      ) {
        setSelectedId(null);
        setUninstall(null);
      }
    } catch (cause) {
      if (mounted.current) {
        if (action.kind === "installSource") {
          setPicked(null);
          void cancelExtensionSource(action.token).catch(() => {
            /* Native token expires even if cancellation fails. */
          });
        }
        setError(errorMessage(cause));
      }
    } finally {
      actionLock.current = false;
    }
  }

  return (
    <section aria-label={t("Extensions")} className="min-w-0 space-y-4">
      <div className="rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold">
                {t("Extension platform")}
              </h2>
              <span className="rounded-full border bg-muted/60 px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {t("Developer preview")}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(
                "Install validated declarative extensions from a folder, GitHub or npm. Existing Git and AI features stay available.",
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(
                "Executable runtimes and permission grants are not available in this preview.",
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!state?.developerMode || busy}
              data-settings-anchor="extension-install-remote"
              onClick={() => {
                setSourceOpen(true);
                setError(null);
              }}
            >
              {t("Install from GitHub or npm")}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={!state?.developerMode || busy}
              data-settings-anchor="extension-install-local"
              onClick={() => void chooseDirectory()}
            >
              {reading ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <FolderSimpleIcon data-icon="inline-start" />
              )}
              {t("Install from folder")}
            </Button>
          </div>
        </div>
        <div className="mt-4 flex items-start justify-between gap-4 border-t pt-3">
          <div className="min-w-0 flex-1">
            <label
              htmlFor="extensions-developer-mode"
              className="text-sm font-medium"
            >
              {t("Developer mode")}
            </label>
            <p
              id="extensions-developer-hint"
              className="mt-1 text-xs text-muted-foreground"
            >
              {t(
                "Off by default. Turning this off disables installed extensions without deleting them.",
              )}
            </p>
          </div>
          <Switch
            id="extensions-developer-mode"
            data-settings-anchor="extension-developer-mode"
            aria-describedby="extensions-developer-hint"
            checked={state?.developerMode ?? false}
            disabled={!state || busy}
            onCheckedChange={(enabled) =>
              void apply({ kind: "developerMode", enabled })
            }
          />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          {t(
            "Extension changes are saved immediately; other Settings drafts are unaffected.",
          )}
        </p>
      </div>

      <CuratedHarnessPanel
        status={
          registry.isSuccess && !registry.isFetching
            ? state?.curatedHarnesses
            : undefined
        }
        onOpenAiSettings={onOpenAiSettings}
        previewObservation={isRefactorPreview}
        localDeveloperProfile={
          isRefactorPreview && state?.developerMode === true
        }
      />

      {isRefactorPreview && (
        <LocalCompanionContextPanel
          developerMode={state?.developerMode === true}
        />
      )}
      <UserModeExecutablePanel developerMode={state?.developerMode === true} />
      <UserModeActionSlot surface="settings" contextKey="extensions-settings" />
      <UserLocalHarnessPanel />
      {isRefactorPreview && <WorkerInvocationStatusPanel />}
      {isRefactorPreview && <ExecutableQuarantinePanel />}

      {(registry.error || error) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs"
        >
          <p className="min-w-0 break-words text-destructive">
            {error ?? errorMessage(registry.error)}
          </p>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setError(null);
              void registry.refetch();
            }}
          >
            {t("Retry")}
          </Button>
        </div>
      )}
      {busy && (
        <p
          role="status"
          className="flex items-center gap-2 text-xs text-muted-foreground"
        >
          <Spinner />
          {t("Working…")}
        </p>
      )}

      {state && (state.builtIns !== undefined || isTauri()) && (
        <section
          aria-label={t("Built-in plugins")}
          className="min-w-0 space-y-2"
        >
          <h2 className="text-sm font-semibold">{t("Built-in plugins")}</h2>
          {builtinEntries(state.builtIns)?.map((row) => (
            <div
              key={row.id}
              className="flex items-center gap-3 rounded-lg border bg-card p-3"
            >
              <PuzzlePieceIcon
                aria-hidden
                className="size-4 shrink-0 text-primary"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{t(row.displayName)}</p>
                <p className="text-xs text-muted-foreground">
                  {row.id} · {row.version}
                </p>
              </div>
              <Switch
                aria-label={t(row.displayName)}
                checked={row.enabled}
                disabled={busy}
                onCheckedChange={(enabled) =>
                  void apply({ kind: "builtinEnabled", row, enabled })
                }
              />
            </div>
          )) ?? (
            <p role="alert" className="text-xs text-destructive">
              {t("Built-in plugin preferences unavailable.")}
            </p>
          )}
        </section>
      )}
      {state && (
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">
              {t("Installed extensions")}{" "}
              <span className="ml-1 tabular-nums text-muted-foreground">
                {state.plugins.length}
              </span>
            </h2>
            <div className="relative w-full sm:w-48">
              <MagnifyingGlassIcon
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                aria-label={t("Search extensions")}
                placeholder={t("Search extensions")}
                className="h-8 pl-7 text-xs"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
            </div>
          </div>
          {visible.length === 0 ? (
            <div className="flex min-h-28 items-center gap-3 rounded-xl border bg-card p-4">
              <PuzzlePieceIcon
                aria-hidden
                className="size-8 shrink-0 text-muted-foreground"
              />
              <div>
                <p className="text-sm font-medium">
                  {state.plugins.length
                    ? t("No matching extensions")
                    : t("No extensions installed")}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {state.plugins.length
                    ? t("Try a different search.")
                    : t(
                        "Enable Developer mode to choose a local extension folder.",
                      )}
                </p>
              </div>
            </div>
          ) : (
            <div className="grid min-w-0 gap-3 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.2fr)]">
              <div
                className="min-w-0 rounded-xl border bg-card p-2"
                aria-label={t("Installed extensions")}
              >
                {visible.map((plugin) => (
                  <button
                    key={plugin.id}
                    data-settings-anchor={`extension:${plugin.id}:${plugin.digest}`}
                    type="button"
                    aria-pressed={selected?.id === plugin.id}
                    className={`flex w-full min-w-0 items-center gap-2 rounded-lg px-3 py-2.5 text-left text-xs focus-visible:outline-2 focus-visible:outline-ring ${selected?.id === plugin.id ? "bg-accent text-accent-foreground" : "hover:bg-muted/60"}`}
                    onClick={() => setSelectedId(plugin.id)}
                  >
                    <PuzzlePieceIcon
                      aria-hidden
                      className="size-4 shrink-0 text-primary"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">
                        {plugin.displayName}
                      </span>
                      <span className="block truncate text-muted-foreground">
                        {plugin.publisher} · {plugin.version}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-md border px-1.5 py-0.5 text-muted-foreground">
                      {plugin.enabled ? t("Enabled") : t("Disabled")}
                    </span>
                  </button>
                ))}
              </div>
              {selected && (
                <article
                  className="min-w-0 space-y-4 rounded-xl border bg-card p-4"
                  aria-label={t("Extension details")}
                >
                  <PluginDetails plugin={selected} />
                  <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                    <Button
                      size="sm"
                      disabled={
                        busy ||
                        !declarativeSnapshotIdentity(selected) ||
                        (!selected.enabled &&
                          (!state.developerMode ||
                            state.passiveSlotRegistryAvailable === false ||
                            !passiveConflictsValid ||
                            passiveConflicts.some(
                              (plugin) => plugin.id === selected.id,
                            ) ||
                            selected.permissions.length > 0 ||
                            !validExtensionSource(selected)))
                      }
                      variant={selected.enabled ? "outline" : "default"}
                      onClick={() => {
                        const identity = declarativeSnapshotIdentity(selected);
                        if (identity)
                          void apply({
                            kind: "enabled",
                            identity,
                            enabled: !selected.enabled,
                          });
                      }}
                    >
                      {selected.enabled ? t("Disable") : t("Enable")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || !declarativeSnapshotIdentity(selected)}
                      onClick={() => setUninstall(selected)}
                    >
                      {t("Uninstall")}
                    </Button>
                  </div>
                  {selected.passiveSlotSessionOnly === true && (
                    <p className="text-xs text-muted-foreground">
                      {t(
                        "This extension is isolated from older Preview versions. Enable it again for each app session or registry change.",
                      )}
                    </p>
                  )}
                  {!selected.enabled && !state.developerMode && (
                    <p className="text-xs text-muted-foreground">
                      {t("Enable Developer mode to activate extensions.")}
                    </p>
                  )}
                </article>
              )}
            </div>
          )}
        </div>
      )}

      {(state?.passiveSlotRegistryAvailable === false ||
        !passiveConflictsValid) && (
        <p role="alert" className="text-xs text-destructive">
          {t(
            "The isolated passive extension registry is unavailable. Existing compatible extensions are preserved.",
          )}
        </p>
      )}
      {passiveConflicts.length > 0 && (
        <section
          aria-label={t("Passive extension conflicts")}
          className="space-y-2 rounded-xl border bg-card p-3"
        >
          <h2 className="text-sm font-semibold">
            {t("Passive extension conflicts")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {t(
              "An older Preview installed the same extension ID. Both variants are disabled in this Preview until one is explicitly uninstalled.",
            )}
          </p>
          {passiveConflicts.map((plugin) => (
            <div key={plugin.digest} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-xs">
                {plugin.displayName} · {plugin.version} · {plugin.id}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !declarativeSnapshotIdentity(plugin)}
                onClick={() => setUninstall(plugin)}
              >
                {t("Uninstall isolated extension")}
              </Button>
            </div>
          ))}
        </section>
      )}
      <section
        aria-label={t("Installed Harness descriptors")}
        className="min-w-0 space-y-2"
      >
        <h2 className="text-sm font-semibold">
          {t("Installed Harness descriptors")}{" "}
          {descriptors && (
            <span className="ml-1 text-muted-foreground">
              {descriptors.length}
            </span>
          )}
        </h2>
        {descriptors === null ? (
          <p className="rounded-xl border bg-card p-3 text-xs text-muted-foreground">
            {t("Harness descriptor status unavailable.")}
          </p>
        ) : descriptors.length === 0 ? (
          <p className="rounded-xl border bg-card p-3 text-xs text-muted-foreground">
            {t(
              "No Harness descriptors installed. Use the existing folder, GitHub or npm installation action.",
            )}
          </p>
        ) : (
          <div className="grid gap-3 xl:grid-cols-2">
            {descriptors.map((d) => (
              <article
                key={d.id}
                className="min-w-0 space-y-3 rounded-xl border bg-card p-4"
              >
                <HarnessDescriptorDetails plugin={d} />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => setUninstall(d)}
                >
                  {t("Uninstall descriptor")}
                </Button>
              </article>
            ))}
          </div>
        )}
      </section>

      <Dialog
        open={sourceOpen}
        onOpenChange={(open) => {
          if (!open) {
            generation.current += 1;
            setSourceOpen(false);
          }
        }}
      >
        {sourceOpen && (
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="pr-8">
                {t("Install from GitHub or npm")}
              </DialogTitle>
              <DialogDescription>
                {t(
                  "Enter a public GitHub URL or npm package. Only explicit preview approval contacts the public source. No code or install scripts run.",
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <label className="text-sm font-medium" htmlFor="extension-source">
                {t("GitHub URL or npm package")}
              </label>
              <Input
                id="extension-source"
                value={source}
                maxLength={1024}
                placeholder="https://github.com/owner/repo · npm:@scope/package@1.0.0"
                disabled={reading}
                onChange={(event) => setSource(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t(
                  "The exact resolved source and content hashes are shown before installation. No account credentials are used.",
                )}
              </p>
            </div>
            {error && (
              <p role="alert" className="break-words text-xs text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  generation.current += 1;
                  setSourceOpen(false);
                }}
              >
                {t("Cancel")}
              </Button>
              <Button
                disabled={
                  busy ||
                  !state?.developerMode ||
                  !source.trim() ||
                  source !== source.trim()
                }
                onClick={() => void chooseSource()}
              >
                {reading && <Spinner data-icon="inline-start" aria-hidden />}
                {t("Allow network and preview")}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <Dialog
        open={picked !== null}
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) dismissPreview();
        }}
      >
        {picked && (
          <DialogContent className="flex max-h-[min(80vh,44rem)] min-w-0 flex-col sm:max-w-lg">
            <DialogHeader>
              <DialogTitle className="pr-8">
                {t("Review extension before installing")}
              </DialogTitle>
              <DialogDescription>
                {t(
                  "Installing creates a validated local snapshot, disabled by default. It does not run code or grant permissions.",
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-0.5">
              {previewExisting && (
                <InstallConflict
                  installed={previewExisting}
                  sameSnapshot={
                    previewDisposition?.kind === "already-installed"
                  }
                  updateAvailable={previewDisposition?.kind === "upgradeable"}
                />
              )}
              {previewDisposition?.kind === "unavailable" && (
                <div className="mb-3 space-y-2 rounded-md border bg-muted/40 p-3 text-xs">
                  <p role="status">
                    {t(
                      "Installation requires a current extension registry and Developer mode.",
                    )}
                  </p>
                  {registry.isError && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void registry.refetch()}
                    >
                      {t("Retry")}
                    </Button>
                  )}
                </div>
              )}
              {previewDisposition?.kind === "upgradeable" && (
                <section
                  aria-label={t("New snapshot identity")}
                  className="mb-3 space-y-2 break-all text-xs"
                >
                  {picked.kind === "directory" && (
                    <div>
                      <span className="text-muted-foreground">
                        {t("New local source directory")}:{" "}
                      </span>
                      <code>{picked.path}</code>
                    </div>
                  )}
                  <div>
                    <span className="text-muted-foreground">
                      {t("New package SHA-256")}:{" "}
                    </span>
                    <code>{picked.manifest.digest}</code>
                  </div>
                </section>
              )}
              <PluginDetails plugin={picked.manifest} />
              {error && (
                <p
                  role="alert"
                  className="mt-3 break-words text-xs text-destructive"
                >
                  {error}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                disabled={mutation.isPending}
                onClick={dismissPreview}
              >
                {t("Cancel")}
              </Button>
              {previewExisting && (
                <Button
                  disabled={busy}
                  onClick={() => {
                    const current =
                      queryClient.getQueryState<ExtensionState>(extensionKey);
                    if (
                      current?.status !== "success" ||
                      current.fetchStatus !== "idle"
                    )
                      return;
                    const disposition = boundInstallPreviewDisposition(
                      current.data,
                      picked.manifest,
                      picked.replaceIdentity,
                    );
                    if (
                      disposition.kind !== "already-installed" &&
                      disposition.kind !== "conflicting" &&
                      disposition.kind !== "upgradeable"
                    )
                      return;
                    if (extensionKind(disposition.installed) === "declarative")
                      setSelectedId(disposition.installed.id);
                    setFilter("");
                    setError(null);
                    dismissPreview();
                  }}
                >
                  {t("View installed extension")}
                </Button>
              )}
              <Button
                disabled={
                  busy ||
                  (previewDisposition?.kind !== "installable" &&
                    previewDisposition?.kind !== "upgradeable")
                }
                onClick={() =>
                  void apply(
                    picked.kind === "directory"
                      ? {
                          kind: "install",
                          path: picked.path,
                          expectedDigest: picked.manifest.digest,
                          ...(previewDisposition?.kind === "upgradeable"
                            ? { replaceIdentity: previewDisposition.identity }
                            : {}),
                        }
                      : {
                          kind: "installSource",
                          token: picked.token,
                          expectedDigest: picked.manifest.digest,
                          expectedLockDigest: picked.manifest.lockDigest ?? "",
                          ...(previewDisposition?.kind === "upgradeable"
                            ? { replaceIdentity: previewDisposition.identity }
                            : {}),
                        },
                  )
                }
              >
                {mutation.isPending && <Spinner data-icon="inline-start" />}
                {previewDisposition?.kind === "upgradeable"
                  ? t("Update disabled")
                  : t("Install disabled")}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
      <Dialog
        open={uninstall !== null}
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) setUninstall(null);
        }}
      >
        {uninstall && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="pr-8">
                {t("Uninstall extension?")}
              </DialogTitle>
              <DialogDescription>{uninstall.displayName}</DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              {t(
                "Only the installed snapshot is removed. The original source and existing GitEverything settings remain unchanged.",
              )}
            </p>
            {error && (
              <p role="alert" className="break-words text-xs text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button
                variant="outline"
                disabled={mutation.isPending}
                onClick={() => setUninstall(null)}
              >
                {t("Cancel")}
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => {
                  if (extensionKind(uninstall) === "harness-descriptor") {
                    void apply({
                      kind: "uninstallHarness",
                      id: uninstall.id,
                      version: uninstall.version,
                      expectedDigest: uninstall.digest,
                    });
                  } else {
                    const identity = declarativeSnapshotIdentity(uninstall);
                    if (identity) void apply({ kind: "uninstall", identity });
                  }
                }}
              >
                {mutation.isPending && <Spinner data-icon="inline-start" />}
                {t("Uninstall")}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
