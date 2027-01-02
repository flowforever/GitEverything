import {
  CaretDownIcon,
  CheckIcon,
  MagnifyingGlassIcon,
} from "@phosphor-icons/react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { AgentKind } from "@/lib/ai/agent";
import { modelPickerEmptyText, useAgentModels } from "@/lib/ai/models";
import { EFFORT_LEVEL_LABELS, EFFORT_LEVELS } from "@/lib/ai/review-effort";
import { cn } from "@/lib/utils";

const levels = [
  { value: "", label: "Default" },
  ...EFFORT_LEVELS.map((value) => ({
    value,
    label: EFFORT_LEVEL_LABELS[value],
  })),
];

/** A single anchored menu, with independent model and effort values. Model
 * search is local until the user picks a row or explicitly applies a custom ID.
 * Merely opening the menu never overwrites a session/preference. */
export function ChatModelEffortPicker({
  agent,
  model,
  effort,
  active,
  onModelChange,
  onEffortChange,
}: {
  agent: AgentKind;
  model: string;
  effort: string;
  active: boolean;
  onModelChange: (model: string) => void;
  onEffortChange: (effort: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const group = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const catalog = useAgentModels(agent, { enabled: open && active });
  const models = catalog.data?.models ?? [];
  const filtered = models.filter((id) =>
    id.toLowerCase().includes(query.toLowerCase()),
  );
  const options = [...new Set([...(model ? [model] : []), ...filtered])];
  const selectedEffort =
    levels.find((level) => level.value === effort)?.label ?? effort;
  const displayModel = model || "Default model";
  const custom = query.trim();
  const chooseModel = (next: string) => {
    onModelChange(next);
    setQuery("");
  };
  return (
    <Popover
      open={open && active}
      onOpenChange={(next) => {
        setOpen(next);
        setQuery("");
      }}
    >
      <PopoverTrigger
        render={
          <Button
            ref={triggerRef}
            type="button"
            variant="ghost"
            size="xs"
            disabled={!active}
            aria-label="Model and reasoning effort"
            title={`${displayModel} · ${selectedEffort}`}
            className="min-w-0 max-w-full flex-1 justify-end gap-1 rounded-lg px-1.5 text-muted-foreground"
          />
        }
      >
        <span className="min-w-0 truncate">{displayModel}</span>
        <span aria-hidden className="shrink-0">
          ·
        </span>
        <span className="shrink-0">{selectedEffort}</span>
        <CaretDownIcon aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        finalFocus={(kind) => (kind === "keyboard" ? triggerRef.current : true)}
        className="w-80 rounded-xl p-3 gap-3"
      >
        <PopoverTitle>Model &amp; effort</PopoverTitle>
        <section aria-label="Model" className="min-w-0 space-y-1.5">
          <p className="font-medium text-muted-foreground">Model</p>
          <div className="flex items-center gap-2 rounded-md border px-2">
            <MagnifyingGlassIcon
              aria-hidden
              className="shrink-0 text-muted-foreground"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search models or enter custom ID"
              placeholder="Search models…"
              className="h-8 w-full min-w-0 bg-transparent outline-none"
            />
          </div>
          <div className="max-h-44 overflow-y-auto space-y-0.5">
            <button
              type="button"
              aria-pressed={!model}
              onClick={() => chooseModel("")}
              className={cn(
                "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring",
                !model && "bg-accent text-accent-foreground",
              )}
            >
              Default model{!model && <CheckIcon aria-hidden />}
            </button>
            {options.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === model}
                title={id}
                onClick={() => chooseModel(id)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring",
                  id === model && "bg-accent text-accent-foreground",
                )}
              >
                <span className="min-w-0 truncate">{id}</span>
                {id === model && <CheckIcon aria-hidden className="shrink-0" />}
              </button>
            ))}
            {custom && !models.includes(custom) && custom !== model && (
              <button
                type="button"
                onClick={() => chooseModel(custom)}
                className="w-full rounded-md px-2 py-1.5 text-left break-all hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
              >
                Use custom ID: {custom}
              </button>
            )}
            {options.length === 0 && !custom && (
              <p role="status" className="px-2 py-1.5 text-muted-foreground">
                {modelPickerEmptyText(catalog.isFetching)}
              </p>
            )}
          </div>
          {!catalog.data?.live && (
            <p className="text-[11px] text-muted-foreground">
              Provider suggestions · custom IDs supported
            </p>
          )}
        </section>
        <fieldset className="min-w-0 border-t pt-2">
          <legend className="font-medium text-muted-foreground">
            Reasoning effort
          </legend>
          <div className="grid grid-cols-5 gap-0.5 mt-1.5 max-h-32 overflow-y-auto">
            {levels.map(({ value, label }) => (
              <label key={label} className="min-w-0 cursor-pointer">
                <input
                  className="peer sr-only"
                  type="radio"
                  name={group}
                  value={value}
                  checked={effort === value}
                  onChange={() => onEffortChange(value)}
                />
                <span className="block rounded-md px-1 py-1.5 text-center text-[11px] hover:bg-muted peer-checked:bg-accent peer-checked:text-accent-foreground peer-checked:font-semibold peer-focus-visible:outline-2 peer-focus-visible:outline-ring">
                  {label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      </PopoverContent>
    </Popover>
  );
}
