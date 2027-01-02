import type { LineAnchor } from "./diff-rows";
import type {
  ViewportLineReceipt,
  ViewportRowAccess,
} from "./viewport-row-access";
export type SharedViewportAccess = {
  model: ViewportRowAccess;
  host: HTMLElement;
  reveal: (receipt: ViewportLineReceipt, focus: boolean) => boolean;
  marked: () => ViewportLineReceipt | null;
  capture: () => LineAnchor | null;
};
const entries = new WeakMap<HTMLElement, SharedViewportAccess>();
export const VIEWPORT_SELECTOR = "[data-qualified-pair-viewport]";
const blocked = "[inert],[hidden],[aria-hidden=true],[data-flow-current=false]";
export function registerSharedViewport(access: SharedViewportAccess) {
  entries.set(access.host, access);
  access.host.setAttribute("data-qualified-pair-viewport", "");
  return () => {
    if (entries.get(access.host) === access) {
      entries.delete(access.host);
      access.host.removeAttribute("data-qualified-pair-viewport");
    }
  };
}
/** Only one active exact scope; never infer ownership from a retained or neighboring file. */
export function findSharedViewport(host: HTMLElement) {
  if (host.closest(blocked)) return;
  const candidates = host.matches(VIEWPORT_SELECTOR)
    ? [host]
    : Array.from(host.querySelectorAll<HTMLElement>(VIEWPORT_SELECTOR));
  const active = candidates
    .filter(
      (n) =>
        n.isConnected &&
        !n.closest(blocked) &&
        n.closest("[data-find-isolated]") ===
          host.closest("[data-find-isolated]"),
    )
    .flatMap((n) => entries.get(n) ?? []);
  return active.length === 1 ? active[0] : undefined;
}
/** During our own Goto modal the background is intentionally aria-hidden.
 * Check only its captured exact host/model lifetime; no reveal is allowed
 * until findSharedViewport verifies the active visible pane again. */
export function sameViewportRegistration(captured: SharedViewportAccess) {
  const current = entries.get(captured.host);
  return captured.host.isConnected && current?.model === captured.model
    ? current
    : undefined;
}
export function viewportChangeRuns(model: ViewportRowAccess) {
  const runs: ViewportLineReceipt[] = [];
  let changed = false,
    previous = -2,
    priorHunk: number | undefined;
  for (const row of model.rows) {
    const line =
      row.old?.change === "deleted"
        ? row.old
        : row.new?.change === "added"
          ? row.new
          : undefined;
    if (
      line &&
      (!changed || previous + 1 !== row.index || priorHunk !== line.hunk)
    ) {
      const r = model.resolve(line.side, line.line);
      if (r) runs.push(r);
    }
    changed = !!line;
    previous = row.index;
    priorHunk = line?.hunk;
  }
  return runs;
}
