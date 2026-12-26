import {
  CaretDoubleDownIcon,
  CaretDoubleUpIcon,
  CaretDownIcon,
  CaretRightIcon,
  CrosshairSimpleIcon,
} from "@phosphor-icons/react";
import type { CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ReviewFileIcon,
  ReviewFolderIcon,
} from "@/features/pulls/ReviewFileIcon";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";

// One visual row contract for MR/Commit review trees and the working tree.
// Selection, Git mutations and keyboard semantics remain owned by their views.
export function fileTreeRowClass(selected: boolean) {
  return cn(
    "relative flex h-7 w-full min-w-0 items-center gap-1.5 @max-[220px]/review-file-tree:gap-1 whitespace-nowrap px-2 text-left font-sans text-xs outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
    selected
      ? "rounded-md bg-primary/10 font-semibold text-primary"
      : "text-foreground hover:bg-muted/60",
  );
}

export function fileTreeMaxDepth(rows: readonly { depth: number }[]): number {
  return rows.reduce((max, row) => Math.max(max, row.depth), 0);
}

function fileTreeIndent(depth: number, maxDepth: number) {
  const budget = (depth * 18) / Math.max(4, maxDepth);
  return `min(${depth * 12}px, ${budget}cqi)`;
}

export function fileTreeRowStyle(
  depth: number,
  maxDepth: number,
): CSSProperties {
  // Share one step across the whole tree, including in narrow panes. Budget
  // indentation proportionally rather than flattening deeper levels at a cap.
  return {
    paddingInlineStart: `calc(8px + ${fileTreeIndent(depth, maxDepth)})`,
  };
}

export function FileTreeGuides({
  depth,
  maxDepth,
}: {
  depth: number;
  maxDepth: number;
}) {
  // Guides sit in the center of each ancestor's indent lane, so they cannot
  // cross a child icon even when a narrow pane scales the indentation down.
  return Array.from({ length: depth }, (_, level) => (
    <span
      key={level}
      aria-hidden="true"
      data-file-tree-guide
      className="pointer-events-none absolute inset-y-0 border-s border-border/60"
      style={{
        insetInlineStart: `calc(8px + ${fileTreeIndent(level + 0.5, maxDepth)})`,
      }}
    />
  ));
}

const TREE_CARET_SLOT =
  "size-3 shrink-0 @max-[220px]/review-file-tree:size-2.5";

export function FileTreeFolderGlyph({ expanded }: { expanded: boolean }) {
  const Caret = expanded ? CaretDownIcon : CaretRightIcon;
  return (
    <>
      <Caret
        aria-hidden="true"
        className={cn(TREE_CARET_SLOT, "text-muted-foreground")}
      />
      <ReviewFolderIcon expanded={expanded} />
    </>
  );
}

export function FileTreeFileGlyph({
  path,
  tree,
}: {
  path: string;
  tree: boolean;
}) {
  return (
    <>
      <span
        aria-hidden="true"
        className={cn(
          TREE_CARET_SLOT,
          !tree && "@max-[220px]/review-file-tree:hidden",
        )}
      />
      <ReviewFileIcon path={path} />
    </>
  );
}

export function FileTreeName({
  label,
  title,
  ariaHidden = true,
  className,
}: {
  label: string;
  title?: string;
  ariaHidden?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden={ariaHidden || undefined}
      data-file-tree-name
      className={cn("min-w-0 flex-1 truncate", className)}
      title={title}
    >
      {label}
    </span>
  );
}

/** A stable, compact indicator for a directory's changed descendants. */
export function FileTreeChangedCount({ count }: { count: number }) {
  const t = useT();
  if (count < 1) return null;
  return (
    <span
      data-changed-folder-count={count}
      aria-hidden="true"
      title={`${t("Changed files")}: ${count}`}
      className="shrink-0 rounded-md bg-primary/10 px-1.5 text-[10px] font-semibold leading-4 text-primary tabular-nums"
    >
      {count}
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
