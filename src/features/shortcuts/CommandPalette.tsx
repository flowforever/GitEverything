import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  type DashboardPaletteEntry,
  dispatchDashboardPaletteEntry,
  useDashboardPaletteEntries,
} from "@/features/extensions/dashboard-palette";
import {
  dispatchRepositoryRouteEntry,
  type RepositoryRouteEntry,
  useRepositoryRoutePaletteEntries,
} from "@/features/extensions/repository-route-palette";
import {
  UserModeActionForm,
  userModeActionsFor,
  useUserModeActionCatalog,
} from "@/features/extensions/UserModeActions";
import { navigateSearch } from "@/features/global-search/navigate";
import type { GlobalResult } from "@/features/global-search/results";
import { useGlobalSearch } from "@/features/global-search/useGlobalSearch";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  type UserModeActionEntry,
  userModeActionKey,
} from "@/lib/extensions/user-mode-actions";
import { formatBinding } from "@/lib/hotkeys/binding";
import { effectiveAliases } from "@/lib/hotkeys/default-binding";
import {
  dispatchAction,
  useAvailableActions,
  useEffectiveBindings,
} from "@/lib/hotkeys/hotkeys";
import { ACTIONS, type ActionId } from "@/lib/hotkeys/registry";
import { matchesActionText, queryTokens } from "@/lib/hotkeys/search";
import { useT } from "@/lib/i18n/runtime";
import { useSettings } from "@/lib/settings/queries";
import { useSeedOnOpen } from "@/lib/use-seed-on-open";
import { cn } from "@/lib/utils";
import { PALETTE_DIALOG_CLASS } from "./palette-dialog";
import { clampHighlight, stepHighlight } from "./palette-highlight";
import {
  capturePaletteOrigin,
  type PaletteOrigin,
  restorePaletteRenderedSelection,
} from "./palette-origin";

/** Capture the origin synchronously, before the dialog moves focus to search. */
export function useCommandPalette() {
  const [open, onOpenChange] = useState(false);
  const origin = useRef<PaletteOrigin | null>(null);
  function show() {
    if (open) return;
    recordDiagnostic("command_palette_open_started");
    const active = document.activeElement;
    origin.current =
      active instanceof HTMLElement && active !== document.body
        ? capturePaletteOrigin(active)
        : null;
    onOpenChange(true);
  }
  return { open, onOpenChange, origin, show };
}

/**
 * Searchable list of every action that's runnable *right now* — actions
 * whose owning surface isn't mounted (or whose button would be disabled)
 * don't appear, so the palette can never do what the UI wouldn't allow.
 */
export function CommandPalette({
  open,
  onOpenChange,
  origin,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  origin: React.RefObject<PaletteOrigin | null>;
}) {
  const t = useT();
  const client = useQueryClient();
  const available = useAvailableActions();
  const dashboardEntries = useDashboardPaletteEntries();
  const routeEntries = useRepositoryRoutePaletteEntries();
  const bindings = useEffectiveBindings();
  const overrides = useSettings().data?.hotkeys;
  const { catalog, generation } = useUserModeActionCatalog(open);
  const [actionSelection, setActionSelection] = useState<{
    entry: UserModeActionEntry;
    generation: number;
  } | null>(null);
  const actionEntry =
    actionSelection?.generation === generation ? actionSelection.entry : null;
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const [highlightKey, setHighlightKey] = useState<string | null>(null);
  const [discussions, setDiscussions] = useState(false);
  const global = useGlobalSearch(open && !actionEntry, query, discussions);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  function finalFocus() {
    function skip() {
      if (origin.current?.renderedSelection)
        origin.current = { ...origin.current, renderedSelection: null };
      recordDiagnostic("command_palette_focus_restore_skipped");
      return false as const;
    }
    const captured = origin.current;
    const target = captured?.target;
    const active = document.activeElement;
    // Do not steal focus from a command that already opened/focused another
    // surface, or from another native window. A closed tab's detached node
    // must never be resolved to a similarly named row in the new tab.
    if (
      !document.hasFocus() ||
      (active !== document.body &&
        active !== target &&
        active &&
        !popupRef.current?.contains(active))
    )
      return skip();
    if (!target || !target.isConnected || target.ownerDocument !== document)
      return skip();
    // React Activity hides retained panels with display:none. Don't return
    // focus into one if navigation occurred while the palette was open.
    for (let el: HTMLElement | null = target; el; el = el.parentElement) {
      if (el.hidden || getComputedStyle(el).display === "none") return skip();
    }
    recordDiagnostic("command_palette_focus_restore_requested");
    // Base UI queues its focus return in a microtask. Restore the exact
    // readonly selection only after that return, never initiate new focus.
    // A new opening or command dispatch invalidates this captured origin.
    if (captured?.renderedSelection)
      requestAnimationFrame(() => {
        if (origin.current === captured) {
          restorePaletteRenderedSelection(captured);
          origin.current = { ...captured, renderedSelection: null };
        }
      });
    return target;
  }

  // Fresh search every time the palette opens.
  useSeedOnOpen(open, () => {
    setQuery("");
    setHighlight(0);
    setHighlightKey(null);
    setActionSelection(null);
    setDiscussions(false);
  });

  const tokens = queryTokens(query);
  const items = [
    ...ACTIONS.filter((a) => {
      if (
        ["command-palette", "workspace-quick-open", "global-search"].includes(
          a.id,
        ) ||
        !available.has(a.id)
      )
        return false;
      return matchesActionText(tokens, a.label, a.category);
    }).map((action) => ({
      kind: "builtin" as const,
      key: action.id,
      label: action.label,
      category: action.category,
      actionId: action.id,
    })),
    ...dashboardEntries
      .filter((entry) =>
        matchesActionText(
          tokens,
          entry.title,
          `Extension · ${entry.owner} · ${entry.pluginId}`,
        ),
      )
      .map((entry) => ({
        kind: "dashboard" as const,
        key: `dashboard:${entry.key}`,
        label: entry.title,
        category: `Extension · ${entry.owner} · ${entry.pluginId}`,
        entry,
      })),
    ...userModeActionsFor(catalog, "palette")
      .filter((entry) =>
        matchesActionText(
          tokens,
          entry.action.title,
          `Extension action · ${entry.exact.identity.id}`,
        ),
      )
      .map((entry) => ({
        kind: "userModeAction" as const,
        key: `user-mode-action:${userModeActionKey(entry)}`,
        label: entry.action.title,
        category: `Extension action · ${entry.exact.identity.id}`,
        entry,
      })),
    ...routeEntries
      .filter((entry) =>
        matchesActionText(
          tokens,
          entry.title,
          `Host destination: ${entry.destination} · Extension · ${entry.owner} · ${entry.pluginId}`,
        ),
      )
      .map((entry) => ({
        kind: "extensionRoute" as const,
        key: `extension-route:${entry.key}`,
        label: entry.title,
        category: `Host destination: ${entry.destination} · Extension · ${entry.owner} · ${entry.pluginId}`,
        entry,
      })),
    ...global.results.map((entry) => ({
      kind: "global" as const,
      key: entry.key,
      label: entry.label,
      category: entry.category,
      entry,
    })),
  ];
  // The marker, Enter and the scroll read this ONE clamped cursor; the arrows
  // step from the same clamp inside stepHighlight. The list can shrink under
  // the open palette, and a raw index would leave Enter on an unmarked row.
  const preserved = highlightKey
    ? items.findIndex((item) => item.key === highlightKey)
    : -1;
  const active =
    preserved >= 0 ? preserved : clampHighlight(highlight, items.length);
  function setCursor(index: number) {
    setHighlight(index);
    setHighlightKey(items[index]?.key ?? null);
  }
  const highlighted = items[active];

  // Keep the highlighted row in view while arrowing through.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls to whichever row carries the highlight
  useEffect(() => {
    listRef.current
      ?.querySelector('[data-highlighted="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  function run(
    item:
      | { kind: "builtin"; actionId: ActionId }
      | { kind: "dashboard"; entry: DashboardPaletteEntry }
      | { kind: "extensionRoute"; entry: RepositoryRouteEntry }
      | { kind: "userModeAction"; entry: UserModeActionEntry }
      | { kind: "global"; entry: GlobalResult },
  ) {
    if (item.kind === "userModeAction") {
      setActionSelection({ entry: item.entry, generation });
      return;
    }
    // A dispatched command owns its destination. Do not restore old source
    // selection even if it happens to leave the previous host focused.
    if (origin.current?.renderedSelection)
      origin.current = { ...origin.current, renderedSelection: null };
    onOpenChange(false);
    // Let the dialog finish closing first so focus restoration can't fight
    // with whatever the action opens (popovers, dialogs, focused inputs).
    setTimeout(() => {
      if (item.kind === "builtin") dispatchAction(item.actionId);
      else if (item.kind === "dashboard")
        dispatchDashboardPaletteEntry(item.entry);
      else if (item.kind === "global")
        void navigateSearch(client, item.entry.target);
      else void dispatchRepositoryRouteEntry(item.entry);
    }, 0);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setCursor(stepHighlight(active, items.length, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor(stepHighlight(active, items.length, -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (highlighted) run(highlighted);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={popupRef}
        className={cn(PALETTE_DIALOG_CLASS, "sm:max-w-[42rem]")}
        showCloseButton={false}
        initialFocus={inputRef}
        finalFocus={finalFocus}
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        {open && actionEntry ? (
          <UserModeActionForm
            key={userModeActionKey(actionEntry)}
            entry={actionEntry}
            onBack={() => {
              setActionSelection(null);
              requestAnimationFrame(() => inputRef.current?.focus());
            }}
          />
        ) : (
          <>
            <div className="shrink-0 border-b p-2">
              <Input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlight(0);
                  setHighlightKey(null);
                }}
                onKeyDown={onKeyDown}
                placeholder={t(
                  "Search repositories, work, settings, commands…",
                )}
                aria-label="Search commands"
                aria-describedby="global-search-scope"
              />
              <div
                id="global-search-scope"
                className="px-1 pt-2 text-[11px] text-muted-foreground"
                aria-live="polite"
              >
                {t(
                  "Search added repositories and connected accounts. Remote work search covers titles, descriptions and metadata; content is current committed files. Some sources and results are limited.",
                )}
                {global.pending && (
                  <span className="ml-2 text-foreground">
                    {t("Searching…")}
                  </span>
                )}
                {global.partial && (
                  <span className="ml-2">{t("Partial results")}</span>
                )}
                <details className="inline-block ml-2 align-top">
                  <summary className="cursor-pointer">
                    {t("Search coverage")}
                  </summary>
                  <span className="block max-w-md py-1">
                    {t(
                      "Search local HEAD file paths and text, paged commit messages and changes, hydrated local sessions, and GitHub/GitLab work titles and descriptions. Optional discussion search reads bounded provider comment pages. Bitbucket remote issues, full Bitbucket remote history, external CLI transcripts, all historical file bodies, and unsupported or oversized sources are not covered.",
                    )}
                  </span>
                </details>
                {query.trim().length >= 2 && (
                  <label className="ml-2 cursor-pointer inline-flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={discussions}
                      onChange={(event) => setDiscussions(event.target.checked)}
                    />
                    {t("Include remote discussions (slower)")}
                  </label>
                )}
                {global.moreMatches && (
                  <button
                    type="button"
                    className="ml-2 underline text-foreground"
                    onClick={global.showMoreMatches}
                  >
                    {t("Show more matches")}
                  </button>
                )}
                {global.moreLocal && (
                  <button
                    type="button"
                    className="ml-2 underline text-foreground"
                    onClick={global.continueLocal}
                  >
                    {t("Search additional local history and changes")}
                  </button>
                )}
                {global.moreRemote && (
                  <button
                    type="button"
                    className="ml-2 underline text-foreground"
                    onClick={global.continueRemote}
                  >
                    {t("Search additional remote pages")}
                  </button>
                )}
                {global.failures > 0 && (
                  <span className="ml-2 text-destructive">
                    {t("Some sources could not be read.")}
                  </span>
                )}
              </div>
            </div>
            {items.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground break-all">
                {global.pending
                  ? t("Searching…")
                  : t("No matching commands here.")}
              </p>
            ) : (
              <ul ref={listRef} className="min-h-0 flex-1 overflow-y-auto py-1">
                {items.map((action, index) => {
                  const binding =
                    action.kind === "builtin"
                      ? bindings.get(action.actionId)
                      : null;
                  const aliases =
                    action.kind === "builtin"
                      ? effectiveAliases(overrides, action.actionId)
                      : [];
                  const groupStart =
                    action.kind === "global" &&
                    (index === 0 ||
                      items[index - 1]?.kind !== "global" ||
                      items[index - 1]?.category !== action.category);
                  return (
                    <Fragment key={action.key}>
                      {groupStart && (
                        <li className="px-3 pt-2 pb-1 font-medium text-[11px] text-muted-foreground">
                          {t(action.category)}
                        </li>
                      )}
                      <li>
                        <button
                          type="button"
                          data-highlighted={index === active || undefined}
                          className={cn(
                            "flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs",
                            index === active
                              ? "bg-accent text-accent-foreground"
                              : "hover:bg-muted/60",
                          )}
                          onMouseMove={() => setCursor(index)}
                          onClick={() => run(action)}
                        >
                          <span className="min-w-0 flex-1 truncate">
                            {action.label}
                            {action.kind === "global" && (
                              <span className="block truncate text-[11px] text-muted-foreground">
                                {action.entry.detail}
                              </span>
                            )}
                          </span>
                          <span
                            title={
                              action.kind === "extensionRoute"
                                ? action.category
                                : undefined
                            }
                            className={cn(
                              "text-[11px] text-muted-foreground",
                              action.kind !== "builtin"
                                ? "max-w-[55%] min-w-0 truncate"
                                : "shrink-0",
                            )}
                          >
                            {action.category}
                          </span>
                          {(binding || aliases.length > 0) && (
                            <kbd
                              title={[binding, ...aliases]
                                .filter((b): b is string => !!b)
                                .map(formatBinding)
                                .join(" / ")}
                              className="max-w-[40%] shrink-0 truncate rounded-none border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                            >
                              {[binding, ...aliases]
                                .filter((b): b is string => !!b)
                                .map(formatBinding)
                                .join(" / ")}
                            </kbd>
                          )}
                        </button>
                      </li>
                    </Fragment>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
