import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { useT } from "@/lib/i18n/runtime";
import type { PrFileVisit } from "./usePrFileHistory";

export function PrFileHistoryButton({
  direction,
  disabled,
  reason,
  history,
  cursor,
  onStep,
  onJump,
}: {
  direction: "back" | "forward";
  disabled: boolean;
  reason?: string;
  history: readonly PrFileVisit[];
  cursor: number;
  onStep: () => void;
  onJump: (index: number, expected: PrFileVisit) => void;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const longPress = useRef(false);
  const timer = useRef(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  function cancelHold() {
    window.clearTimeout(timer.current);
    start.current = null;
  }
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    if (disabled) {
      window.clearTimeout(timer.current);
      setOpen(false);
      longPress.current = false;
    }
  }, [disabled]);

  const indices: number[] = [];
  const step = direction === "back" ? -1 : 1;
  for (let i = cursor + step; i >= 0 && i < history.length; i += step)
    indices.push(i);
  const label =
    direction === "back"
      ? t("Back in file history")
      : t("Forward in file history");
  const menuLabel =
    direction === "back" ? t("Back history") : t("Forward history");
  function show() {
    if (!disabled && indices.length) setOpen(true);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next, details) => {
        // Trigger presses are single-step actions; only our explicit hold or
        // context-menu handler opens the controlled popover.
        if (details.reason !== "trigger-press") setOpen(next);
      }}
    >
      <PopoverTrigger
        render={
          <DisabledReasonButton
            variant="ghost"
            size="icon-xs"
            aria-label={label}
            title={label}
            disabled={disabled}
            reason={reason}
          />
        }
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerDown={(event) => {
          if (disabled || event.button !== 0) return;
          cancelHold();
          longPress.current = false;
          start.current = { x: event.clientX, y: event.clientY };
          timer.current = window.setTimeout(() => {
            longPress.current = true;
            show();
          }, 450);
        }}
        onPointerMove={(event) => {
          const origin = start.current;
          if (
            origin &&
            Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 7
          )
            cancelHold();
        }}
        onPointerUp={cancelHold}
        onPointerCancel={cancelHold}
        onPointerLeave={cancelHold}
        onContextMenu={(event) => {
          if (disabled) return;
          event.preventDefault();
          event.stopPropagation();
          cancelHold();
          show();
        }}
        onKeyDown={(event) => {
          if (!disabled && event.altKey && event.key === "ArrowDown") {
            event.preventDefault();
            event.stopPropagation();
            event.preventBaseUIHandler();
            show();
          }
        }}
        onClick={(event) => {
          event.preventBaseUIHandler();
          cancelHold();
          if (disabled) return;
          if (longPress.current) {
            longPress.current = false;
            event.preventDefault();
            return;
          }
          if (open) {
            setOpen(false);
            return;
          }
          onStep();
        }}
      >
        {direction === "back" ? (
          <CaretLeftIcon aria-hidden />
        ) : (
          <CaretRightIcon aria-hidden />
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-1 p-2">
        <PopoverHeader className="px-1">
          <PopoverTitle className="text-xs">{menuLabel}</PopoverTitle>
        </PopoverHeader>
        <div className="max-h-[min(40vh,260px)] space-y-0.5 overflow-y-auto overscroll-contain">
          {indices.map((index) => {
            const visit = history[index];
            return (
              <Button
                key={index}
                variant="ghost"
                size="sm"
                className="w-full min-w-0 justify-start rounded-md px-2 text-left"
                title={visit.path}
                onClick={() => {
                  setOpen(false);
                  onJump(index, visit);
                }}
              >
                <span className="min-w-0 truncate font-mono text-xs">
                  {visit.path}
                </span>
              </Button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
