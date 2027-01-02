import { ArrowDownIcon, ArrowUpIcon } from "@phosphor-icons/react";
import { type RefObject, useEffect, useEffectEvent, useState } from "react";
import { DisabledReasonButton } from "@/components/disabled-reason-button";
import { focusDiffChange, markedDiffRow } from "@/features/diff/row-focus";
import {
  findSharedViewport,
  viewportChangeRuns,
} from "@/features/diff/viewport-shared-bridge";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  eventToBinding,
  isEditableTarget,
  isTypeaheadKey,
  isTypeaheadTarget,
} from "@/lib/hotkeys/binding";
import { effectiveAliases } from "@/lib/hotkeys/default-binding";
import { shortcutAria, shortcutTitle } from "@/lib/hotkeys/hint";
import { useEffectiveBindings, useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useSettings } from "@/lib/settings/queries";
import { useUiStore } from "@/lib/stores/ui";

type SourceAnchor = { side: "old" | "new" | "markdown"; line: number };
type Change = {
  line: number;
  anchor: SourceAnchor;
  row: HTMLElement;
  reveal?: () => boolean;
};
type Changes = {
  runs: Change[];
  capped: boolean;
  loading: boolean;
  marked: number | null;
  markedContext?: boolean;
};

function sourceAnchor(row: HTMLElement): SourceAnchor | null {
  const boundarySide = row.dataset.geBoundarySide;
  const boundaryLine = Number(row.dataset.geBoundaryLine);
  if (
    (boundarySide === "old" || boundarySide === "new") &&
    Number.isSafeInteger(boundaryLine) &&
    boundaryLine > 0
  )
    return { side: boundarySide, line: boundaryLine };
  for (const side of ["old", "new"] as const) {
    const operator = side === "old" ? "-" : "+";
    if (
      !row.querySelector(
        `.diff-line-content-operator[data-operator="${operator}"]`,
      )
    )
      continue;
    const number = row.querySelector(
      `[data-line-${side}-num], .diff-line-${side}-num [data-line-num]`,
    );
    if (number?.closest("[inert],[data-ge-side-hidden]")) continue;
    const value =
      number?.getAttribute(`data-line-${side}-num`) ??
      number?.getAttribute("data-line-num");
    const line = value ? Number(value) : 0;
    if (Number.isSafeInteger(line) && line > 0) return { side, line };
  }
  return null;
}

/** The renderer's display indices join split sides and consecutive +/- rows.
 *  Source anchors keep the selected run stable across layout rebuilds. */
function readChanges(scope: HTMLElement, path?: string | null): Changes {
  const host =
    path === undefined
      ? scope
      : Array.from(scope.children).find(
          (node) =>
            node instanceof HTMLElement && node.dataset.reviewFlowPath === path,
        );
  if (!(host instanceof HTMLElement))
    return { runs: [], capped: false, loading: true, marked: null };
  const viewport = findSharedViewport(host);
  if (viewport) {
    const marked = viewport.marked();
    return {
      runs: viewportChangeRuns(viewport.model).map((receipt) => ({
        line: receipt.line.row,
        anchor: { side: receipt.line.side, line: receipt.line.line },
        row: viewport.host,
        reveal: () =>
          findSharedViewport(host) === viewport &&
          viewport.reveal(receipt, true),
      })),
      capped: false,
      loading: false,
      marked: marked?.line.row ?? null,
      markedContext: marked?.line.change === "context",
    };
  }
  const markdown = host.querySelector<HTMLElement>(
    "[data-markdown-comparison]",
  );
  if (markdown && !markdown.closest("[inert], [hidden], [aria-hidden=true]")) {
    const runs: Change[] = [];
    let wasChanged = false;
    let marked: number | null = null;
    for (const [index, row] of Array.from(
      markdown.querySelectorAll<HTMLElement>("[data-markdown-comparison-row]"),
    ).entries()) {
      const cell =
        row.querySelector<HTMLElement>("[data-markdown-change=added]") ??
        row.querySelector<HTMLElement>("[data-markdown-change=removed]");
      if (row.hasAttribute("data-markdown-nav-current")) marked = index;
      if (cell && !wasChanged)
        runs.push({
          line: index,
          anchor: { side: "markdown", line: index },
          row: cell,
        });
      wasChanged = cell !== null;
    }
    return { runs, capped: false, loading: false, marked };
  }
  const lines = new Map<
    number,
    { line: number; anchor: SourceAnchor | null; row: HTMLElement }
  >();
  const boundaries = new Set<number>();
  for (const row of host.querySelectorAll<HTMLElement>(
    "tr.diff-line[data-line][data-state]",
  )) {
    if (row.closest("[inert]")) continue;
    const index = row.dataset.line ?? "";
    if (row.dataset.state === "hunk") {
      const line = Number.parseInt(index, 10);
      if (Number.isFinite(line)) boundaries.add(line);
      continue;
    }
    if (row.dataset.state !== "diff" && row.dataset.state !== "plain") continue;
    const line = Number(index);
    if (!Number.isFinite(line)) continue;
    const anchor = sourceAnchor(row);
    const previous = lines.get(line);
    if (
      !previous ||
      (anchor &&
        (!previous.anchor ||
          (anchor.side === "old" && previous.anchor.side === "new")))
    )
      lines.set(line, { line, row, anchor });
  }
  const runs: Change[] = [];
  let previousLine: number | null = null;
  let previousChanged = false;
  for (const item of [...lines.values()].sort((a, b) => a.line - b.line)) {
    if (
      item.anchor &&
      (!previousChanged ||
        previousLine === null ||
        item.line !== previousLine + 1 ||
        boundaries.has(item.line))
    )
      runs.push({ line: item.line, anchor: item.anchor, row: item.row });
    previousLine = item.line;
    previousChanged = item.anchor !== null;
  }
  const capped = [...host.querySelectorAll("button")].some(
    (button) =>
      !button.closest("[inert]") &&
      button.textContent?.trim() === "Show full diff",
  );
  const loading = host.querySelector("[data-review-file-loading]") !== null;
  const focused = markedDiffRow(host);
  const marked = focused?.dataset.line;
  return {
    runs,
    capped,
    loading,
    marked: marked === undefined ? null : Number(marked),
    markedContext: focused?.querySelector("[data-gd-focus-plain]") != null,
  };
}

function targetChange(
  runs: Change[],
  cursor: SourceAnchor | null,
  next: boolean,
  marked: number | null,
  markedContext = false,
) {
  if (marked !== null) {
    const run = runs.findLastIndex((candidate) => candidate.line <= marked);
    return runs[run + (next ? 1 : markedContext ? 0 : -1)];
  }
  const index =
    cursor === null
      ? -1
      : runs.findIndex(
          (run) =>
            run.anchor.side === cursor.side && run.anchor.line === cursor.line,
        );
  return runs[index + (next ? 1 : -1)];
}

type ChangeFile = { path: string; displayPath?: string; sideLabel?: string };

export type ChangeFileNavigation = {
  previous?: ChangeFile;
  next?: ChangeFile;
  arrival: { path: string; forward: boolean } | null;
  open: (forward: boolean) => boolean;
  clearArrival: () => void;
};

const KEYBOARD_CONTROLS =
  "button, a[href], input, textarea, select, [contenteditable]:not([contenteditable=false]), [role=alertdialog], [role=button], [role=checkbox], [role=combobox], [role=dialog], [role=menu], [role=link], [role=listbox], [role=radio], [role=slider], [role=separator], [role=switch], [role=tab], [role=textbox], [inert]";

/** Scrolls only the shown file slot; comment editors stay mounted. */
export function PrChangesNav({
  contentRef,
  disabled,
  path,
  scrollToChange,
  keyboard,
  standalone = false,
}: {
  contentRef: RefObject<HTMLDivElement | null>;
  disabled: boolean;
  path?: string | null;
  scrollToChange?: (target: HTMLElement) => boolean;
  keyboard?: ChangeFileNavigation;
  standalone?: boolean;
}) {
  const bindings = useEffectiveBindings();
  const overrides = useSettings().data?.hotkeys;
  const [changes, setChanges] = useState<Changes>({
    runs: [],
    capped: false,
    loading: true,
    marked: null,
  });
  const [cursor, setCursor] = useState<SourceAnchor | null>(null);
  useEffect(() => {
    const host = contentRef.current;
    if (!host) return;
    const update = () => {
      const next = readChanges(host, path);
      setChanges((previous) =>
        previous.capped === next.capped &&
        previous.loading === next.loading &&
        previous.marked === next.marked &&
        previous.markedContext === next.markedContext &&
        previous.runs.length === next.runs.length &&
        previous.runs.every(
          (run, index) =>
            run.line === next.runs[index].line &&
            run.anchor.side === next.runs[index].anchor.side &&
            run.anchor.line === next.runs[index].anchor.line &&
            run.row === next.runs[index].row,
        )
          ? previous
          : next,
      );
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "inert",
        "data-line",
        "data-state",
        "data-operator",
        "data-line-num",
        "data-line-old-num",
        "data-line-new-num",
        "data-gd-focus-kind",
        "data-ge-boundary-side",
        "data-ge-boundary-line",
        "data-markdown-nav-current",
        "data-markdown-change",
        "data-qualified-pair-viewport",
        "data-viewport-mark",
      ],
    });
    return () => observer.disconnect();
  }, [contentRef, path]);

  const previous = targetChange(
    changes.runs,
    cursor,
    false,
    changes.marked,
    changes.markedContext,
  );
  const next = targetChange(
    changes.runs,
    cursor,
    true,
    changes.marked,
    changes.markedContext,
  );
  function reveal(target: Change, forward: boolean) {
    if (target.reveal) {
      if (!target.reveal()) return false;
      useUiStore.getState().noteUserInteraction();
      setCursor(target.anchor);
      return true;
    }
    if (scrollToChange && !scrollToChange(target.row)) return false;
    useUiStore.getState().noteUserInteraction();
    setCursor(target.anchor);
    if (!scrollToChange)
      target.row.scrollIntoView({ block: "center", inline: "nearest" });
    const markdownRow = target.row.closest("[data-markdown-comparison-row]");
    if (markdownRow) {
      const grid = markdownRow.closest("[data-markdown-comparison]");
      grid
        ?.querySelectorAll("[data-markdown-nav-current]")
        .forEach((node) => node.removeAttribute("data-markdown-nav-current"));
      markdownRow.setAttribute("data-markdown-nav-current", "");
    } else focusDiffChange(target.row, forward);
    return true;
  }

  function navigate(forward: boolean) {
    const host = contentRef.current;
    if (
      disabled ||
      !host ||
      host.closest("[inert], [hidden], [aria-hidden=true]")
    )
      return;
    if (keyboard?.arrival) keyboard.clearArrival();
    const { runs, marked, markedContext } = readChanges(host, path);
    const target = targetChange(runs, cursor, forward, marked, markedContext);
    recordDiagnostic("review_change_navigation_started");
    recordDiagnostic(
      target && reveal(target, forward)
        ? "review_change_navigation_landed"
        : "review_change_navigation_boundary",
    );
  }

  const landKeyboardArrival = useEffectEvent((rendered: Changes) => {
    // Rows can mount a paint after their loading marker has gone away.
    if (disabled || !keyboard?.arrival || !rendered.runs.length) return;
    const target = keyboard.arrival.forward
      ? rendered.runs[0]
      : rendered.runs.at(-1);
    if (target && reveal(target, keyboard.arrival.forward))
      keyboard.clearArrival();
  });
  const arrival = keyboard?.arrival;
  useEffect(() => {
    if (arrival && !disabled) landKeyboardArrival(changes);
  }, [arrival, changes, disabled]);

  const onViewerKey = useEffectEvent((event: KeyboardEvent) => {
    const host = contentRef.current;
    if (
      !host ||
      disabled ||
      event.defaultPrevented ||
      host.closest("[inert], [hidden], [aria-hidden=true]")
    )
      return;
    if (
      event.isComposing ||
      event.getModifierState("AltGraph") ||
      !(event.target instanceof Element) ||
      event.target.closest(KEYBOARD_CONTROLS + ", [data-flow-current=false]") ||
      host.querySelector("[data-diff-line-widget]")
    )
      return;
    const chord = eventToBinding(event);
    if (
      isEditableTarget(event.target) ||
      (chord !== null &&
        isTypeaheadTarget(event.target) &&
        isTypeaheadKey(chord))
    )
      return;
    const forward =
      chord !== null &&
      [
        bindings.get("diff-next-change"),
        ...effectiveAliases(overrides, "diff-next-change"),
      ].includes(chord);
    const backward =
      chord !== null &&
      [
        bindings.get("diff-previous-change"),
        ...effectiveAliases(overrides, "diff-previous-change"),
      ].includes(chord);
    if (!forward && !backward) return;
    const selection = document.getSelection();
    if (
      selection &&
      !selection.isCollapsed &&
      host.contains(selection.anchorNode)
    )
      return;
    const { runs, loading, marked, markedContext } = readChanges(host, path);
    if (!runs.length && !loading) return;
    // At a boundary, keep the current file; repeated presses never open another.
    event.preventDefault();
    if (event.repeat || (loading && !runs.length)) return;
    if (keyboard?.arrival) keyboard.clearArrival();
    const target =
      cursor === null && marked === null && !forward
        ? runs.at(-1)
        : targetChange(runs, cursor, forward, marked, markedContext);
    recordDiagnostic("review_change_navigation_started");
    recordDiagnostic(
      target && reveal(target, forward)
        ? "review_change_navigation_landed"
        : "review_change_navigation_boundary",
    );
  });

  useEffect(() => {
    const host = contentRef.current;
    if (!host) return;
    const keydown = (event: KeyboardEvent) => onViewerKey(event);
    host.addEventListener("keydown", keydown);
    return () => host.removeEventListener("keydown", keydown);
  }, [contentRef]);

  useHotkeyAction(
    "diff-previous-change",
    () => navigate(false),
    !standalone && !disabled && previous !== undefined,
  );
  useHotkeyAction(
    "diff-next-change",
    () => navigate(true),
    !standalone && !disabled && next !== undefined,
  );
  const wait = "Wait for the file to finish opening.";
  const nextReason = disabled
    ? wait
    : changes.capped
      ? "More changes are hidden. Choose Show full diff to navigate them."
      : "No next change.";

  return (
    <span
      role="group"
      aria-label="Change navigation"
      className="inline-flex shrink-0 items-center gap-0.5"
    >
      <DisabledReasonButton
        variant="ghost"
        size="icon-xs"
        aria-label="Previous change"
        title={shortcutTitle(
          "Previous change",
          bindings.get("diff-previous-change"),
        )}
        aria-keyshortcuts={
          [
            shortcutAria(bindings.get("diff-previous-change")),
            ...effectiveAliases(overrides, "diff-previous-change").map(
              shortcutAria,
            ),
          ]
            .filter(Boolean)
            .join(" ") || undefined
        }
        disabled={disabled || previous === undefined}
        reason={disabled ? wait : "No previous change."}
        onClick={() => navigate(false)}
      >
        <ArrowUpIcon aria-hidden />
      </DisabledReasonButton>
      <DisabledReasonButton
        variant="ghost"
        size="icon-xs"
        aria-label="Next change"
        title={shortcutTitle("Next change", bindings.get("diff-next-change"))}
        aria-keyshortcuts={
          [
            shortcutAria(bindings.get("diff-next-change")),
            ...effectiveAliases(overrides, "diff-next-change").map(
              shortcutAria,
            ),
          ]
            .filter(Boolean)
            .join(" ") || undefined
        }
        disabled={disabled || next === undefined}
        reason={nextReason}
        onClick={() => navigate(true)}
      >
        <ArrowDownIcon aria-hidden />
      </DisabledReasonButton>
      <span role="status" className="sr-only" />
    </span>
  );
}
