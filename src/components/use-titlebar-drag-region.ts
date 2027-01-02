import { type RefObject, useLayoutEffect } from "react";
import { hasPointerModifier } from "@/lib/hotkeys/binding";

const REGION = "data-tauri-drag-region";
// Native Tauri protects ordinary buttons and links itself. Be stricter at the
// titlebar: opt out custom controls, focusable/drag handles, edit/select text,
// tab wrappers, and popup surfaces even where their inner padding is hit.
const INTERACTIVE = [
  "button",
  "a",
  "input",
  "select",
  "textarea",
  "label",
  "summary",
  "details",
  "iframe",
  "object",
  "embed",
  "audio",
  "video",
  "canvas",
  "[contenteditable]",
  "[tabindex]",
  "[draggable=true]",
  "[aria-haspopup]",
  "[inert]",
  "[data-titlebar-no-drag]",
  '[data-tauri-drag-region="false"]',
  '[data-slot$="-trigger"]',
  '[data-slot="popover-content"]',
  '[data-slot="context-menu-content"]',
  '[data-slot="dropdown-menu-content"]',
  '[data-slot="dialog-content"]',
  '[data-slot="tooltip-content"]',
  ".work-document-pill",
  ".work-rail-resizer",
  ".work-queue-flyout",
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="menu"]',
  '[role^="menuitem"]',
  '[role="listbox"]',
  '[role="option"]',
  '[role="combobox"]',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="slider"]',
  '[role="spinbutton"]',
  '[role="scrollbar"]',
  '[role="separator"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="tooltip"]',
  '[role="grid"]',
  '[role="tree"]',
].join(",");

/**
 * Scope drag eligibility to the actual physical DOM of the application chrome.
 * Tauri 2.12's own document mousedown/mouseup handler consumes this native
 * attribute synchronously; that preserves native drag and OS-specific
 * double-click behavior instead of reimplementing either in React.
 * Only the event's hit target is marked for the duration of dispatch, never
 * an overlay or a permanent deep region across interactive descendants.
 */
export function installTitlebarDragRegion(root: HTMLElement): () => void {
  const pending = new Map<
    HTMLElement,
    { restore: () => void; value: string }
  >();
  function qualify(event: MouseEvent) {
    if (event.button !== 0 || (event.detail !== 1 && event.detail !== 2))
      return;
    const path = event.composedPath();
    const boundary = path.indexOf(root);
    if (boundary < 0) return;
    const elements = path
      .slice(0, boundary + 1)
      .filter((node): node is Element => node instanceof Element);
    const target = elements.find(
      (node): node is HTMLElement => node instanceof HTMLElement,
    );
    if (!target) return;
    const control =
      hasPointerModifier(event) ||
      root.closest("[inert]") !== null ||
      elements.some((node) => node.matches(INTERACTIVE));
    // Never inspect styles on ordinary control clicks. For a potential
    // background/label hit, preserve explicit selection and existing text
    // selections without disabling the unused surrounding flex area.
    const selection = control ? null : root.ownerDocument.getSelection();
    const textSelection =
      selection &&
      !selection.isCollapsed &&
      elements[0] &&
      (elements[0].contains(selection.anchorNode) ||
        elements[0].contains(selection.focusNode));
    const explicitlySelectable =
      !control &&
      Boolean(target.textContent?.trim()) &&
      elements.some((node) => {
        const style = getComputedStyle(node);
        return style.userSelect === "text" || style.userSelect === "all";
      });
    const blocked = control || textSelection || explicitlySelectable;
    // An SVG hit has no HTMLElement at path[0]; native "deep" is needed for
    // that exact containing HTML node, only after all ancestors pass the gate.
    const value = blocked ? "false" : target === path[0] ? "" : "deep";
    const current = pending.get(target);
    if (current) {
      current.value = value;
      target.setAttribute(REGION, value);
      return;
    }
    const previous = target.getAttribute(REGION);
    if (previous === value) return;
    const state = {
      value,
      restore: () => {
        pending.delete(target);
        if (target.getAttribute(REGION) !== state.value) return;
        if (previous === null) target.removeAttribute(REGION);
        else target.setAttribute(REGION, previous);
      },
    };
    target.setAttribute(REGION, value);
    pending.set(target, state);
    queueMicrotask(state.restore);
  }
  // Physical listeners also cover WorkspaceToolbar's relocated DOM portals,
  // whose React synthetic ancestry can belong to a different page.
  root.addEventListener("mousedown", qualify, true);
  root.addEventListener("mouseup", qualify, true);
  return () => {
    root.removeEventListener("mousedown", qualify, true);
    root.removeEventListener("mouseup", qualify, true);
    for (const state of pending.values()) state.restore();
  };
}

export function useTitlebarDragRegion(
  root: RefObject<HTMLElement | null>,
  enabled: boolean,
) {
  useLayoutEffect(() => {
    if (!enabled || !root.current) return;
    return installTitlebarDragRegion(root.current);
  }, [root, enabled]);
}
