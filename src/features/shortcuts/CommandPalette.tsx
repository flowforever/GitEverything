import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  type DashboardPaletteEntry,
  dispatchDashboardPaletteEntry,
  useDashboardPaletteEntries,
} from "@/features/extensions/dashboard-palette";
import { formatBinding } from "@/lib/hotkeys/binding";
import {
  dispatchAction,
  useAvailableActions,
  useEffectiveBindings,
} from "@/lib/hotkeys/hotkeys";
import { ACTIONS, type ActionId } from "@/lib/hotkeys/registry";
import { matchesActionText, queryTokens } from "@/lib/hotkeys/search";
import { useSeedOnOpen } from "@/lib/use-seed-on-open";
import { cn } from "@/lib/utils";
import { PALETTE_DIALOG_CLASS } from "./palette-dialog";
import { clampHighlight, stepHighlight } from "./palette-highlight";

/**
 * Searchable list of every action that's runnable *right now* — actions
 * whose owning surface isn't mounted (or whose button would be disabled)
 * don't appear, so the palette can never do what the UI wouldn't allow.
 */
export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const available = useAvailableActions();
  const dashboardEntries = useDashboardPaletteEntries();
  const bindings = useEffectiveBindings();
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  // Fresh search every time the palette opens.
  useSeedOnOpen(open, () => {
    setQuery("");
    setHighlight(0);
  });

  const tokens = queryTokens(query);
  const items = [
    ...ACTIONS.filter((a) => {
      if (a.id === "command-palette" || !available.has(a.id)) return false;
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
  ];
  // The marker, Enter and the scroll read this ONE clamped cursor; the arrows
  // step from the same clamp inside stepHighlight. The list can shrink under
  // the open palette, and a raw index would leave Enter on an unmarked row.
  const active = clampHighlight(highlight, items.length);
  const highlighted = items[active];

  // Keep the highlighted row in view while arrowing through.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls to whichever row carries the highlight
  useEffect(() => {
    listRef.current
      ?.querySelector('[data-highlighted="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function run(
    item:
      | { kind: "builtin"; actionId: ActionId }
      | { kind: "dashboard"; entry: DashboardPaletteEntry },
  ) {
    onOpenChange(false);
    // Let the dialog finish closing first so focus restoration can't fight
    // with whatever the action opens (popovers, dialogs, focused inputs).
    setTimeout(() => {
      if (item.kind === "builtin") dispatchAction(item.actionId);
      else dispatchDashboardPaletteEntry(item.entry);
    }, 0);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlight(stepHighlight(highlight, items.length, 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlight(stepHighlight(highlight, items.length, -1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (highlighted) run(highlighted);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={PALETTE_DIALOG_CLASS} showCloseButton={false}>
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <div className="shrink-0 border-b p-2">
          <Input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlight(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Type a command…"
            aria-label="Search commands"
          />
        </div>
        {items.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground break-all">
            No matching commands here.
          </p>
        ) : (
          <ul ref={listRef} className="max-h-80 min-h-0 overflow-y-auto py-1">
            {items.map((action, index) => {
              const binding =
                action.kind === "builtin"
                  ? bindings.get(action.actionId)
                  : null;
              return (
                <li key={action.key}>
                  <button
                    type="button"
                    data-highlighted={index === active || undefined}
                    className={cn(
                      "flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs",
                      index === active
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-muted/60",
                    )}
                    onMouseMove={() => setHighlight(index)}
                    onClick={() => run(action)}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {action.label}
                    </span>
                    <span
                      className={cn(
                        "text-[11px] text-muted-foreground",
                        action.kind === "dashboard"
                          ? "max-w-[55%] min-w-0 truncate"
                          : "shrink-0",
                      )}
                    >
                      {action.category}
                    </span>
                    {binding && (
                      <kbd className="shrink-0 rounded-none border bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {formatBinding(binding)}
                      </kbd>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
