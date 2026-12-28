// A readonly Diff caret is a real DOM Selection, not an editable input's
// selectionStart/End. The dialog can move focus correctly and still erase
// that selection. Only capture it from the exact installed caret surface.
const SOURCE =
  ".diff-line-content-raw, .diff-line-syntax-raw, [data-markdown-text-region]";
const HIDDEN = '[inert], [hidden], [aria-hidden="true"]';
// Match the actual readonly renderer caret's controls exclusion. Markdown
// may mark an outer host as text, but nested controls are never source text.
const CONTROLS =
  "button, a[href], input, textarea, select, img, svg, canvas, video, [contenteditable]:not([contenteditable=false]), [role=button], [role=link], [role=separator], [role=textbox], [data-diff-line-widget]";

type Endpoint = {
  node: Text;
  region: Element;
  offset: number;
  text: string;
  side: string;
};
type RenderedSelection = {
  marker: Element;
  anchor: Endpoint;
  focus: Endpoint;
  selectedText: string;
};
export type PaletteOrigin = {
  target: HTMLElement;
  renderedSelection: RenderedSelection | null;
};

function endpoint(
  host: HTMLElement,
  node: Node | null,
  offset: number,
): Endpoint | null {
  if (
    !(node instanceof Text) ||
    node.ownerDocument !== host.ownerDocument ||
    !host.contains(node) ||
    !Number.isInteger(offset) ||
    offset < 0 ||
    offset > node.length
  )
    return null;
  const region = node.parentElement?.closest(SOURCE);
  if (
    !region ||
    !host.contains(region) ||
    node.parentElement?.closest(HIDDEN) ||
    node.parentElement?.closest(CONTROLS)
  )
    return null;
  return {
    node,
    region,
    offset,
    text: node.data,
    side: region.closest(".diff-line-old-content")
      ? "old"
      : region.closest(".diff-line-new-content")
        ? "new"
        : (region.getAttribute("data-markdown-text-region") ?? "text"),
  };
}

export function capturePaletteOrigin(target: HTMLElement): PaletteOrigin {
  const marker = target.querySelector(":scope > [data-rendered-text-caret]");
  const selection = marker && target.ownerDocument.getSelection();
  const anchor =
    selection && endpoint(target, selection.anchorNode, selection.anchorOffset);
  const focus =
    selection && endpoint(target, selection.focusNode, selection.focusOffset);
  return {
    target,
    renderedSelection:
      marker &&
      selection?.rangeCount === 1 &&
      anchor &&
      focus &&
      anchor.side === focus.side
        ? { marker, anchor, focus, selectedText: selection.toString() }
        : null,
  };
}

function sameEndpoint(host: HTMLElement, old: Endpoint): boolean {
  const next = endpoint(host, old.node, old.offset);
  return Boolean(
    next &&
      next.region === old.region &&
      next.text === old.text &&
      next.side === old.side,
  );
}

/** No focus request here. Base UI must already have returned focus to the
 * original host, and the original caret installation must still exist. A
 * revision/virtual-row replacement or a different window cancels this work. */
export function restorePaletteRenderedSelection(
  origin: PaletteOrigin,
): boolean {
  const { target, renderedSelection: saved } = origin;
  const doc = target.ownerDocument;
  if (
    !saved ||
    !target.isConnected ||
    doc !== document ||
    !doc.hasFocus() ||
    doc.activeElement !== target ||
    target.closest(HIDDEN) ||
    saved.marker.parentElement !== target ||
    !sameEndpoint(target, saved.anchor) ||
    !sameEndpoint(target, saved.focus)
  )
    return false;
  for (let el: HTMLElement | null = target; el; el = el.parentElement) {
    if (getComputedStyle(el).display === "none") return false;
  }
  const selection = doc.getSelection();
  if (!selection || !selection.isCollapsed) return false;
  // Any newer noncollapsed selection, or a caret already in this code
  // surface, is authoritative. We only recover an erased selection.
  if (
    endpoint(target, selection.anchorNode, selection.anchorOffset) &&
    endpoint(target, selection.focusNode, selection.focusOffset)
  )
    return false;
  // Re-check the actual range text, including any intervening selected lines.
  // Never use a live Range captured before the dialog: it may have silently
  // relocated when a row was removed.
  const range = doc.createRange();
  try {
    range.setStart(saved.anchor.node, saved.anchor.offset);
    range.setEnd(saved.focus.node, saved.focus.offset);
    if (
      range.collapsed &&
      (saved.anchor.node !== saved.focus.node ||
        saved.anchor.offset !== saved.focus.offset)
    ) {
      range.setStart(saved.focus.node, saved.focus.offset);
      range.setEnd(saved.anchor.node, saved.anchor.offset);
    }
    if (range.toString() !== saved.selectedText) return false;
    selection.setBaseAndExtent(
      saved.anchor.node,
      saved.anchor.offset,
      saved.focus.node,
      saved.focus.offset,
    );
    return true;
  } catch {
    return false;
  }
}
