import {
  FolderSimpleIcon,
  MagnifyingGlassIcon,
  PuzzlePieceIcon,
} from "@phosphor-icons/react";
import {
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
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
import { recordDiagnostic } from "@/lib/diagnostics";
import { useT } from "@/lib/i18n/runtime";
import { errorMessage } from "@/lib/tauri/invoke";
import {
  changeExtensions,
  type ExtensionAction,
  type ExtensionSummary,
  extensionKey,
  listExtensions,
  previewExtensionDirectory,
} from "./api";

type PickedExtension = { path: string; manifest: ExtensionSummary };
const mutationKey = ["extensions", "mutation"] as const;

function PluginDetails({ plugin }: { plugin: ExtensionSummary }) {
  const t = useT();
  const reviewProfiles = plugin.contributes.reviewProfiles ?? [];
  const views = plugin.contributes.views ?? [];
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
          {t("Local directory")}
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
        {reviewProfiles.length + views.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            {t("No contributions declared.")}
          </p>
        ) : (
          <ul className="space-y-1.5">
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
                  {t("Repository dashboard")}
                </span>
                {view.description && (
                  <p className="mt-1 break-words text-muted-foreground">
                    {view.description}
                  </p>
                )}
                <div className="mt-2 max-h-52 space-y-2 overflow-auto">
                  {view.sections.map((section, index) => (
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
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <details className="border-t pt-3 text-xs text-muted-foreground">
        <summary className="cursor-pointer">
          {t("Verified manifest digest")}
        </summary>
        <code className="mt-1 block break-all">{plugin.digest}</code>
      </details>
    </div>
  );
}

export function ExtensionsSection() {
  const t = useT();
  const queryClient = useQueryClient();
  const registry = useQuery({
    queryKey: extensionKey,
    queryFn: listExtensions,
    retry: false,
  });
  const writes = useIsMutating({ mutationKey, exact: true });
  const mutation = useMutation({
    mutationKey,
    scope: { id: "extension-manager" },
    onMutate: () => queryClient.cancelQueries({ queryKey: extensionKey }),
    mutationFn: changeExtensions,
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
  const [uninstall, setUninstall] = useState<ExtensionSummary | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const state = registry.data;
  const busy =
    reading || writes > 0 || mutation.isPending || registry.isFetching;
  const search = filter.trim().toLocaleLowerCase();
  const visible =
    state?.plugins.filter((plugin) =>
      [plugin.displayName, plugin.publisher, plugin.id].some((value) =>
        value.toLocaleLowerCase().includes(search),
      ),
    ) ?? [];
  const selected =
    visible.find((plugin) => plugin.id === selectedId) ?? visible[0];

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
        manifest.enabled ||
        manifest.builtIn ||
        !/^[0-9a-f]{64}$/.test(manifest.digest)
      ) {
        throw new Error(t("Extension preview is no longer valid."));
      }
      setPicked({ path, manifest });
    } catch (cause) {
      if (!pickerFinished) recordDiagnostic("extension_manager_failed");
      if (mounted.current) setError(errorMessage(cause));
    } finally {
      actionLock.current = false;
      if (mounted.current) setReading(false);
    }
  }

  async function apply(action: ExtensionAction) {
    if (actionLock.current || busy) return;
    actionLock.current = true;
    setError(null);
    try {
      const next = await mutation.mutateAsync(action);
      if (!mounted.current) return;
      if (action.kind === "install") {
        const added = next.plugins.find(
          (plugin) => plugin.digest === action.expectedDigest,
        );
        if (added) setSelectedId(added.id);
        setFilter("");
        setPicked(null);
      } else if (action.kind === "uninstall") {
        setSelectedId(null);
        setUninstall(null);
      }
    } catch (cause) {
      if (mounted.current) setError(errorMessage(cause));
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
                "Install a validated local declarative extension. Existing Git and AI features stay available.",
              )}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t(
                "GitHub, npm, executable runtimes and permission grants are not available in this preview.",
              )}
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={!state?.developerMode || busy}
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
                "Off by default. Turning this off disables installed local extensions without deleting them.",
              )}
            </p>
          </div>
          <Switch
            id="extensions-developer-mode"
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
                        selected.builtIn ||
                        (!selected.enabled &&
                          (!state.developerMode ||
                            selected.permissions.length > 0))
                      }
                      variant={selected.enabled ? "outline" : "default"}
                      onClick={() =>
                        void apply({
                          kind: "enabled",
                          id: selected.id,
                          enabled: !selected.enabled,
                        })
                      }
                    >
                      {selected.enabled ? t("Disable") : t("Enable")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || selected.builtIn}
                      onClick={() => setUninstall(selected)}
                    >
                      {t("Uninstall")}
                    </Button>
                  </div>
                  {!selected.enabled && !state.developerMode && (
                    <p className="text-xs text-muted-foreground">
                      {t("Enable Developer mode to activate local extensions.")}
                    </p>
                  )}
                </article>
              )}
            </div>
          )}
        </div>
      )}

      <Dialog
        open={picked !== null}
        onOpenChange={(open) => {
          if (!open && !mutation.isPending) setPicked(null);
        }}
      >
        {picked && (
          <DialogContent className="flex max-h-[min(80vh,44rem)] min-w-0 flex-col sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>
                {t("Review extension before installing")}
              </DialogTitle>
              <DialogDescription>
                {t(
                  "Installing creates a validated local snapshot, disabled by default. It does not run code or grant permissions.",
                )}
              </DialogDescription>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto px-0.5">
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
                onClick={() => setPicked(null)}
              >
                {t("Cancel")}
              </Button>
              <Button
                disabled={busy || !state?.developerMode}
                onClick={() =>
                  void apply({
                    kind: "install",
                    path: picked.path,
                    expectedDigest: picked.manifest.digest,
                  })
                }
              >
                {mutation.isPending && <Spinner data-icon="inline-start" />}
                {t("Install disabled")}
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
              <DialogTitle>{t("Uninstall extension?")}</DialogTitle>
              <DialogDescription>{uninstall.displayName}</DialogDescription>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              {t(
                "Only the installed snapshot is removed. The original folder and existing GitEverything settings remain unchanged.",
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
                onClick={() =>
                  void apply({ kind: "uninstall", id: uninstall.id })
                }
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
