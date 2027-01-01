import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import {
  decodeUserModeActionCancel,
  decodeUserModeActionCatalog,
  decodeUserModeActionResult,
  type MrActionScope,
  sameUserModeAction,
  type UserModeActionCatalog,
  type UserModeActionEntry,
  type UserModeActionResult,
  type UserModeActionSurface,
  type UserModeActionTable,
  userModeActionKey,
  userModeActionValues,
} from "@/lib/extensions/user-mode-actions";
import {
  eventToBinding,
  formatBinding,
  isEditableTarget,
  isMac,
  isTypeaheadKey,
  isTypeaheadTarget,
} from "@/lib/hotkeys/binding";
import { useEffectiveBindings } from "@/lib/hotkeys/hotkeys";
import {
  ACTIONS,
  BUILT_IN_KEYS,
  resolveDefaultBinding,
} from "@/lib/hotkeys/registry";
import { useT } from "@/lib/i18n/runtime";
import { useSettings } from "@/lib/settings/queries";

const unavailable =
  "Extension actions unavailable. Refresh the catalog and prepare the exact checkout in Extensions.";
async function readCatalog(mrScope?: MrActionScope) {
  const result = decodeUserModeActionCatalog(
    await invoke(
      "executable_user_mode_action_catalog",
      mrScope ? { mrScope } : undefined,
    ),
  );
  if (!result || (mrScope && result.targetPrepared && !result.expiresInMs))
    throw new Error(unavailable);
  return result;
}

export function useUserModeActionCatalog(
  open: boolean,
  mrScope?: MrActionScope,
) {
  const repoPath = mrScope?.repoPath;
  const headSha = mrScope?.headSha;
  const [catalog, setCatalog] = useState<UserModeActionCatalog | null>(null);
  const [generation, setGeneration] = useState(0);
  const refreshRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    let live = true;
    let unlisten: (() => void) | undefined;
    let serial = 0;
    let inFlight = false;
    let queued = false;
    let expiryTimer: ReturnType<typeof setTimeout> | undefined;
    const scope = repoPath && headSha ? { repoPath, headSha } : undefined;
    const clearExpiry = () => clearTimeout(expiryTimer);
    setCatalog(null);
    function drain() {
      if (!live || inFlight || !queued) return;
      queued = false;
      inFlight = true;
      const current = serial;
      const started = Date.now();
      void readCatalog(scope)
        .then(
          (result) => {
            if (!live || current !== serial) return;
            if (scope && result.expiresInMs !== undefined) {
              const remaining = result.expiresInMs - (Date.now() - started);
              if (remaining <= 0) {
                setCatalog(null);
                return;
              }
              expiryTimer = setTimeout(invalidate, remaining);
            }
            setCatalog(result);
          },
          () => {
            if (live && current === serial) setCatalog(null);
          },
        )
        .finally(() => {
          inFlight = false;
          drain();
        });
    }
    function invalidate() {
      if (!live) return;
      serial += 1;
      clearExpiry();
      setCatalog(null);
      setGeneration((value) => value + 1);
      queued = true;
      drain();
    }
    if (open && isTauri()) {
      if (!scope) refreshRef.current = invalidate;
      // Subscribe before the first fresh observation. A scoped MR toolbar
      // cannot remain visible without the native lifecycle invalidation feed;
      // ordinary Settings discovery retains its explicit refresh fallback.
      void Promise.resolve()
        .then(() =>
          getCurrentWindow().listen<null>(
            "user-mode-actions-invalidated",
            (event) => {
              if (event.payload === null) invalidate();
            },
          ),
        )
        .then(
          (remove) => {
            if (!live) {
              remove();
              return;
            }
            unlisten = remove;
            refreshRef.current = invalidate;
            invalidate();
          },
          () => {
            if (!scope) invalidate();
          },
        );
    }
    return () => {
      live = false;
      refreshRef.current = null;
      clearExpiry();
      unlisten?.();
    };
  }, [open, repoPath, headSha]);
  return {
    catalog: open ? catalog : null,
    generation,
    refresh: () => refreshRef.current?.(),
  };
}

export function userModeActionsFor(
  catalog: UserModeActionCatalog | null,
  surface: UserModeActionSurface,
) {
  return catalog?.workerAvailable && catalog.targetPrepared
    ? catalog.actions.filter((entry) => entry.action.surfaces.includes(surface))
    : [];
}

function actionMenuEntries(
  catalog: UserModeActionCatalog | null,
  surface: UserModeActionSurface,
) {
  if (!catalog?.workerAvailable || !catalog.targetPrepared) return [];
  return catalog.actions.filter(
    (entry) =>
      entry.action.surfaces.includes(surface) ||
      (surface === "settings" && entry.action.surfaces.includes("form")) ||
      ((surface === "repo" || surface === "mr" || surface === "myWork") &&
        entry.action.surfaces.includes("contextMenu")),
  );
}

export function uniqueScopedAction(
  entries: readonly UserModeActionEntry[],
  binding: string | null,
  occupied: ReadonlySet<string>,
) {
  if (!binding || occupied.has(binding)) return null;
  const candidates = entries.filter(
    (entry) => entry.action.shortcut === binding,
  );
  return candidates.length === 1 ? candidates[0] : null;
}

function ResultTable({ table }: { table: UserModeActionTable }) {
  const t = useT();
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const filtered = table.rows.filter(({ cells }) =>
    cells.some((cell) =>
      cell.toLocaleLowerCase().includes(filter.toLocaleLowerCase()),
    ),
  );
  const last = Math.max(0, Math.ceil(filtered.length / 10) - 1);
  const current = Math.min(page, last);
  return (
    <div className="min-w-0 space-y-2">
      <label className="block text-xs">
        {t("Filter result")}
        <input
          className="ml-2 rounded border bg-background px-2 py-1"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
            setPage(0);
          }}
        />
      </label>
      <div className="overflow-auto rounded border">
        <table className="w-full text-left text-xs">
          <caption className="sr-only">{t("Extension result")}</caption>
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th scope="col" className="p-2 font-medium" key={column.id}>
                  {column.title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(current * 10, current * 10 + 10).map((row) => (
              <tr key={row.id} className="border-t">
                {row.cells.map((cell, index) => (
                  <td
                    className="whitespace-pre-wrap break-all p-2"
                    key={table.columns[index].id}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={current === 0}
          onClick={() => setPage(current - 1)}
        >
          {t("Previous")}
        </Button>
        <span role="status" className="text-xs">
          {current + 1} / {last + 1} · {filtered.length} rows
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={current === last}
          onClick={() => setPage(current + 1)}
        >
          {t("Next")}
        </Button>
      </div>
    </div>
  );
}

export function UserModeActionForm({
  entry,
  onBack,
  mrScope,
}: {
  entry: UserModeActionEntry;
  onBack: () => void;
  mrScope?: MrActionScope;
}) {
  const t = useT();
  const [input, setInput] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(
      entry.action.fields.map((field) => [
        field.id,
        field.kind === "boolean" ? false : "",
      ]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [result, setResult] = useState<UserModeActionResult | null>(null);
  const live = useRef(false);
  const active = useRef<string | null>(null);
  const dispatched = useRef(false);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      if (active.current && dispatched.current)
        void invoke("executable_user_mode_action_cancel", {
          identity: entry.exact,
          actionId: entry.action.id,
          requestId: active.current,
        }).catch(() => undefined);
      active.current = null;
      dispatched.current = false;
    };
  }, [entry]);
  const values = userModeActionValues(entry.action, input);
  function change(id: string, value: string | boolean) {
    setInput((prev) => ({ ...prev, [id]: value }));
  }
  async function submit() {
    if (!values || active.current) return;
    let requestId: string;
    try {
      requestId = crypto.randomUUID();
    } catch {
      setStatus(
        "Action could not complete. Refresh the catalog and check the native confirmation.",
      );
      return;
    }
    active.current = requestId;
    dispatched.current = false;
    setBusy(true);
    setResult(null);
    setStatus("");
    try {
      const current = await readCatalog(mrScope);
      if (!live.current || active.current !== requestId) return;
      if (
        !current.workerAvailable ||
        !current.targetPrepared ||
        !current.actions.some((candidate) =>
          sameUserModeAction(candidate, entry),
        )
      )
        throw new Error(unavailable);
      dispatched.current = true;
      const value = await invoke("executable_user_mode_action_run", {
        identity: entry.exact,
        actionId: entry.action.id,
        requestId,
        values,
        ...(mrScope ? { mrScope } : {}),
      });
      if (!live.current || active.current !== requestId) return;
      const decoded = decodeUserModeActionResult(value, entry, requestId);
      if (!decoded) throw new Error(unavailable);
      setResult(decoded);
    } catch {
      if (live.current && active.current === requestId)
        setStatus(
          "Action could not complete. Refresh the catalog and check the native confirmation.",
        );
    } finally {
      if (active.current === requestId) {
        active.current = null;
        dispatched.current = false;
        if (live.current) setBusy(false);
      }
    }
  }
  async function cancel() {
    const requestId = active.current;
    if (!requestId) return;
    if (!dispatched.current) {
      active.current = null;
      setBusy(false);
      setStatus("Action stopped before native invocation.");
      return;
    }
    try {
      const requested = decodeUserModeActionCancel(
        await invoke("executable_user_mode_action_cancel", {
          identity: entry.exact,
          actionId: entry.action.id,
          requestId,
        }),
      );
      if (live.current && active.current === requestId)
        setStatus(
          requested === true
            ? "Cancellation requested; awaiting native completion."
            : "Cancellation could not be confirmed.",
        );
    } catch {
      if (live.current && active.current === requestId)
        setStatus("Cancellation could not be confirmed.");
    }
  }
  return (
    <section
      aria-label={t("Extension action")}
      className="min-w-0 space-y-3 overflow-auto p-3"
    >
      <Button size="sm" variant="ghost" onClick={onBack}>
        {t("Back to extension actions")}
      </Button>
      <h3 className="text-sm font-medium break-all">{entry.action.title}</h3>
      <p className="text-xs text-muted-foreground break-all">
        {entry.exact.identity.id} · {entry.exact.identity.version} ·{" "}
        {entry.exact.identity.packageSha256}
      </p>
      <p className="text-xs text-muted-foreground">
        Runs in the language sandbox against the separately prepared checkout
        after native confirmation. This is not OS containment or protected mode.
      </p>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {entry.action.fields.map((field) => (
          <label key={field.id} className="block text-xs space-y-1">
            <span className="block">{field.label}</span>
            {field.kind === "boolean" ? (
              <input
                type="checkbox"
                checked={input[field.id] === true}
                disabled={busy}
                onChange={(event) => change(field.id, event.target.checked)}
              />
            ) : field.kind === "choice" ? (
              <select
                className="w-full rounded border bg-background p-2"
                disabled={busy}
                required
                value={String(input[field.id] ?? "")}
                onChange={(event) => change(field.id, event.target.value)}
              >
                <option value="">{t("Choose…")}</option>
                {field.options.map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            ) : field.kind === "textarea" ? (
              <textarea
                className="w-full rounded border bg-background p-2"
                disabled={busy}
                required
                maxLength={field.maxBytes}
                value={String(input[field.id] ?? "")}
                onChange={(event) => change(field.id, event.target.value)}
              />
            ) : (
              <input
                className="w-full rounded border bg-background p-2"
                disabled={busy}
                required
                type={field.kind === "integer" ? "number" : "text"}
                min={field.kind === "integer" ? field.minimum : undefined}
                max={field.kind === "integer" ? field.maximum : undefined}
                step={field.kind === "integer" ? 1 : undefined}
                maxLength={field.kind === "text" ? field.maxBytes : undefined}
                value={String(input[field.id] ?? "")}
                onChange={(event) => change(field.id, event.target.value)}
              />
            )}
          </label>
        ))}
        <div className="flex gap-2">
          <Button type="submit" disabled={busy || !values}>
            {t("Submit for native confirmation")}
          </Button>
          {busy && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void cancel()}
            >
              {t("Cancel request")}
            </Button>
          )}
        </div>
      </form>
      {busy && (
        <p role="status" className="text-xs">
          {t("Awaiting native action…")}
        </p>
      )}
      {status && (
        <p role="status" className="text-xs">
          {t(status)}
        </p>
      )}
      {result && (
        <section
          aria-label={t("Action result")}
          className="rounded border p-3 space-y-2 min-w-0"
        >
          <h4 className="font-medium text-sm break-all">{result.title}</h4>
          <p className="text-xs break-all">{result.summary}</p>
          <p className="text-xs text-muted-foreground">
            {result.tone} · {result.revision} · {result.generation}
          </p>
          <dl className="space-y-1 text-xs">
            {result.rows.map((row) => (
              <div className="break-all" key={JSON.stringify(row)}>
                <dt className="font-medium">{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
          {result.table && <ResultTable table={result.table} />}
        </section>
      )}
    </section>
  );
}

export function UserModeActionMenu({
  catalog,
  surface,
  onRefresh,
  mrScope,
}: {
  catalog: UserModeActionCatalog | null;
  surface: UserModeActionSurface;
  onRefresh: () => void;
  mrScope?: MrActionScope;
}) {
  const t = useT();
  const [chosen, setChosen] = useState<UserModeActionEntry | null>(null);
  const effective = useEffectiveBindings();
  const settings = useSettings();
  const occupied = new Set<string>();
  for (const definition of ACTIONS) {
    const value = resolveDefaultBinding(definition, isMac);
    if (value) occupied.add(value);
  }
  for (const value of effective.values()) if (value) occupied.add(value);
  for (const key of BUILT_IN_KEYS) if (key.binding) occupied.add(key.binding);
  const entries = actionMenuEntries(catalog, surface);
  const current =
    chosen && entries.find((entry) => sameUserModeAction(entry, chosen));
  if (current)
    return (
      <UserModeActionForm
        key={userModeActionKey(current)}
        entry={current}
        mrScope={mrScope}
        onBack={() => setChosen(null)}
      />
    );
  const trustedKeys = settings.isSuccess && !settings.isFetching;
  return (
    <section
      aria-label={t("Extension actions")}
      className="space-y-2 p-2"
      onKeyDown={(event) => {
        if (
          !trustedKeys ||
          event.defaultPrevented ||
          event.repeat ||
          isEditableTarget(event.target)
        )
          return;
        const binding = eventToBinding(event);
        // This opt-in extension shortcut is intentionally stricter than Core:
        // a printable chord inside a menu/combobox belongs to that typeahead
        // surface, even if Alt is held. Never steal its focused interaction.
        if (
          !binding ||
          (isTypeaheadKey(binding) && isTypeaheadTarget(event.target))
        )
          return;
        const entry = uniqueScopedAction(entries, binding, occupied);
        if (entry) {
          event.preventDefault();
          event.stopPropagation();
          setChosen(entry);
        }
      }}
    >
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setChosen(null);
          onRefresh();
        }}
      >
        {t("Refresh extension actions")}
      </Button>
      {!catalog?.workerAvailable || !catalog.targetPrepared ? (
        <p className="text-xs text-muted-foreground">{t(unavailable)}</p>
      ) : entries.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {t("No extension actions for this surface.")}
        </p>
      ) : (
        <ul className="space-y-1">
          {entries.map((entry) => {
            const shortcut =
              trustedKeys &&
              entry.action.shortcut &&
              uniqueScopedAction(entries, entry.action.shortcut, occupied) ===
                entry
                ? entry.action.shortcut
                : null;
            return (
              <li key={userModeActionKey(entry)}>
                <Button
                  className="w-full justify-between gap-2"
                  variant="ghost"
                  onClick={() => setChosen(entry)}
                >
                  <span className="truncate">
                    {entry.action.title} · {entry.exact.identity.id}
                  </span>
                  {shortcut && <kbd>{formatBinding(shortcut)}</kbd>}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function UserModeActionSlot({
  surface,
  contextKey,
  active = true,
  mrScope,
}: {
  surface: UserModeActionSurface;
  contextKey: string;
  active?: boolean;
  mrScope?: MrActionScope;
}) {
  return active && isTauri() && (surface !== "mr" || mrScope) ? (
    <ActionSlotInner
      key={JSON.stringify([contextKey, mrScope])}
      surface={surface}
      mrScope={mrScope}
    />
  ) : null;
}
function ActionSlotInner({
  surface,
  mrScope,
}: {
  surface: UserModeActionSurface;
  mrScope?: MrActionScope;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const { catalog, generation, refresh } = useUserModeActionCatalog(
    open || Boolean(mrScope),
    mrScope,
  );
  const visible =
    surface !== "mr" || actionMenuEntries(catalog, surface).length > 0;
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  useEffect(() => {
    if (!visible) setOpen(false);
  }, [visible]);
  useEffect(() => {
    if (!mrScope || open) return;
    const observe = () => {
      if (document.visibilityState !== "hidden") refreshRef.current();
    };
    window.addEventListener("focus", observe);
    document.addEventListener("visibilitychange", observe);
    return () => {
      window.removeEventListener("focus", observe);
      document.removeEventListener("visibilitychange", observe);
    };
  }, [mrScope, open]);
  if (!visible) return null;
  return (
    <div className="min-w-0">
      <Button
        type="button"
        ref={trigger}
        size="sm"
        variant="ghost"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {t("Extension actions")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[85vh] overflow-auto"
          finalFocus={trigger}
        >
          <DialogTitle className="pr-8">{t("Extension actions")}</DialogTitle>
          {open && (
            <UserModeActionMenu
              key={generation}
              catalog={catalog}
              surface={surface}
              onRefresh={refresh}
              mrScope={mrScope}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
