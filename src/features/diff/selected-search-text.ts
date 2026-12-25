const excluded =
  '[hidden],[inert],[aria-hidden="true"],input,textarea,select,[contenteditable]:not([contenteditable="false"])';

/** Read only a single-line selection fully contained in the active search
 * surface, before opening the search UI moves focus. */
export function selectedSearchText(host: HTMLElement | null | undefined) {
  if (!host?.isConnected || host.closest(excluded)) return;
  const selection = host.ownerDocument.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
  const range = selection.getRangeAt(0);
  const start = range.startContainer;
  const end = range.endContainer;
  if (!host.contains(start) || !host.contains(end)) return;
  for (const node of [start, end]) {
    const element = node instanceof Element ? node : node.parentElement;
    if (!element || element.closest(excluded)) return;
  }
  if (
    Array.from(
      host.querySelectorAll(
        'input,textarea,select,[contenteditable]:not([contenteditable="false"])',
      ),
    ).some((element) => range.intersectsNode(element))
  )
    return;
  const text = selection.toString().trim();
  return text && !/[\r\n]/.test(text) ? text : undefined;
}
