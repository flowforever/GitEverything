import {
  CaretDoubleDownIcon,
  CaretDoubleUpIcon,
  CaretDownIcon,
  CaretRightIcon,
  CrosshairSimpleIcon,
  FolderIcon,
} from "@phosphor-icons/react";
import type { CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ReviewFileIcon } from "@/features/pulls/ReviewFileIcon";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";

// One visual row contract for MR/Commit review trees and the working tree.
// Selection, Git mutations and keyboard semantics remain owned by their views.
export function fileTreeRowClass(selected: boolean) {
  return cn(
    "relative flex h-7 w-full min-w-0 items-center gap-1.5 whitespace-nowrap px-2 text-left font-sans text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
    selected
      ? "rounded-md bg-primary/10 font-semibold text-primary"
      : "text-foreground hover:bg-muted/60",
  );
}

export function fileTreeRowStyle(depth: number): CSSProperties {
  return {
    paddingInlineStart: `calc(8px + min(${Math.min(depth, 4) * 10}px, 9cqi))`,
  };
}

export function FileTreeGuides({ depth }: { depth: number }) {
  const visible = Math.min(depth, 4);
  return Array.from({ length: visible }, (_, level) => (
    <span
      key={`guide-${level}`}
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 border-s border-border/60"
      style={{
        insetInlineStart: `calc(10px + min(${level * 10}px, ${(level * 9) / visible}cqi))`,
      }}
    />
  ));
}

export function FileTreeFolderGlyph({ expanded }: { expanded: boolean }) {
  const Caret = expanded ? CaretDownIcon : CaretRightIcon;
  return (
    <>
      <Caret
        aria-hidden="true"
        className="size-3 shrink-0 text-muted-foreground"
      />
      <FolderIcon
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
    </>
  );
}

export function FileTreeFileGlyph({ path }: { path: string }) {
  return (
    <>
      <span
        aria-hidden="true"
        className="size-3 shrink-0 @max-[220px]/review-file-tree:hidden"
      />
      <ReviewFileIcon path={path} />
    </>
  );
}

export function FileTreeName({ label }: { label: string }) {
  const dot = label.lastIndexOf(".");
  const suffix = dot > 0 && label.length - dot <= 10 ? label.slice(dot) : "";
  return (
    <span
      aria-hidden="true"
      data-file-tree-name
      className="flex min-w-0 flex-1"
    >
      <span className="min-w-0 truncate">
        {suffix ? label.slice(0, -suffix.length) : label}
      </span>
      {suffix && (
        <span className="max-w-[45%] shrink-0 truncate">{suffix}</span>
      )}
    </span>
  );
}

export function FileTreeDirectoryActions({
  tree,
  hasFolders,
  canCollapse,
  onToggle,
  canReveal,
  onReveal,
}: {
  tree: boolean;
  hasFolders: boolean;
  canCollapse: boolean;
  onToggle: () => void;
  canReveal: boolean;
  onReveal: () => void;
}) {
  const t = useT();
  const toggleLabel = t(
    canCollapse ? "Collapse all directories" : "Expand all directories",
  );
  const revealLabel = t("Reveal current file");
  const DirectoryIcon = canCollapse ? CaretDoubleUpIcon : CaretDoubleDownIcon;
  return (
    <>
      {tree && hasFolders && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label={toggleLabel}
                onClick={onToggle}
              >
                <DirectoryIcon aria-hidden />
              </Button>
            }
          />
          <TooltipContent>{toggleLabel}</TooltipContent>
        </Tooltip>
      )}
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={revealLabel}
              disabled={!canReveal}
              onClick={onReveal}
            >
              <CrosshairSimpleIcon aria-hidden />
            </Button>
          }
        />
        <TooltipContent>{revealLabel}</TooltipContent>
      </Tooltip>
    </>
  );
}
