import { type KeyboardEvent, type ReactNode, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { hasChordModifier } from "@/lib/hotkeys/binding";
import { useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { flattenPathTree } from "@/lib/path-tree";

type FilePath = { path: string };

/** Changed leaves keep the tree's order, including when its folders are closed. */
export function PrChangedFilesNav({
  files,
  treeFiles,
  currentPath,
  onSelectPath,
  disabled = false,
  historyControls,
  onHistory,
}: {
  files: readonly FilePath[];
  treeFiles?: readonly FilePath[];
  currentPath: string | null;
  onSelectPath: (path: string) => void;
  disabled?: boolean;
  historyControls?: ReactNode;
  onHistory?: (direction: "back" | "forward") => void;
}) {
  const paths = useMemo(
    () =>
      flattenPathTree(
        [...(treeFiles ?? files)],
        (file) => file.path,
        new Set<string>(),
      ).flatMap((row) => (row.kind === "leaf" ? [row.item.path] : [])),
    [files, treeFiles],
  );
  const changedPaths = useMemo(
    () => new Set(files.map((file) => file.path)),
    [files],
  );
  const currentIndex = currentPath === null ? -1 : paths.indexOf(currentPath);
  let previousPath: string | null = null;
  let nextPath: string | null = null;
  for (const [index, path] of paths.entries()) {
    if (!changedPaths.has(path)) continue;
    if (currentIndex < 0) {
      previousPath = path;
      nextPath ??= path;
    } else if (index < currentIndex) previousPath = path;
    else if (index > currentIndex) nextPath ??= path;
  }

  function selectPrevious() {
    if (disabled || previousPath === null) return;
    onSelectPath(previousPath);
  }
  function selectNext() {
    if (disabled || nextPath === null) return;
    onSelectPath(nextPath);
  }

  useHotkeyAction(
    "pr-previous-changed-file",
    selectPrevious,
    !disabled && previousPath !== null,
  );
  useHotkeyAction(
    "pr-next-changed-file",
    selectNext,
    !disabled && nextPath !== null,
  );

  function handleNavigationKey(event: KeyboardEvent<HTMLSpanElement>) {
    if (
      disabled ||
      event.defaultPrevented ||
      event.nativeEvent.isComposing ||
      event.getModifierState("AltGraph") ||
      hasChordModifier(event) ||
      event.shiftKey ||
      !event.currentTarget.contains(document.activeElement) ||
      event.currentTarget.closest("[inert], [hidden], [aria-hidden=true]")
    )
      return;
    // The local navigation cluster owns these keys only when it or one of its
    // four buttons has keyboard focus. Never listen on the tree, editor, or
    // window: their arrow/caret and custom keyboard bindings stay intact.
    if (
      event.target !== event.currentTarget &&
      (!(event.target instanceof HTMLElement) ||
        !event.target.closest("button"))
    )
      return;
    const direction =
      event.key === "ArrowUp"
        ? selectPrevious
        : event.key === "ArrowDown"
          ? selectNext
          : event.key === "ArrowLeft" && onHistory
            ? () => onHistory("back")
            : event.key === "ArrowRight" && onHistory
              ? () => onHistory("forward")
              : null;
    if (!direction) return;
    event.preventDefault();
    if (event.repeat) return;
    // A move can disable the button that originally held focus at a boundary.
    // Keep a stable focus target, including when the list is re-filtered.
    event.currentTarget.focus({ preventScroll: true });
    direction();
  }

  const changedControls = (
    <span
      role="group"
      aria-label="Changed file navigation"
      className="inline-flex shrink-0 items-center gap-1"
    >
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Previous changed file"
        title="Previous changed file"
        disabled={disabled || previousPath === null}
        onClick={selectPrevious}
      >
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 3h6l3 3v14H5zM11 3v4h4M17 18V8m0 0-3 3m3-3 3 3" />
        </svg>
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Next changed file"
        title="Next changed file"
        disabled={disabled || nextPath === null}
        onClick={selectNext}
      >
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 3h6l3 3v14H5zM11 3v4h4M17 8v10m0 0-3-3m3 3 3-3" />
        </svg>
      </Button>
    </span>
  );
  return historyControls ? (
    <span
      role="group"
      tabIndex={disabled ? -1 : 0}
      aria-label="File navigation"
      aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight"
      aria-disabled={disabled || undefined}
      title="File navigation: ↑ / ↓ changed files, ← / → file history"
      className="review-workbench-file-navigation inline-flex shrink-0 items-center gap-1 rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      onKeyDown={handleNavigationKey}
    >
      {historyControls}
      <span aria-hidden className="mx-0.5 h-3.5 w-px shrink-0 bg-border" />
      {changedControls}
    </span>
  ) : (
    changedControls
  );
}
