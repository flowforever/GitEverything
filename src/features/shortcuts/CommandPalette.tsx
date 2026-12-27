import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { recordDiagnostic } from "@/lib/diagnostics";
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

/** Capture the origin synchronously, before the dialog moves focus to search. */
export function useCommandPalette() {
  const [open, onOpenChange] = useState(false);
  const origin = useRef<HTMLElement | null>(null);
  function show() {
    if (open) return;
    recordDiagnostic("command_palette_open_started");
    const active = document.activeElement;
    origin.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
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
  origin: React.RefObject<HTMLElement | null>;
}) {
  const available = useAvailableActions();
  const bindings = useEffectiveBindings();
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  function finalFocus() {
    function skip() {
      recordDiagnostic("command_palette_focus_restore_skipped");
      return false as const;
    }
    const target = origin.current;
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
    return target;
  }

  // Fresh search every time the palette opens.
  useSeedOnOpen(open, () => {
    setQuery("");
    setHighlight(0);
  });

  const tokens = queryTokens(query);
  const items = ACTIONS.filter((a) => {
    if (a.id === "command-palette" || !available.has(a.id)) return false;
    return matchesActionText(tokens, a.label, a.category);
  });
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

  function run(id: ActionId) {
    onOpenChange(false);
    // Let the dialog finish closing first so focus restoration can't fight
    // with whatever the action opens (popovers, dialogs, focused inputs).
    setTimeout(() => dispatchAction(id), 0);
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
      if (highlighted) run(highlighted.id);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={popupRef}
        className={PALETTE_DIALOG_CLASS}
        showCloseButton={false}
        initialFocus={inputRef}
        finalFocus={finalFocus}
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <div className="shrink-0 border-b p-2">
          <Input
            ref={inputRef}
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
              const binding = bindings.get(action.id);
              return (
                <li key={action.id}>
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
                    onClick={() => run(action.id)}
                  >
                    <span className="min-w-0 flex-1 truncate">
                      {action.label}
                    </span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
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
