import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Move only an owned portal container, never React-managed toolbar nodes.
 * The container identity stays stable across layout changes so search sessions,
 * menu state and control focus are not reset when the toolbar docks/undocks.
 * A hidden Activity disconnects this layout effect and removes its toolbar. */
export function WorkspaceToolbar({
  host,
  children,
}: {
  host?: HTMLElement | null;
  children: ReactNode;
}) {
  const inline = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const [container] = useState(() => {
    const el = document.createElement("div");
    el.className = "contents";
    return el;
  });
  useLayoutEffect(() => {
    const target = host ?? inline.current;
    if (!target) return;
    const focused =
      previousFocus.current ??
      (container.contains(document.activeElement)
        ? (document.activeElement as HTMLElement)
        : null);
    previousFocus.current = null;
    target.append(container);
    if (
      focused &&
      container.contains(focused) &&
      document.activeElement === document.body
    )
      focused.focus({ preventScroll: true });
    return () => {
      previousFocus.current = container.contains(document.activeElement)
        ? (document.activeElement as HTMLElement)
        : null;
      container.remove();
    };
  }, [container, host]);
  return (
    <>
      <div ref={inline} className="contents" />
      {createPortal(children, container)}
    </>
  );
}
