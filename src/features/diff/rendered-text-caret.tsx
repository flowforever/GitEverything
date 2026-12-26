import { type ReactNode, type RefObject, useEffect, useRef } from "react";
import { copyText } from "@/lib/clipboard";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  eventToBinding,
  hasChordModifier,
  hasModifier,
  isEditableTarget,
  isTypeaheadKey,
  isTypeaheadTarget,
} from "@/lib/hotkeys/binding";
import { sourceCaretMove } from "./source-caret";
import "./source-caret.css";

const CONTROLS =
  "button, a[href], input, textarea, select, img, svg, canvas, video, [contenteditable]:not([contenteditable=false]), [role=button], [role=link], [role=separator], [role=textbox], [data-diff-line-widget]";
const HIDDEN = "[inert], [hidden], [aria-hidden=true]";
const CODE = ".diff-line-content-raw, .diff-line-syntax-raw";
const MARKDOWN = "[data-markdown-text-region]";

function element(node: Node | null) {
  return node instanceof Element ? node : node?.parentElement;
}
function pointIn(node: HTMLElement, offset: number) {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let last: Text | null = null;
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    if (!(text instanceof Text) || text.parentElement?.closest(CONTROLS))
      continue;
    last = text;
    if (remaining <= text.length) return { node: text, offset: remaining };
    remaining -= text.length;
  }
  return last ? { node: last, offset: last.length } : null;
}
function offsetIn(root: HTMLElement, node: Node, offset: number) {
  const range = document.createRange();
  range.selectNodeContents(root);
  range.setEnd(node, offset);
  return range.toString().length;
}
function sideOf(root: HTMLElement) {
  return root.closest(".diff-line-old-content")
    ? "old"
    : root.closest(".diff-line-new-content")
      ? "new"
      : (root.dataset.markdownTextRegion ?? "text");
}
function glyphAt(x: number, y: number) {
  const range = document.caretRangeFromPoint?.(x, y);
  if (!range || !(range.startContainer instanceof Text)) return null;
  const offset = range.startOffset;
  const text = range.startContainer;
  // Hit testing can return the nearest caret even in image/blank padding.
  // Require actual glyph geometry adjacent to the hit, not a made-up line.
  for (const index of [offset, offset - 1]) {
    if (index < 0 || index >= text.length) continue;
    const glyph = document.createRange();
    glyph.setStart(text, index);
    glyph.setEnd(text, index + 1);
    const box = glyph.getBoundingClientRect?.();
    if (
      !box ||
      (x >= box.left - 2 &&
        x <= box.right + 2 &&
        y >= box.top &&
        y <= box.bottom)
    )
      return { node: text, offset };
  }
  return null;
}

/** Native DOM selection plus a glyph-positioned caret; never contenteditable.
 * All movement is bounded to actual painted text and the clicked comparison side. */
export function installRenderedTextCaret(host: HTMLElement, markdown: boolean) {
  const selector = markdown ? MARKDOWN : CODE;
  const caret = document.createElement("span");
  caret.className = "gd-source-caret";
  caret.dataset.renderedTextCaret = "";
  caret.setAttribute("aria-hidden", "true");
  caret.hidden = true;
  host.append(caret);
  const selection = () => document.getSelection();
  const regionOf = (node: Node | null) => {
    const region = element(node)?.closest<HTMLElement>(selector);
    return region &&
      host.contains(region) &&
      !element(node)?.closest(CONTROLS) &&
      !region.closest(HIDDEN)
      ? region
      : null;
  };
  const regions = (side: string) =>
    Array.from(host.querySelectorAll<HTMLElement>(selector)).filter(
      (root) =>
        sideOf(root) === side && root.textContent && !root.closest(HIDDEN),
    );
  let pointer: { x: number; y: number } | null = null;
  let preferredColumn: number | null = null;
  let clickedSide: string | null = null;
  const paint = () => {
    const sel = selection();
    const region = regionOf(sel?.focusNode ?? null);
    caret.hidden =
      document.activeElement !== host ||
      !sel?.isCollapsed ||
      !region ||
      !clickedSide ||
      sideOf(region) !== clickedSide ||
      !sel.rangeCount;
    if (markdown) {
      if (sel && !sel.isCollapsed && regionOf(sel.anchorNode))
        host.dataset.markdownSelectionSide = sideOf(regionOf(sel.anchorNode)!);
      else delete host.dataset.markdownSelectionSide;
    }
    if (caret.hidden || !sel) return;
    const range = sel.getRangeAt(0);
    const box = range.getBoundingClientRect?.();
    if (!box?.height) {
      caret.hidden = true;
      return;
    }
    const bounds = host.getBoundingClientRect();
    caret.style.left = `${box.left - bounds.left + host.scrollLeft}px`;
    caret.style.top = `${box.top - bounds.top + host.scrollTop}px`;
    caret.style.height = `${box.height}px`;
  };
  const down = (event: MouseEvent) => {
    pointer = null;
    if (event.button !== 0 || hasChordModifier(event) || event.shiftKey) return;
    if (
      !(event.target instanceof Element) ||
      event.target.closest(CONTROLS) ||
      !regionOf(event.target)
    ) {
      clickedSide = null;
      caret.hidden = true;
      return;
    }
    pointer = { x: event.clientX, y: event.clientY };
    preferredColumn = null;
    host.focus({ preventScroll: true });
  };
  const up = (event: MouseEvent) => {
    const start = pointer;
    pointer = null;
    if (
      !start ||
      Math.abs(start.x - event.clientX) > 3 ||
      Math.abs(start.y - event.clientY) > 3 ||
      event.detail > 1
    ) {
      paint();
      return;
    }
    const point = glyphAt(event.clientX, event.clientY);
    const region = regionOf(point?.node ?? null);
    if (!point || !region) {
      clickedSide = null;
      paint();
      return;
    }
    recordDiagnostic("source_caret_focus_started");
    clickedSide = sideOf(region);
    selection()?.setBaseAndExtent(
      point.node,
      point.offset,
      point.node,
      point.offset,
    );
    paint();
    recordDiagnostic("source_caret_focus_ready");
  };
  const key = (event: KeyboardEvent) => {
    const binding = eventToBinding(event);
    if (
      event.target !== host ||
      event.defaultPrevented ||
      event.isComposing ||
      event.getModifierState("AltGraph") ||
      isEditableTarget(event.target) ||
      (binding &&
        !hasModifier(binding) &&
        isTypeaheadKey(binding) &&
        isTypeaheadTarget(event.target)) ||
      (hasChordModifier(event) && binding !== "mod+a") ||
      host.closest(HIDDEN)
    )
      return;
    const moves = {
      ArrowLeft: "left",
      ArrowRight: "right",
      ArrowUp: "up",
      ArrowDown: "down",
      Home: "lineStart",
      End: "lineEnd",
    } as const;
    const move = moves[event.key as keyof typeof moves];
    const selectAll = binding === "mod+a";
    if ((!move && !selectAll) || !clickedSide) return;
    const sel = selection();
    const focus = sel?.focusNode;
    const region = regionOf(focus ?? null);
    if (!sel || !focus || !region || sideOf(region) !== clickedSide) return;
    if (selectAll) {
      const all = regions(clickedSide),
        first = all[0],
        last = all.at(-1);
      const start = first && pointIn(first, 0),
        end = last && pointIn(last, last.textContent?.length ?? 0);
      if (start && end) {
        event.preventDefault();
        event.stopPropagation();
        sel.setBaseAndExtent(start.node, start.offset, end.node, end.offset);
        paint();
      }
      return;
    }
    if (!move) return;
    const offset = offsetIn(region, focus, sel.focusOffset);
    const text = region.textContent ?? "";
    const anchor = sel.anchorNode;
    const anchorOffset = sel.anchorOffset;
    let target = region;
    let next = sourceCaretMove(text, offset, move);
    const vertical = move === "up" || move === "down";
    const back = move === "left" || move === "up";
    const forward = move === "right" || move === "down";
    if (vertical) preferredColumn ??= offset;
    else preferredColumn = null;
    if (vertical && !markdown) next = offset;
    // The browser knows visual wrapping and rich-text line boundaries.
    // Clamp any movement that crosses the column onto the next real region.
    const native = sel as Selection & {
      modify?: (alter: string, direction: string, granularity: string) => void;
    };
    if ((markdown || vertical) && native.modify) {
      native.modify(
        "move",
        back || move === "lineStart" ? "backward" : "forward",
        vertical
          ? "line"
          : move === "lineStart" || move === "lineEnd"
            ? "lineboundary"
            : "character",
      );
      const moved = regionOf(sel.focusNode);
      if (moved && sideOf(moved) === clickedSide && sel.focusNode) {
        target = moved;
        next = offsetIn(moved, sel.focusNode, sel.focusOffset);
      }
    }
    if ((back || forward) && target === region && next === offset) {
      const same = regions(clickedSide);
      const neighbor = same[same.indexOf(region) + (back ? -1 : 1)];
      if (neighbor) {
        target = neighbor;
        const length = neighbor.textContent?.length ?? 0;
        next = vertical
          ? Math.min(preferredColumn ?? offset, length)
          : back
            ? length
            : 0;
      }
    }
    const point = pointIn(target, next);
    if (!point) return;
    event.preventDefault();
    event.stopPropagation();
    if (
      event.shiftKey &&
      anchor &&
      regionOf(anchor) &&
      sideOf(regionOf(anchor)!) === clickedSide
    )
      sel.setBaseAndExtent(anchor, anchorOffset, point.node, point.offset);
    else
      sel.setBaseAndExtent(point.node, point.offset, point.node, point.offset);
    paint();
    if (!caret.hidden)
      caret.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };
  const copy = (event: ClipboardEvent) => {
    if (!markdown || event.defaultPrevented || document.activeElement !== host)
      return;
    const sel = selection();
    const anchor = regionOf(sel?.anchorNode ?? null);
    if (!sel || !anchor || sel.isCollapsed || !sel.rangeCount) return;
    const side = sideOf(anchor);
    if (side === "text") return; // ordinary single-document selection uses native copy
    const range = sel.getRangeAt(0);
    const text = regions(side)
      .filter((region) => range.intersectsNode(region))
      .map((region) => {
        const part = document.createRange();
        part.selectNodeContents(region);
        if (region.contains(range.startContainer))
          part.setStart(range.startContainer, range.startOffset);
        if (region.contains(range.endContainer))
          part.setEnd(range.endContainer, range.endOffset);
        return part.toString();
      })
      .join("\n");
    if (text) {
      event.preventDefault();
      void copyText(text);
    }
  };
  const blur = () => {
    caret.hidden = true;
    pointer = null;
  };
  host.addEventListener("mousedown", down);
  host.addEventListener("mouseup", up);
  host.addEventListener("keydown", key);
  host.addEventListener("blur", blur);
  document.addEventListener("selectionchange", paint);
  document.addEventListener("copy", copy);
  window.addEventListener("resize", paint);
  // A theme/revision/virtual-row refresh must never leave a phantom caret.
  const observer = new MutationObserver((records) => {
    if (
      records.some(
        (record) =>
          record.type === "childList" &&
          [...record.addedNodes, ...record.removedNodes].some(
            (node) => node !== caret,
          ),
      )
    )
      paint();
  });
  observer.observe(host, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
    host.removeEventListener("mousedown", down);
    host.removeEventListener("mouseup", up);
    host.removeEventListener("keydown", key);
    host.removeEventListener("blur", blur);
    document.removeEventListener("selectionchange", paint);
    document.removeEventListener("copy", copy);
    window.removeEventListener("resize", paint);
    caret.remove();
    delete host.dataset.markdownSelectionSide;
  };
}

export function useRenderedTextCaret(
  ref: RefObject<HTMLElement | null>,
  markdown: boolean,
  identity?: string,
) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new revision resets the caret
  useEffect(() => {
    if (ref.current) return installRenderedTextCaret(ref.current, markdown);
  }, [ref, markdown, identity]);
}

export function MarkdownTextCaret({
  children,
  identity,
}: {
  children: ReactNode;
  identity?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useRenderedTextCaret(ref, true, identity);
  return (
    <div
      ref={ref}
      tabIndex={0}
      role="group"
      data-markdown-text-region="text"
      className="relative min-w-0 outline-none"
    >
      {children}
    </div>
  );
}
