import {
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  eventToBinding,
  hasChordModifier,
  hasModifier,
  isEditableTarget,
  isTypeaheadKey,
  isTypeaheadTarget,
} from "@/lib/hotkeys/binding";

type Move =
  | "left"
  | "right"
  | "up"
  | "down"
  | "lineStart"
  | "lineEnd"
  | "documentStart"
  | "documentEnd"
  | "wordLeft"
  | "wordRight";

function lineStart(text: string, offset: number) {
  return offset === 0 ? 0 : text.lastIndexOf("\n", offset - 1) + 1;
}
function lineEnd(text: string, offset: number) {
  const next = text.indexOf("\n", offset);
  return next < 0 ? text.length : next;
}

// A vertical UTF-16 column can land between a surrogate pair. Snap to the
// preceding scalar boundary while preserving the original preferred column.
function scalarBoundary(text: string, offset: number): number {
  return /[\uD800-\uDBFF]/.test(text[offset - 1] ?? "") &&
    /[\uDC00-\uDFFF]/.test(text[offset] ?? "")
    ? offset - 1
    : offset;
}

/** Source positions are UTF-16 offsets in the painted text, independent of
 * syntax-token spans, search marks and the sibling line-number gutter. */
export function sourceCaretMove(
  text: string,
  offset: number,
  move: Move,
  preferredColumn?: number,
): number {
  const start = lineStart(text, offset);
  const end = lineEnd(text, offset);
  const col = preferredColumn ?? offset - start;
  switch (move) {
    case "left":
      if (offset <= 0) return 0;
      return Math.max(
        0,
        offset -
          (/[\uDC00-\uDFFF]/.test(text[offset - 1] ?? "") &&
          /[\uD800-\uDBFF]/.test(text[offset - 2] ?? "")
            ? 2
            : 1),
      );
    case "right":
      return Math.min(
        text.length,
        offset + ((text.codePointAt(offset) ?? 0) > 0xffff ? 2 : 1),
      );
    case "lineStart":
      return start;
    case "lineEnd":
      return end;
    case "documentStart":
      return 0;
    case "documentEnd":
      return text.length;
    case "up": {
      if (!start) return 0;
      const prevEnd = start - 1;
      return scalarBoundary(
        text,
        Math.min(prevEnd, lineStart(text, prevEnd) + col),
      );
    }
    case "down": {
      if (end === text.length) return text.length;
      const next = end + 1;
      return scalarBoundary(text, Math.min(lineEnd(text, next), next + col));
    }
    case "wordLeft": {
      const prefix = text.slice(0, offset);
      const match = prefix.match(/(?:[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]+)\s*$/u);
      return match ? offset - match[0].length : 0;
    }
    case "wordRight": {
      const suffix = text.slice(offset);
      const match = suffix.match(/^\s*(?:[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]+)/u);
      return match ? offset + match[0].length : text.length;
    }
  }
}
function offsetAt(pre: HTMLElement, node: Node | null, offset: number) {
  if (!node || !pre.contains(node)) return null;
  try {
    const range = document.createRange();
    range.selectNodeContents(pre);
    range.setEnd(node, offset);
    return range.toString().length;
  } catch {
    return null;
  }
}
function pointAt(
  pre: HTMLElement,
  offset: number,
): { node: Node; offset: number } {
  const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
  let remaining = offset;
  let last: Text | null = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    last = text;
    if (remaining <= text.length) return { node: text, offset: remaining };
    remaining -= text.length;
  }
  return last ? { node: last, offset: last.length } : { node: pre, offset: 0 };
}
function setSelection(pre: HTMLElement, anchor: number, focus: number) {
  const selection = document.getSelection();
  if (!selection) return;
  const a = pointAt(pre, anchor);
  const f = pointAt(pre, focus);
  selection.setBaseAndExtent(a.node, a.offset, f.node, f.offset);
}
function keyMove(event: KeyboardEvent<HTMLElement>): Move | null {
  if (
    event.nativeEvent.isComposing ||
    event.getModifierState("AltGraph") ||
    hasChordModifier(event)
  )
    return null;
  switch (event.key) {
    case "Home":
      return "lineStart";
    case "End":
      return "lineEnd";
    case "ArrowLeft":
      return "left";
    case "ArrowRight":
      return "right";
    case "ArrowUp":
      return "up";
    case "ArrowDown":
      return "down";
    default:
      return null;
  }
}

/** Add a genuine selection/caret to the non-contenteditable highlighted island.
 * The browser still owns native selection/copy and import link events. */
export function useSourceCaret(
  enabled: boolean,
  path: string,
  content: string,
) {
  const preRef = useRef<HTMLPreElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<HTMLSpanElement>(null);
  const last = useRef<{ anchor: number; focus: number } | null>(null);
  const column = useRef<number | undefined>(undefined);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const source = useRef({ path, content });
  const hasFocus = useCallback(
    () => document.activeElement === preRef.current,
    [],
  );

  const paint = useCallback(() => {
    const pre = preRef.current;
    const caret = caretRef.current;
    const container = containerRef.current;
    if (!pre || !caret || !container) return;
    const selection = document.getSelection();
    const anchor = offsetAt(
      pre,
      selection?.anchorNode ?? null,
      selection?.anchorOffset ?? 0,
    );
    const focus = offsetAt(
      pre,
      selection?.focusNode ?? null,
      selection?.focusOffset ?? 0,
    );
    if (hasFocus() && anchor !== null && focus !== null)
      last.current = { anchor, focus };
    caret.hidden =
      !hasFocus() || anchor === null || focus === null || anchor !== focus;
    if (caret.hidden || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    // Range geometry is supplied by the real WebView, not jsdom.
    if (typeof range.getBoundingClientRect !== "function") return;
    const box = range.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    const style = getComputedStyle(pre);
    const lineHeight = Number.parseFloat(style.lineHeight) || 16;
    // A collapsed range at a blank or trailing line can have no client rect
    // in WebKit. Its row still exists in the unwrapped source and gutter.
    const prefix = (pre.textContent ?? "").slice(0, focus ?? 0);
    const row = prefix.split(/\r\n|\r|\n/).length - 1;
    const preBounds = pre.getBoundingClientRect();
    const left = box.height
      ? box.left
      : preBounds.left + (Number.parseFloat(style.paddingLeft) || 0);
    const top = box.height
      ? box.top
      : preBounds.top +
        (Number.parseFloat(style.paddingTop) || 0) +
        row * lineHeight;
    caret.style.left = `${left - bounds.left}px`;
    caret.style.top = `${top - bounds.top}px`;
    caret.style.height = `${box.height || lineHeight}px`;
  }, [hasFocus]);

  useEffect(() => {
    if (!enabled) return;
    const update = () => paint();
    document.addEventListener("selectionchange", update);
    window.addEventListener("resize", update);
    return () => {
      document.removeEventListener("selectionchange", update);
      window.removeEventListener("resize", update);
    };
  }, [enabled, paint]);

  // Grammar loading can replace spans. Restore a focused selection by source
  // offsets, not old DOM nodes; never carry it into a different source file.
  useLayoutEffect(() => {
    if (!enabled || !preRef.current) return;
    const pre = preRef.current;
    if (source.current.content !== content || source.current.path !== path) {
      source.current = { path, content };
      last.current = null;
      column.current = undefined;
      if (hasFocus()) setSelection(pre, 0, 0);
    } else if (hasFocus() && last.current) {
      const selection = document.getSelection();
      if (
        offsetAt(
          pre,
          selection?.focusNode ?? null,
          selection?.focusOffset ?? 0,
        ) === null
      ) {
        const n = pre.textContent?.length ?? 0;
        setSelection(
          pre,
          Math.min(last.current.anchor, n),
          Math.min(last.current.focus, n),
        );
      }
    }
    paint();
  });

  function onFocus(event: FocusEvent<HTMLPreElement>) {
    const pre = preRef.current;
    if (!enabled || !pre || event.target !== pre) return;
    recordDiagnostic("source_caret_focus_started");
    const selection = document.getSelection();
    if (
      offsetAt(
        pre,
        selection?.focusNode ?? null,
        selection?.focusOffset ?? 0,
      ) === null
    ) {
      setSelection(pre, last.current?.anchor ?? 0, last.current?.focus ?? 0);
    }
    paint();
    recordDiagnostic("source_caret_focus_ready");
  }
  function onBlur(event: FocusEvent<HTMLPreElement>) {
    if (event.target !== event.currentTarget) return;
    pointer.current = null;
    if (caretRef.current) caretRef.current.hidden = true;
  }
  function onMouseDown(event: MouseEvent<HTMLPreElement>) {
    pointer.current = null;
    if (
      !enabled ||
      event.button !== 0 ||
      hasChordModifier(event) ||
      event.shiftKey ||
      (event.target instanceof Element && event.target.closest("a,button"))
    )
      return;
    pointer.current = { x: event.clientX, y: event.clientY };
    column.current = undefined;
    event.currentTarget.focus({ preventScroll: true });
  }
  function onMouseUp(event: MouseEvent<HTMLPreElement>) {
    const down = pointer.current;
    pointer.current = null;
    const pre = preRef.current;
    if (
      !down ||
      !pre ||
      event.detail > 1 ||
      Math.abs(event.clientX - down.x) > 3 ||
      Math.abs(event.clientY - down.y) > 3
    ) {
      paint();
      return;
    }
    // WebKit/Chromium layout hit-testing puts the caret on the real glyph.
    const doc = document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    };
    const point = doc.caretRangeFromPoint?.(event.clientX, event.clientY);
    const offset =
      point && offsetAt(pre, point.startContainer, point.startOffset);
    if (typeof offset === "number") setSelection(pre, offset, offset);
    paint();
  }
  function onKeyDown(event: KeyboardEvent<HTMLPreElement>) {
    const pre = preRef.current;
    if (!enabled || !pre || event.target !== pre || event.defaultPrevented)
      return;
    const binding = eventToBinding(event);
    if (
      !binding ||
      isEditableTarget(event.target) ||
      (!hasModifier(binding) &&
        isTypeaheadKey(binding) &&
        isTypeaheadTarget(event.target))
    )
      return;
    const move = keyMove(event);
    const selectAll = binding === "mod+a";
    if (!move && !selectAll) return;
    const selection = document.getSelection();
    const text = pre.textContent ?? "";
    let anchor =
      offsetAt(
        pre,
        selection?.anchorNode ?? null,
        selection?.anchorOffset ?? 0,
      ) ?? 0;
    let focus =
      offsetAt(
        pre,
        selection?.focusNode ?? null,
        selection?.focusOffset ?? 0,
      ) ?? anchor;
    event.preventDefault();
    event.stopPropagation();
    if (selectAll) {
      anchor = 0;
      focus = text.length;
      column.current = undefined;
    } else if (move) {
      const vertical = move === "up" || move === "down";
      if (vertical) column.current ??= focus - lineStart(text, focus);
      else column.current = undefined;
      if (
        !event.shiftKey &&
        anchor !== focus &&
        (move === "left" || move === "right")
      ) {
        focus =
          move === "left" ? Math.min(anchor, focus) : Math.max(anchor, focus);
      } else {
        focus = sourceCaretMove(text, focus, move, column.current);
      }
      if (!event.shiftKey) anchor = focus;
    }
    setSelection(pre, anchor, focus);
    paint();
    if (caretRef.current && !caretRef.current.hidden)
      caretRef.current.scrollIntoView?.({
        block: "nearest",
        inline: "nearest",
      });
  }

  return {
    preRef,
    containerRef,
    caretRef,
    onFocus,
    onBlur,
    onMouseDown,
    onMouseUp,
    onKeyDown,
  };
}
