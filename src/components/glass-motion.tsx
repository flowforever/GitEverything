import { type RefObject, useLayoutEffect, useRef } from "react";
import "./glass-motion.css";

const reduceMotion = () =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

type Seat = { x: number; y: number; width: number; height: number };

// Use actual rendered geometry, including truncation, zoom and clipped rails.
// This is decorative only: the original button remains the single hit target.
export function selectionSeat(host: HTMLElement, tab: HTMLElement): Seat {
  const bounds = host.getBoundingClientRect();
  const rect = tab.getBoundingClientRect();
  let { left, right, top, bottom } = rect;
  for (
    let parent = tab.parentElement;
    parent && parent !== host;
    parent = parent.parentElement
  ) {
    const style = getComputedStyle(parent);
    const clip = parent.getBoundingClientRect();
    if (style.overflowX !== "visible") {
      left = Math.max(left, clip.left);
      right = Math.min(right, clip.right);
    }
    if (style.overflowY !== "visible") {
      top = Math.max(top, clip.top);
      bottom = Math.min(bottom, clip.bottom);
    }
  }
  const zoom = host.offsetWidth ? bounds.width / host.offsetWidth : 1;
  return {
    x: (left - bounds.left) / zoom + host.scrollLeft - host.clientLeft,
    y: (top - bounds.top) / zoom + host.scrollTop - host.clientTop,
    width: Math.max(0, right - left) / zoom,
    height: Math.max(0, bottom - top) / zoom,
  };
}

/** One moving material layer per real tab group. Never animate the label. */
export function GlassSelection({
  selector,
  selection,
  wrapper,
}: {
  selector: string;
  selection: string;
  wrapper?: string;
}) {
  const layer = useRef<HTMLSpanElement>(null);
  const previous = useRef<string | null>(null);
  const lastSeat = useRef<Seat | null>(null);
  useLayoutEffect(() => {
    const item = layer.current;
    const host = item?.parentElement;
    if (!item || !host) return;
    let frame = 0;
    let selectedSeat: HTMLElement | null = null;
    const changed = previous.current !== null && previous.current !== selection;
    previous.current = selection;
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => queue());
    function position(animate = false) {
      if (!item || !host) return;
      const active = host.querySelector<HTMLElement>(selector);
      const target = wrapper
        ? (active?.closest<HTMLElement>(wrapper) ?? active)
        : active;
      if (!target) {
        item.hidden = true;
        host.removeAttribute("data-glass-ready");
        return;
      }
      if (selectedSeat !== target) {
        if (selectedSeat) observer?.unobserve(selectedSeat);
        selectedSeat = target;
        observer?.observe(target);
      }
      const seat = selectionSeat(host, target);
      if (!seat.width || !seat.height) {
        item.hidden = true;
        host.removeAttribute("data-glass-ready");
        return;
      }
      if (
        lastSeat.current &&
        !item.hidden &&
        Object.keys(seat).every((key) => {
          const name = key as keyof Seat;
          return Math.abs(seat[name] - (lastSeat.current?.[name] ?? 0)) < 0.1;
        })
      )
        return;
      lastSeat.current = seat;
      item.dataset.glassAnimate = String(
        animate && !reduceMotion() && !item.hidden,
      );
      item.hidden = false;
      item.style.setProperty("--glass-x", `${seat.x}px`);
      item.style.setProperty("--glass-y", `${seat.y}px`);
      item.style.setProperty("--glass-width", `${seat.width}px`);
      item.style.setProperty("--glass-height", `${seat.height}px`);
      host.setAttribute("data-glass-ready", "");
    }
    function queue() {
      cancelAnimationFrame(frame);
      // Geometry changes unrelated to selection follow the actual layout, not
      // the animation. Scroll, resize and native zoom cannot leave a stale seat.
      frame = requestAnimationFrame(() => position());
    }
    position(changed);
    observer?.observe(host);
    const mutation = new MutationObserver((records) => {
      if (records.some((record) => record.target !== item)) queue();
    });
    mutation.observe(host, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "aria-selected",
        "aria-pressed",
        "data-active",
        "class",
        "hidden",
      ],
    });
    host.addEventListener("scroll", queue, true);
    window.addEventListener("resize", queue);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      mutation.disconnect();
      host.removeEventListener("scroll", queue, true);
      window.removeEventListener("resize", queue);
    };
  }, [selection, selector, wrapper]);
  return <span ref={layer} aria-hidden hidden data-glass-selection="" />;
}

/** Cosmetic fade on existing content only. No keys, mounts or hidden duplicate. */
export function useGlassRouteFade<T extends HTMLElement>(
  ref: RefObject<T | null>,
  route: string,
  children = false,
) {
  const previous = useRef(route);
  useLayoutEffect(() => {
    const root = ref.current;
    const changed = previous.current !== route;
    previous.current = route;
    if (!changed || !root || reduceMotion()) return;
    const nodes = children
      ? Array.from(root.children).filter(
          (node): node is HTMLElement =>
            node instanceof HTMLElement &&
            node.getBoundingClientRect().height > 0,
        )
      : [root];
    const duration =
      Number.parseFloat(
        getComputedStyle(root).getPropertyValue("--ge-motion-route"),
      ) || 100;
    const animations = nodes
      .map((node) =>
        node.animate?.([{ opacity: 0.94 }, { opacity: 1 }], {
          duration,
          easing: "ease-out",
        }),
      )
      .filter(Boolean);
    return () => animations.forEach((animation) => animation?.cancel());
  }, [ref, route, children]);
}
