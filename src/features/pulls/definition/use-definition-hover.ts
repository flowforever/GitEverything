import { type RefObject, useCallback, useEffect } from "react";
import { recordNavigationDiagnostic } from "@/lib/diagnostics";
import { isModClick } from "@/lib/hotkeys/binding";
import { readReviewDefinitionContext } from "./review-definition-position";
import { DEFINITION_FILE_RE } from "./review-definition-types";
import type { DefinitionScope } from "./use-review-definition";

const MAX_LINE = 16384;
const highlightName = "gd-definition-candidate";
const nonSymbols = new Set(
  "abstract any as async await boolean break case catch class const constructor continue debugger declare default delete do else enum export extends false finally for from function get if implements import in instanceof interface let module namespace never new null number object of override package private protected public readonly require return satisfies set static string super switch symbol this throw true try type typeof undefined unknown var void while with yield".split(
    " ",
  ),
);

// The hover is a syntactic affordance, never a speculative snapshot lookup.
// Actual availability is determined by the existing click resolver.
export function definitionCandidate(line: string, column: number) {
  if (line.length > MAX_LINE) return null;
  const tokens =
    /\/\/.*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?|`(?:\\.|[^`\\])*`?|(?:[$_\p{ID_Start}])(?:[$_\p{ID_Continue}]|\u200C|\u200D)*/gu;
  for (const match of line.matchAll(tokens)) {
    const start = match.index;
    if (start > column) return null;
    const token = match[0];
    if (column >= start + token.length) continue;
    if (!/^[$_\p{ID_Start}]/u.test(token) || nonSymbols.has(token)) return null;
    return { start, end: start + token.length };
  }
  return null;
}

type Segment = { node: Text; from: number; to: number };

// Examine only the rendered line surrounding the hit, not the entire <pre>.
// This also joins adjacent syntax/search spans without touching their DOM.
function candidateRange(island: HTMLElement, node: Node, offset: number) {
  if (!(node instanceof Text) || !island.contains(node)) return null;
  if (offset < 0 || offset >= node.length) return null;
  const walker = document.createTreeWalker(island, NodeFilter.SHOW_TEXT);
  walker.currentNode = node;
  const segments: Segment[] = [];
  let chars = 0;
  const add = (segment: Segment, atStart: boolean) => {
    chars += segment.to - segment.from;
    if (chars > MAX_LINE || segments.length >= 512) return false;
    if (atStart) segments.unshift(segment);
    else segments.push(segment);
    return true;
  };
  // Limit string operations even if a single raw-text node contains a large file.
  const ownStart = Math.max(0, offset - MAX_LINE);
  const ownEnd = Math.min(node.length, offset + MAX_LINE);
  const ownPrefix = node.substringData(ownStart, offset - ownStart);
  const ownSuffix = node.substringData(offset, ownEnd - offset);
  const prefixBreak = ownPrefix.lastIndexOf("\n");
  const suffixBreak = ownSuffix.indexOf("\n");
  if (
    (prefixBreak < 0 && ownStart > 0) ||
    (suffixBreak < 0 && ownEnd < node.length)
  )
    return null;
  const from = prefixBreak < 0 ? ownStart : ownStart + prefixBreak + 1;
  const to = suffixBreak < 0 ? ownEnd : offset + suffixBreak;
  if (!add({ node, from, to }, false)) return null;
  let column = offset - from;
  if (prefixBreak < 0) {
    for (
      let previous = walker.previousNode();
      previous;
      previous = walker.previousNode()
    ) {
      if (!(previous instanceof Text)) continue;
      const start = Math.max(0, previous.length - MAX_LINE);
      const suffix = previous.substringData(start, previous.length - start);
      const newline = suffix.lastIndexOf("\n");
      if (newline < 0 && start > 0) return null;
      const begin = newline < 0 ? start : start + newline + 1;
      if (!add({ node: previous, from: begin, to: previous.length }, true))
        return null;
      column += previous.length - begin;
      if (newline >= 0) break;
    }
  }
  walker.currentNode = node;
  if (suffixBreak < 0) {
    for (let next = walker.nextNode(); next; next = walker.nextNode()) {
      if (!(next instanceof Text)) continue;
      const prefix = next.substringData(0, Math.min(next.length, MAX_LINE));
      const newline = prefix.indexOf("\n");
      if (newline < 0 && next.length > MAX_LINE) return null;
      if (
        !add(
          { node: next, from: 0, to: newline < 0 ? next.length : newline },
          false,
        )
      )
        return null;
      if (newline >= 0) break;
    }
  }
  const line = segments
    .map(({ node, from, to }) => node.substringData(from, to - from))
    .join("");
  const token = definitionCandidate(line, column);
  if (!token) return null;
  const range = document.createRange();
  let cursor = 0;
  let started = false;
  for (const segment of segments) {
    const next = cursor + segment.to - segment.from;
    if (!started && token.start < next) {
      range.setStart(segment.node, segment.from + token.start - cursor);
      started = true;
    }
    if (started && token.end <= next) {
      range.setEnd(segment.node, segment.from + token.end - cursor);
      return range;
    }
    cursor = next;
  }
  return null;
}

type Pointer = { x: number; y: number; target: Element };
type CandidateReader = (point: Pointer, host: HTMLElement) => Range | null;

function caretAt(point: Pointer) {
  const caret = document.caretPositionFromPoint?.(point.x, point.y);
  if (caret) return { node: caret.offsetNode, offset: caret.offset };
  const range = document.caretRangeFromPoint?.(point.x, point.y);
  return range
    ? { node: range.startContainer, offset: range.startOffset }
    : null;
}

function blocked(point: Pointer, host: HTMLElement, node: Node) {
  const element = node instanceof Element ? node : node.parentElement;
  return (
    !host.contains(point.target) ||
    !host.contains(node) ||
    element?.closest(
      '[inert],[hidden],[aria-hidden="true"],a,button,textarea,[contenteditable="true"],.hljs-comment,.hljs-string,.hljs-number,.hljs-keyword',
    )
  );
}

function readCandidate(
  host: HTMLElement,
  point: Pointer,
  path: string | null,
  headSha: string,
  local: boolean,
) {
  const caret = caretAt(point);
  if (!caret || blocked(point, host, caret.node)) return null;
  const hit = readReviewDefinitionContext(
    host,
    caret.node,
    local ? headSha : undefined,
  );
  if (
    !hit ||
    !hit.island.contains(point.target) ||
    hit.island.closest("[data-diff-context-pending]") ||
    hit.shownPath !== path ||
    hit.paintedHead !== headSha ||
    !DEFINITION_FILE_RE.test(hit.path)
  )
    return null;
  return candidateRange(hit.island, caret.node, caret.offset);
}

function readPeekCandidate(point: Pointer, host: HTMLElement) {
  const caret = caretAt(point);
  if (!caret || blocked(point, host, caret.node)) return null;
  const island = point.target.closest<HTMLElement>("[data-peek-content]");
  if (!island || !island.contains(caret.node)) return null;
  return candidateRange(island, caret.node, caret.offset);
}

function useHoverRange(
  ref: RefObject<HTMLDivElement | null>,
  enabled: boolean,
  read: CandidateReader,
) {
  // The navigation component may be rendered before its content-ref sibling.
  // A passive effect runs after both refs have attached, unlike a layout effect
  // on the earlier sibling.
  useEffect(() => {
    const host = ref.current;
    if (!host || !enabled) return;
    let pointer: Pointer | null = null;
    let modifier = false;
    let reported = false;
    let highlight: Highlight | undefined;
    let overlays: HTMLElement[] = [];
    let frame: number | undefined;
    const clear = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      if (
        highlight &&
        typeof CSS !== "undefined" &&
        CSS.highlights?.get(highlightName) === highlight
      )
        CSS.highlights.delete(highlightName);
      highlight = undefined;
      for (const overlay of overlays) overlay.remove();
      overlays = [];
    };
    const paint = () => {
      clear();
      if (!pointer || !modifier || !pointer.target.isConnected) return;
      const range = read(pointer, host);
      if (!range) return;
      const rects = range.getClientRects
        ? Array.from(range.getClientRects())
        : null;
      // Caret hit testing can return the nearest character even outside text.
      if (
        rects &&
        !rects.some(
          (r) =>
            pointer &&
            pointer.x >= r.left &&
            pointer.x <= r.right &&
            pointer.y >= r.top &&
            pointer.y <= r.bottom,
        )
      )
        return;
      if (
        typeof Highlight !== "undefined" &&
        typeof CSS !== "undefined" &&
        CSS.highlights
      ) {
        highlight = new Highlight(range);
        highlight.priority = 2;
        CSS.highlights.set(highlightName, highlight);
      } else {
        // Older native WebViews lack Custom Highlight. Draw a non-interactive
        // underline from the same exact text geometry, outside React's DOM.
        const bounds = host.getBoundingClientRect();
        for (const rect of rects ?? []) {
          const left = Math.max(rect.left, bounds.left);
          const right = Math.min(rect.right, bounds.right);
          if (
            right <= left ||
            rect.bottom > bounds.bottom ||
            rect.bottom <= bounds.top
          )
            continue;
          const overlay = document.createElement("span");
          overlay.className = "definition-candidate-underline";
          Object.assign(overlay.style, {
            left: `${left}px`,
            top: `${rect.bottom - 1}px`,
            width: `${right - left}px`,
          });
          document.body.append(overlay);
          overlays.push(overlay);
        }
      }
      if (!reported && (highlight || overlays.length)) {
        reported = true;
        recordNavigationDiagnostic({
          mode: "definition",
          stage: "hover",
          outcome: "success",
        });
      }
    };
    const schedule = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = undefined;
        paint();
      });
    };
    const move = (event: MouseEvent) => {
      modifier = isModClick(event);
      if (!modifier) {
        clear();
        reported = false;
      }
      pointer =
        event.target instanceof Element
          ? { x: event.clientX, y: event.clientY, target: event.target }
          : null;
      if (modifier) {
        clear();
        schedule();
      }
    };
    const key = (event: KeyboardEvent) => {
      const next = isModClick(event);
      if (modifier === next) return;
      modifier = next;
      if (modifier) schedule();
      else {
        clear();
        reported = false;
      }
    };
    const leave = () => {
      pointer = null;
      clear();
    };
    const reset = () => {
      leave();
      modifier = false;
      reported = false;
    };
    const observer = new MutationObserver(clear);
    observer.observe(host, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "inert",
        "hidden",
        "aria-hidden",
        "data-diff-file-path",
        "data-diff-head-sha",
        "data-diff-context-pending",
        "data-peek-line",
      ],
    });
    host.addEventListener("mousemove", move);
    host.addEventListener("mouseleave", leave);
    host.addEventListener("pointerdown", clear);
    window.addEventListener("keydown", key, true);
    window.addEventListener("keyup", key, true);
    window.addEventListener("blur", reset);
    window.addEventListener("resize", leave);
    window.addEventListener("scroll", leave, true);
    document.addEventListener("visibilitychange", reset);
    return () => {
      reset();
      observer.disconnect();
      host.removeEventListener("mousemove", move);
      host.removeEventListener("mouseleave", leave);
      host.removeEventListener("pointerdown", clear);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("keyup", key, true);
      window.removeEventListener("blur", reset);
      window.removeEventListener("resize", leave);
      window.removeEventListener("scroll", leave, true);
      document.removeEventListener("visibilitychange", reset);
    };
  }, [ref, enabled, read]);
}

export function useReviewDefinitionHover(
  ref: RefObject<HTMLDivElement | null>,
  scope: DefinitionScope,
  preview: boolean,
) {
  // React 19 effect event would be invalid in dependency lists; use an explicit
  // stable callback keyed by paint identity so stale panes clear on scope changes.
  const { enabled, path, headSha } = scope;
  const local = !!scope.local;
  const read = useCallback(
    (point: Pointer, host: HTMLElement) =>
      readCandidate(host, point, path, headSha, local),
    [path, headSha, local],
  );
  useHoverRange(ref, enabled && !preview, read);
}

export function usePeekDefinitionHover(
  ref: RefObject<HTMLDivElement | null>,
  path: string,
) {
  useHoverRange(ref, DEFINITION_FILE_RE.test(path), readPeekCandidate);
}
