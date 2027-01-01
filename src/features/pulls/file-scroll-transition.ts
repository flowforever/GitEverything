import type { DiffNavigationSettings } from "@/lib/settings/diff-navigation-profile";
import type { FileScrollDirection } from "./pr-file-edge-gesture";

type Scene = {
  page: HTMLElement;
  scroller: HTMLElement | null;
  top: number;
  left: number;
};
type Pending = { target: string; scene: Scene };
const pending = new WeakMap<HTMLElement, Pending>();
const active = new WeakMap<HTMLElement, () => void>();
// Never clone an unbounded whole-file view just to decorate a navigation.
// The limit includes the render tree, not a file's number of source lines.
const MAX_SNAPSHOT_ELEMENTS = 3500;

function canMove(prefs: Readonly<DiffNavigationSettings>) {
  return (
    prefs.slide &&
    typeof HTMLElement.prototype.animate === "function" &&
    !(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false)
  );
}

function frameFor(host: HTMLElement | null) {
  return host?.closest<HTMLElement>("[data-review-paged-frame]") ?? null;
}

function buildScene(frame: HTMLElement): Scene | null {
  const original = frame.querySelector<HTMLElement>(
    ":scope > .review-paged-sheet",
  );
  if (
    !original ||
    frame.clientHeight <= 0 ||
    frame.clientWidth <= 0 ||
    original.querySelector(
      "textarea,[contenteditable=true],iframe,canvas,video,audio,[data-diff-line-widget], img",
    )
  )
    return null;
  const walker = document.createTreeWalker(original, NodeFilter.SHOW_ELEMENT);
  for (let i = 0; walker.nextNode(); i++)
    if (i >= MAX_SNAPSHOT_ELEMENTS) return null;
  const cloned = original.cloneNode(true) as HTMLElement;
  const source = original.querySelector<HTMLElement>(".review-paged-scroll");
  const scroller = cloned.querySelector<HTMLElement>(".review-paged-scroll");
  const page = document.createElement("div");
  page.className = "review-file-transition-page";
  page.setAttribute("aria-hidden", "true");
  page.inert = true;
  page.append(cloned);
  cloned.style.translate = "none";
  cloned.style.transition = "none";
  cloned.removeAttribute("data-edge-pulling");
  const markers = [
    "id",
    "role",
    "aria-label",
    "data-flow-current",
    "aria-describedby",
    "aria-labelledby",
    "for",
    "autofocus",
    "data-review-file-header",
    "data-mr-review-scroller",
    "data-mr-review-flow",
    "data-review-flow-path",
    "data-review-flow-body",
    "data-review-height-switch",
    "data-review-file-loading",
    "data-diff-path-row",
  ];
  // Strip only present identity/interaction attributes in the decorative
  // clone, not every possible marker on every code/token element.
  const markerNames = new Set(markers);
  const markerSelector = markers.map((name) => `[${name}]`).join(",");
  for (const element of [cloned, ...cloned.querySelectorAll(markerSelector)])
    for (const name of element.getAttributeNames())
      if (markerNames.has(name)) element.removeAttribute(name);
  return {
    page,
    scroller,
    top: source?.scrollTop ?? 0,
    left: source?.scrollLeft ?? 0,
  };
}

/** Called before the selection mutates the real file slot. Key the snapshot to
 * the exact target; an unrelated delayed jump cannot consume the prior view. */
export function prepareFileScrollTransition(
  host: HTMLElement | null,
  target: string,
  prefs: Readonly<DiffNavigationSettings>,
) {
  const frame = frameFor(host);
  if (!frame || !target) return;
  active.get(frame)?.();
  pending.delete(frame);
  if (!canMove(prefs)) return;
  try {
    const scene = buildScene(frame);
    if (scene) pending.set(frame, { target, scene });
  } catch {
    /* navigation must never depend on visual capture */
  }
}

export function takeFileScrollTransition(
  host: HTMLElement | null,
  target: string | undefined,
  direction: FileScrollDirection,
  prefs: Readonly<DiffNavigationSettings>,
) {
  const frame = frameFor(host);
  if (!frame) return undefined;
  const outgoing = pending.get(frame);
  pending.delete(frame);
  active.get(frame)?.();
  if (!outgoing || outgoing.target !== target || !canMove(prefs))
    return undefined;
  const incoming = buildScene(frame);
  if (!incoming) return undefined;
  const height = frame.clientHeight;
  const layer = document.createElement("div");
  layer.className = "review-file-transition-layer";
  layer.setAttribute("aria-hidden", "true");
  layer.inert = true;
  layer.append(outgoing.scene.page, incoming.page);
  frame.append(layer);
  if (outgoing.scene.scroller) {
    outgoing.scene.scroller.scrollTop = outgoing.scene.top;
    outgoing.scene.scroller.scrollLeft = outgoing.scene.left;
  }
  const syncScroll = () => {
    if (incoming.scroller && host) {
      incoming.scroller.scrollTop = host.scrollTop;
      incoming.scroller.scrollLeft = host.scrollLeft;
    }
  };
  syncScroll();
  host?.addEventListener("scroll", syncScroll, { passive: true });
  const offset = direction * height;
  const timing: KeyframeAnimationOptions = {
    duration: prefs.slideMs,
    easing: "cubic-bezier(.16,.84,.32,1)",
    fill: "both",
  };
  let entering: Animation | undefined;
  let exiting: Animation | undefined;
  let stopped = false;
  let fallbackTimer = 0;
  let observer: ResizeObserver | undefined;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(fallbackTimer);
    observer?.disconnect();
    if (entering) {
      entering.onfinish = null;
      entering.cancel();
    }
    exiting?.cancel();
    layer.remove();
    host?.removeEventListener("scroll", syncScroll);
    if (active.get(frame) === stop) active.delete(frame);
  };
  try {
    entering = incoming.page.animate(
      [
        { transform: `translateY(${offset}px)` },
        { transform: "translateY(0px)" },
      ],
      timing,
    );
    exiting = outgoing.scene.page.animate(
      [
        { transform: "translateY(0px)" },
        { transform: `translateY(${-offset}px)` },
      ],
      timing,
    );
    const start = document.timeline?.currentTime;
    if (typeof start === "number") {
      entering.startTime = start;
      exiting.startTime = start;
    }
    entering.onfinish = stop;
    active.set(frame, stop);
    fallbackTimer = window.setTimeout(stop, prefs.slideMs + 100);
    const width = frame.clientWidth;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        if (frame.clientHeight !== height || frame.clientWidth !== width)
          stop();
      });
      observer.observe(frame);
    }
    return stop;
  } catch {
    stop();
    return undefined;
  }
}
