import { ChatCircleIcon } from "@phosphor-icons/react";
import type { Ref } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** One recognizable, icon-only control shared by every workspace Chat entry. */
export function WorkspaceChatToggle({
  ref,
  open,
  label,
  title,
  controls,
  keyshortcuts,
  onToggle,
  className,
}: {
  ref?: Ref<HTMLButtonElement>;
  open: boolean;
  label: string;
  title: string;
  controls?: string;
  keyshortcuts?: string;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <Button
      ref={ref}
      type="button"
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      aria-expanded={open}
      aria-pressed={open}
      aria-controls={controls}
      aria-keyshortcuts={keyshortcuts}
      title={title}
      className={cn("ge-workspace-chat-toggle", className)}
      onClick={onToggle}
    >
      <ChatCircleIcon aria-hidden />
    </Button>
  );
}
