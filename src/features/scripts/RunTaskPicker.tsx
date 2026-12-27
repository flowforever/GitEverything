import { PlayIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { PALETTE_DIALOG_CLASS } from "@/features/shortcuts/palette-dialog";
import {
  clampHighlight,
  stepHighlight,
} from "@/features/shortcuts/palette-highlight";
import { clipTitle } from "@/lib/clip-title";
import { useRepoTaskContribution } from "@/lib/extensions/repo-task-adapter";
import { INTERPRETERS } from "@/lib/scripts/types";
import { useSeedOnOpen } from "@/lib/use-seed-on-open";
import { cn } from "@/lib/utils";

const INTERPRETER_LABELS: Record<string, string> = Object.fromEntries(
  INTERPRETERS.map((i) => [i.id, i.label]),
);

/**
 * The command-palette "Run a task…" picker: search the registered tasks and run
 * one. Hoisted at the repo level so it's reachable from any tab. Modeled on the
 * command palette (Dialog + filtered list + arrow/Enter).
 */
export function RunTaskPicker({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { search, prepareRequest } = useRepoTaskContribution();
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  useSeedOnOpen(open, () => {
    setQuery("");
    setHighlight(0);
  });

  const items = search(query);
  // The marker, Enter and the scroll read this ONE clamped cursor; the arrows
  // step from the same clamp inside stepHighlight. A repo switch or the
  // settled flip can shrink the list past a raw index and unmark Enter's row.
  const active = clampHighlight(highlight, items.length);
  const highlighted = items[active];

  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls to whichever row carries the highlight
  useEffect(() => {
    listRef.current
      ?.querySelector('[data-highlighted="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  function run(taskId: string) {
    const request = prepareRequest(taskId);
    onOpenChange(false);
    // Let the dialog close before Core confirmation. The adapter checks the
    // captured catalog and repo again when this deferred action runs.
    setTimeout(() => void request(), 0);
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
      <DialogContent className={PALETTE_DIALOG_CLASS} showCloseButton={false}>
        <DialogTitle className="sr-only">Run a task</DialogTitle>
        <div className="shrink-0 border-b p-2">
          <Input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlight(0);
            }}
            onKeyDown={onKeyDown}
            placeholder="Run a task…"
            aria-label="Search tasks"
          />
        </div>
        {items.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">
            No matching tasks.
          </p>
        ) : (
          <ul ref={listRef} className="max-h-80 min-h-0 overflow-y-auto py-1">
            {items.map((task, index) => (
              <li key={task.id}>
                <button
                  type="button"
                  data-highlighted={index === active || undefined}
                  className={cn(
                    "flex w-full items-start gap-2 px-3 py-1.5 text-left text-xs",
                    index === active
                      ? "bg-accent text-accent-foreground"
                      : "hover:bg-muted/60",
                  )}
                  onMouseMove={() => setHighlight(index)}
                  onClick={() => run(task.id)}
                >
                  <PlayIcon className="mt-px size-3.5 shrink-0 text-muted-foreground" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span
                      className="truncate"
                      onMouseEnter={clipTitle(task.name)}
                    >
                      {task.name}
                    </span>
                    {task.description !== "" && (
                      <span
                        className="truncate text-[11px] text-muted-foreground"
                        onMouseEnter={clipTitle(task.description)}
                      >
                        {task.description}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                    {INTERPRETER_LABELS[task.interpreter] ?? task.interpreter}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
