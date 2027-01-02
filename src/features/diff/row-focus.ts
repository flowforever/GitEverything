import { type RefObject, useEffect, useRef } from "react";
import { useT } from "@/lib/i18n/runtime";

const ROW = "tr.diff-line[data-line]";
const GUTTER = ".diff-line-num, .diff-line-old-num, .diff-line-new-num";
const HOST = "[data-gd-diff-row-focus]";
const EVENT = "gd-diff-change-landing";
const ACTIVE = "[data-gd-focus-kind]";
type Side = "old" | "new";
type Direction = 1 | -1;
type Pick = { line: number; side: Side; kind: "click" | "change" };
type Row = {
  row: HTMLElement;
  cell: HTMLElement;
  line: number;
  side: Side;
  index: number;
  changed: boolean;
};

export function focusDiffChange(row: HTMLElement, forward: boolean) {
  row.dispatchEvent(
    new CustomEvent(EVENT, { bubbles: true, detail: forward ? 1 : -1 }),
  );
}

export function markedDiffRow(host: Element): HTMLElement | null {
  return (
    Array.from(host.querySelectorAll(ACTIVE))
      .find((cell) => !cell.closest("[inert]"))
      ?.closest<HTMLElement>(ROW) ?? null
  );
}

function entries(row: HTMLElement, split: boolean): Row[] {
  if (row.dataset.state !== "diff" && row.dataset.state !== "plain") return [];
  const result: Row[] = [];
  for (const cell of row.querySelectorAll<HTMLElement>(GUTTER)) {
    if (cell.closest("[inert],[data-ge-side-hidden]")) continue;
    const unified = cell.matches(".diff-line-num");
    const sides: Side[] = unified
      ? ["new", "old"]
      : cell.matches(".diff-line-new-num")
        ? ["new"]
        : ["old"];
    for (const side of sides) {
      const attr = unified ? `data-line-${side}-num` : "data-line-num";
      const num = cell.querySelector(`[${attr}]`);
      const line = Number(num?.getAttribute(attr));
      if (!Number.isSafeInteger(line) || line <= 0) continue;
      const content = cell.nextElementSibling;
      const changed =
        row.dataset.geBoundarySide === side ||
        content?.querySelector(
          `.diff-line-content-operator[data-operator="${side === "new" ? "+" : "-"}"]`,
        ) != null;
      result.push({
        row,
        cell,
        line,
        side,
        index: Number(row.dataset.line),
        changed,
      });
      if (!split && changed) break;
    }
  }
  return result;
}

/** Locate only the numbered row we need. Split without wrapping has two
 * separate tables; their document order is NOT display-line order. */
function ownedRow(host: HTMLElement, element: Element): HTMLElement | null {
  const row = element.closest<HTMLElement>(ROW);
  return row?.closest(HOST) === host ? row : null;
}

function findPick(
  host: HTMLElement,
  pick: Pick,
  split: boolean,
): Row | undefined {
  const selector = split
    ? `.diff-line-${pick.side}-num [data-line-num="${pick.line}"]`
    : `[data-line-${pick.side}-num="${pick.line}"]`;
  for (const number of host.querySelectorAll(selector)) {
    const row = ownedRow(host, number);
    const match =
      row &&
      entries(row, split).find(
        (entry) => entry.line === pick.line && entry.side === pick.side,
      );
    if (match) return match;
  }
  return undefined;
}

function firstChanged(host: HTMLElement, split: boolean): Row | undefined {
  function first(side: Side) {
    const selector = `.diff-line-content-operator[data-operator="${side === "new" ? "+" : "-"}"],${ROW}[data-ge-boundary-side="${side}"]`;
    const read = (marker: Element) => {
      const row = ownedRow(host, marker);
      return (
        row &&
        entries(row, split).find(
          (entry) => entry.side === side && entry.changed,
        )
      );
    };
    // Normal case: a single selector's first hit is the current renderer.
    // A nested review pane can contain another renderer, so verify ownership
    // and only then fall back to scanning the matching change markers.
    const marker = host.querySelector(selector);
    if (!marker) return undefined;
    const match = read(marker);
    if (match) return match;
    for (const candidate of host.querySelectorAll(selector)) {
      const entry = read(candidate);
      if (entry) return entry;
    }
    return undefined;
  }
  const old = first("old");
  const next = first("new");
  // The old implementation sorted both split tables by row index, preferring
  // the new side of a paired change. Unified indexes are already ordered.
  if (!old) return next;
  if (!next) return old;
  return next.index < old.index || (split && next.index === old.index)
    ? next
    : old;
}

/** Real adjacent numbered rows within an actual vendor table, not an array
 * of every DOM row. Skip unnumbered hunk/extend/widget seats; a gap in the
 * numbered indexes (or side numbers in split) still ends a change range. */
function changeRange(target: Row, split: boolean): Row[] {
  const adjacent = (a: Row, b: Row) =>
    a.changed &&
    b.changed &&
    b.index === a.index + 1 &&
    (!split || b.line === a.line + 1);
  const neighbor = (from: Row, direction: Direction): Row | undefined => {
    const sibling = (row: Element) =>
      direction === 1 ? row.nextElementSibling : row.previousElementSibling;
    for (let row = sibling(from.row); row; row = sibling(row)) {
      if (!(row instanceof HTMLElement) || !row.matches(ROW)) continue;
      const candidates = entries(row, split).filter(
        (entry) => !split || entry.side === target.side,
      );
      const next = direction === 1 ? candidates[0] : candidates.at(-1);
      if (next) return next;
    }
    return undefined;
  };
  const before: Row[] = [];
  const after: Row[] = [];
  let cursor = target;
  while (true) {
    const prev = neighbor(cursor, -1);
    if (!prev || !adjacent(prev, cursor)) break;
    before.push(prev);
    cursor = prev;
  }
  cursor = target;
  while (true) {
    const next = neighbor(cursor, 1);
    if (!next || !adjacent(cursor, next)) break;
    after.push(next);
    cursor = next;
  }
  return [...before.reverse(), target, ...after];
}

function installFocus(
  host: HTMLElement,
  split: boolean,
  state: { pick?: Pick },
  nextHint: string,
  previousHint: string,
) {
  let current = state.pick;
  const glyph = host.ownerDocument.createElement("span");
  glyph.dataset.gdFocusGlyph = "";
  const tooltip = host.ownerDocument.createElement("span");
  tooltip.dataset.gdFocusTooltip = "";
  tooltip.setAttribute("role", "tooltip");
  for (const [shortcut, label] of [
    ["Space", nextHint],
    ["Shift+Space", previousHint],
  ]) {
    const row = host.ownerDocument.createElement("span");
    const key = host.ownerDocument.createElement("kbd");
    key.textContent = shortcut;
    row.append(key, label);
    tooltip.append(row);
  }
  glyph.append(tooltip);
  let painted: Row | undefined;
  let ranged: HTMLElement[] = [];
  let frame: number | undefined;
  let rangeTimer: number | undefined;
  const clearRange = () => {
    if (rangeTimer !== undefined) window.clearTimeout(rangeTimer);
    rangeTimer = undefined;
    for (const c of ranged) delete c.dataset.gdFocusRange;
    ranged = [];
  };
  const clearMarker = () => {
    if (!painted) return;
    delete painted.cell.dataset.gdFocusKind;
    delete painted.cell.dataset.gdFocusPlain;
    painted.cell.style.removeProperty("--gd-row-marker-start");
    delete painted.cell.dataset.gdFocusMotion;
    glyph.remove();
  };
  const paint = (next: Row, kind: Pick["kind"], move?: Direction) => {
    const previous = painted;
    const same =
      previous?.cell === next.cell &&
      current?.kind === kind &&
      previous.changed === next.changed;
    const range = kind === "change" ? changeRange(next, split) : [];
    const hasMultipleLines =
      range.filter((r) => r.side === "old").length > 1 ||
      range.filter((r) => r.side === "new").length > 1;
    const rangeCells = hasMultipleLines ? range.map((r) => r.cell) : [];
    if (
      same &&
      (rangeTimer !== undefined ||
        (rangeCells.length === ranged.length &&
          rangeCells.every((cell, i) => cell === ranged[i])))
    )
      return;
    clearRange();
    if (!same) clearMarker();
    current = { line: next.line, side: next.side, kind };
    state.pick = current;
    painted = next;
    next.cell.dataset.gdFocusKind = kind;
    if (glyph.parentElement !== next.cell) next.cell.append(glyph);
    if (!next.changed) next.cell.dataset.gdFocusPlain = "";
    else delete next.cell.dataset.gdFocusPlain;
    let delay = 0;
    if (
      move &&
      !same &&
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      const dy = previous?.cell.isConnected
        ? previous.cell.getBoundingClientRect().top -
          next.cell.getBoundingClientRect().top
        : 0;
      const near = previous?.side === next.side || !split;
      const start = near && dy && Math.abs(dy) <= 120 ? dy : -move * 14;
      next.cell.style.setProperty("--gd-row-marker-start", `${start}px`);
      next.cell.dataset.gdFocusMotion = "";
      delay = 160;
    }
    const applyRange = () => {
      rangeTimer = undefined;
      ranged = rangeCells;
      for (const cell of ranged) cell.dataset.gdFocusRange = "";
    };
    if (delay && rangeCells.length)
      rangeTimer = window.setTimeout(applyRange, delay);
    else applyRange();
  };
  const refresh = () => {
    frame = undefined;
    // Repaint after an async renderer/layout change, not on ordinary scrolling.
    const next = current && findPick(host, current, split);
    const first = next ? undefined : firstChanged(host, split);
    if (next && current) paint(next, current.kind);
    else if (first) paint(first, "change");
    else {
      clearRange();
      clearMarker();
      painted = undefined;
    }
  };
  const click = (event: MouseEvent) => {
    const el = event.target;
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      !(el instanceof Element) ||
      el.closest(
        "button, a[href], input, select, textarea, [role=button], [contenteditable], [data-gd-focus-glyph], [inert]",
      ) ||
      host.ownerDocument.getSelection()?.toString()
    )
      return;
    const row = el.closest<HTMLElement>(ROW);
    if (!row || row.closest(HOST) !== host) return;
    const cell = el.closest("td");
    if (!cell) return;
    const candidates = entries(row, split);
    const number = el.closest("[data-line-old-num], [data-line-new-num]");
    const target =
      candidates.find(
        (r) =>
          r.cell.contains(number) &&
          number?.hasAttribute(`data-line-${r.side}-num`),
      ) ??
      candidates.find(
        (r) => r.cell === cell || r.cell.nextElementSibling === cell,
      );
    if (!target) return;
    paint(target, "click", painted && target.index < painted.index ? -1 : 1);
  };
  const land = (event: Event) => {
    if (
      !(event instanceof CustomEvent) ||
      !(event.target instanceof HTMLElement) ||
      event.target.closest(HOST) !== host ||
      host.closest("[inert]")
    )
      return;
    const row = ownedRow(host, event.target);
    if (!row) return;
    const targetIndex = Number(row.dataset.line);
    if (!Number.isSafeInteger(targetIndex) || targetIndex <= 0) return;
    const candidates = split
      ? Array.from(
          host.querySelectorAll<HTMLElement>(
            `${ROW}[data-line="${targetIndex}"]`,
          ),
        ).filter((candidate) => candidate.closest(HOST) === host)
      : [row];
    const found = candidates
      .flatMap((candidate) => entries(candidate, split))
      .filter((entry) => entry.changed);
    const target = found.find((entry) => entry.side === "new") ?? found[0];
    if (target) paint(target, "change", event.detail === -1 ? -1 : 1);
  };
  const observer = new MutationObserver((records) => {
    const hasRendererChanges = records.some(
      (record) =>
        record.type === "attributes" ||
        [...record.addedNodes, ...record.removedNodes].some(
          (node) => node !== glyph,
        ),
    );
    if (hasRendererChanges && frame === undefined)
      frame = requestAnimationFrame(refresh);
  });
  observer.observe(host, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: [
      "data-line",
      "data-state",
      "data-line-num",
      "data-line-new-num",
      "data-line-old-num",
      "data-operator",
      "data-ge-boundary-side",
      "data-ge-side-hidden",
      "inert",
    ],
  });
  host.addEventListener("click", click);
  host.addEventListener(EVENT, land);
  refresh();
  return () => {
    observer.disconnect();
    host.removeEventListener("click", click);
    host.removeEventListener(EVENT, land);
    if (frame !== undefined) cancelAnimationFrame(frame);
    clearRange();
    clearMarker();
  };
}

export function useDiffRowFocus(
  ref: RefObject<HTMLDivElement | null>,
  mode: "split" | "unified",
  identity?: string,
  enabled = true,
) {
  const state = useRef<{ identity?: string; pick?: Pick }>({});
  const t = useT();
  const nextHint = t("Next change");
  const previousHint = t("Previous change");
  useEffect(() => {
    if (state.current.identity !== identity) state.current = { identity };
    const host = ref.current;
    if (!host || !enabled) return;
    return installFocus(
      host,
      mode === "split",
      state.current,
      nextHint,
      previousHint,
    );
  }, [ref, mode, identity, nextHint, previousHint, enabled]);
}
