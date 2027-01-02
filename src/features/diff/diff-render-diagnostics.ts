import { isTauri } from "@tauri-apps/api/core";
import { type RefObject, useLayoutEffect, useRef } from "react";
import { usePanelActive } from "@/components/panel-portal";
import { recordDiffRenderDiagnostic } from "@/lib/diagnostics";
import { useDiffPaneHold } from "./diff-pane-hold";

export type DiffRenderProbe = {
  model: object;
  mode: "diff" | "full_file" | "source";
  rows: number;
};
const started = new WeakMap<object, number>();

/** Timing only, local to a model instance. No source/repository identity is
 * exported; a discarded React build has no committed readiness event. */
export function rememberDiffBuildStart(model: object | null, at: number) {
  if (model && Number.isFinite(at)) started.set(model, at);
}

function visibleSeat(host: HTMLElement) {
  if (
    !host.isConnected ||
    host.ownerDocument.visibilityState === "hidden" ||
    host.closest('[hidden],[inert],[aria-hidden="true"]') ||
    host.getClientRects().length === 0
  )
    return null;
  const b = host.getBoundingClientRect();
  const left = Math.max(0, b.left);
  const right = Math.min(window.innerWidth, b.right);
  const top = Math.max(0, b.top);
  const bottom = Math.min(window.innerHeight, b.bottom);
  return right - left > 2 && bottom - top > 2
    ? { left, right, top, bottom }
    : null;
}

/** One bounded aggregate for a committed, visible large renderer model.
 * The action-start breadcrumb already precedes preference write; if a WebView
 * hangs before this hook runs no result will be reported. Never infer a hang
 * just from a missing result. No per-row or per-scroll instrumentation. */
export function useDiffRenderProbe(
  hostRef: RefObject<HTMLElement | null>,
  layout: "split" | "unified" | "source",
  probe?: DiffRenderProbe,
) {
  const panelActive = usePanelActive();
  const { interactive } = useDiffPaneHold();
  const model = probe?.model;
  const mode = probe?.mode;
  const rows = probe?.rows ?? 0;
  const at = model && started.get(model);
  const reported = useRef(
    new WeakMap<
      object,
      {
        at: number;
        layout: typeof layout;
        mode: NonNullable<typeof mode>;
      }
    >(),
  );
  useLayoutEffect(() => {
    if (
      !isTauri() ||
      !model ||
      !mode ||
      at === undefined ||
      rows < 1000 ||
      !panelActive ||
      !interactive
    )
      return;
    const host = hostRef.current;
    if (!host || !visibleSeat(host)) return;
    const previous = reported.current.get(model);
    if (
      previous?.at === at &&
      previous.layout === layout &&
      previous.mode === mode
    )
      return;
    const commitMs = performance.now() - at;
    let frame = 0;
    let attempts = 0;
    const finish = (outcome: "ready" | "not_painted") => {
      reported.current.set(model, { at, layout, mode });
      recordDiffRenderDiagnostic({
        layout,
        mode,
        outcome,
        rows,
        commitMs,
        elapsedMs: performance.now() - at,
      });
    };
    const check = () => {
      const seat = hostRef.current === host && visibleSeat(host);
      if (!seat) return; // no hidden/offscreen/retired ready record
      const point = [
        (seat.left + seat.right) / 2,
        seat.left + 2,
        seat.right - 2,
      ];
      const ys = [seat.top + 2, (seat.top + seat.bottom) / 2, seat.bottom - 2];
      const selector = layout === "source" ? ".cm-line" : "tr[data-line]";
      const rowVisible = ys.some((y) =>
        point.some((x) => {
          const row = host.ownerDocument
            .elementFromPoint(x, y)
            ?.closest(selector);
          return (
            !!row &&
            host.contains(row) &&
            !row.closest('[hidden],[inert],[aria-hidden="true"]') &&
            (layout === "source" ||
              row.closest("[data-gd-diff-row-focus]") === host)
          );
        }),
      );
      if (rowVisible) finish("ready");
      else if (++attempts < 4) frame = requestAnimationFrame(check);
      else finish("not_painted");
    };
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(check);
    });
    return () => cancelAnimationFrame(frame);
  }, [model, mode, rows, at, layout, panelActive, interactive, hostRef]);
}
