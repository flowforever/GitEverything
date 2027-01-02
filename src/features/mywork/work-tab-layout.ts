import { useState } from "react";
import { recordDiagnostic } from "@/lib/diagnostics";

const KEY = "giteverything.work-tab-layout";

export const COMPACT_WORK_RAIL_WIDTH = 46;
export const MIN_WORK_RAIL_WIDTH = 208;
export const WORK_RAIL_EXPAND_THRESHOLD = MIN_WORK_RAIL_WIDTH + 24;
const RAIL_DRAG_INTENT = 4;
export const MAX_WORK_RAIL_WIDTH = 400;
export const DEFAULT_WORK_RAIL_WIDTH = 256;
export type WorkTabMode = "horizontal" | "vertical" | "compact";

export function clampWorkRailWidth(value: number) {
  return Math.min(
    MAX_WORK_RAIL_WIDTH,
    Math.max(MIN_WORK_RAIL_WIDTH, Math.round(value)),
  );
}

/** A transient rail preview, expressed in logical CSS pixels. A compact
 * preview carries the last committed expanded preference, not the compact width. */
export type WorkRailTarget = { railWidth: number; railCollapsed: boolean };
export type WorkRailDrag = {
  startWidth: number;
  rememberedWidth: number;
  next: WorkRailTarget;
  moved: boolean;
};
export function beginWorkRailDrag(
  current: WorkRailTarget,
  visibleWidth: number,
): WorkRailDrag {
  const rememberedWidth = clampWorkRailWidth(current.railWidth);
  return {
    startWidth: current.railCollapsed
      ? COMPACT_WORK_RAIL_WIDTH
      : clampWorkRailWidth(visibleWidth),
    rememberedWidth,
    next: { ...current, railWidth: rememberedWidth },
    moved: false,
  };
}

/** Hysteresis is based on the original pointer position, never the moving
 * handle. Crossing 208 collapses; dragging out to 232 opens a legal expanded
 * width and further movement follows the pointer continuously. */
export function moveWorkRailDrag(
  drag: WorkRailDrag,
  delta: number,
): WorkRailDrag {
  if (
    !Number.isFinite(delta) ||
    (!drag.moved && Math.abs(delta) < RAIL_DRAG_INTENT)
  )
    return drag;
  const raw = drag.startWidth + delta;
  const reachedMinimum =
    raw <= MIN_WORK_RAIL_WIDTH &&
    (drag.startWidth !== MIN_WORK_RAIL_WIDTH || delta <= -RAIL_DRAG_INTENT);
  const railCollapsed = drag.next.railCollapsed
    ? raw < WORK_RAIL_EXPAND_THRESHOLD
    : reachedMinimum;
  return {
    ...drag,
    moved: true,
    next: {
      railCollapsed,
      railWidth: railCollapsed ? drag.rememberedWidth : clampWorkRailWidth(raw),
    },
  };
}

interface WorkTabLayout {
  vertical: boolean;
  railCollapsed: boolean;
  railWidth: number;
  queuesCollapsed: boolean;
}

function readLayout(): WorkTabLayout {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return {
      vertical: saved?.vertical === true,
      railCollapsed: saved?.vertical === true && saved?.railCollapsed === true,
      railWidth:
        typeof saved?.railWidth === "number" && Number.isFinite(saved.railWidth)
          ? clampWorkRailWidth(saved.railWidth)
          : DEFAULT_WORK_RAIL_WIDTH,
      queuesCollapsed: saved?.queuesCollapsed === true,
    };
  } catch {
    return {
      vertical: false,
      railCollapsed: false,
      railWidth: DEFAULT_WORK_RAIL_WIDTH,
      queuesCollapsed: false,
    };
  }
}

export function useWorkTabLayout() {
  const [layout, setLayout] = useState(readLayout);
  // Preview changes chrome and body together but does not overwrite the
  // persisted layout until the pointer is released.
  const [railPreview, setRailPreview] = useState<WorkRailTarget | null>(null);
  const [railResizeEpoch, setRailResizeEpoch] = useState(0);
  const shown =
    layout.vertical && railPreview ? { ...layout, ...railPreview } : layout;
  function save(next: WorkTabLayout): boolean {
    setLayout(next);
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
      return true;
    } catch {
      // The layout still works for this window if storage is unavailable.
      return false;
    }
  }
  const mode: WorkTabMode = !shown.vertical
    ? "horizontal"
    : shown.railCollapsed
      ? "compact"
      : "vertical";

  function selectMode(next: WorkTabMode) {
    if (next === mode && !railPreview) return;
    setRailPreview(null);
    setRailResizeEpoch((epoch) => epoch + 1);
    recordDiagnostic(
      next === "horizontal"
        ? "work_layout_horizontal_started"
        : next === "vertical"
          ? "work_layout_vertical_started"
          : "work_layout_compact_started",
    );
    const persisted = save({
      ...layout,
      vertical: next !== "horizontal",
      railCollapsed: next === "compact",
    });
    recordDiagnostic(
      persisted ? "work_layout_saved" : "work_layout_save_failed",
    );
  }
  return {
    ...shown,
    mode,
    railResizeEpoch,
    selectMode,
    cycleLayout: () =>
      selectMode(
        mode === "horizontal"
          ? "vertical"
          : mode === "vertical"
            ? "compact"
            : "horizontal",
      ),
    toggleQueues: () =>
      save({ ...layout, queuesCollapsed: !layout.queuesCollapsed }),
    previewRailResize: (preview: WorkRailTarget | null) =>
      setRailPreview(layout.vertical ? preview : null),
    setRailWidth: (railWidth: number, railCollapsed?: boolean) => {
      setRailPreview(null);
      return save({
        ...layout,
        railWidth: clampWorkRailWidth(railWidth),
        railCollapsed:
          layout.vertical && (railCollapsed ?? layout.railCollapsed),
      });
    },
  };
}
