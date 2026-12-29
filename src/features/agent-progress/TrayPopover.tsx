import {
  ArrowUpRightIcon as ArrowUpRight,
  CaretRightIcon,
  CircleIcon as CircleDot,
  ClockIcon,
  GearIcon,
  GitBranchIcon as GitBranch,
  GitMergeIcon as GitMerge,
  PowerIcon as Power,
  PulseIcon,
  ArrowClockwiseIcon as RefreshCw,
} from "@phosphor-icons/react";
import { invoke } from "@tauri-apps/api/core";
import { useCallback, useEffect, useRef, useState } from "react";
import "./tray-popover.css";

export interface TrayWorktreeRow {
  project: string;
  worktree: string;
  fileCount: number;
  editing: boolean;
  timestamp: number;
}
interface TrayMrRow {
  title: string;
  project: string;
  author: string | null;
  number: number;
  createdAt: number;
  isDraft: boolean;
}
export interface TraySnapshot {
  generation: number;
  days: number;
  worktrees: TrayWorktreeRow[];
  mine: TrayMrRow[];
  team: TrayMrRow[];
  historyHours: number;
}

export type WorktreeRange = "1h" | "4h" | "Today" | "3 days";
const WORKTREE_RANGES: WorktreeRange[] = ["1h", "4h", "Today", "3 days"];
const RANGE_KEY = "giteverything.tray-worktree-range";
const initialRange = (): WorktreeRange => {
  try {
    const range = localStorage.getItem(RANGE_KEY);
    return WORKTREE_RANGES.find((r) => r === range) ?? "4h";
  } catch {
    return "4h";
  }
};
export function worktreeCutoff(range: WorktreeRange, now: number) {
  if (range === "Today") {
    const day = new Date(now);
    return day.setHours(0, 0, 0, 0);
  }
  const hours = range === "1h" ? 1 : range === "4h" ? 4 : 72;
  return now - hours * 3_600_000;
}
export function visibleWorktrees(
  rows: TrayWorktreeRow[],
  range: WorktreeRange,
  now: number,
) {
  const cutoff = worktreeCutoff(range, now);
  return rows
    .map((row, index) => ({ row, index }))
    .filter(
      ({ row }) =>
        row.editing || (row.timestamp >= cutoff && row.timestamp <= now),
    )
    .sort(
      (a, b) =>
        Number(b.row.editing) - Number(a.row.editing) ||
        b.row.timestamp - a.row.timestamp,
    );
}
function age(timestamp: number, now: number) {
  const mins = Math.max(0, Math.floor((now - timestamp) / 60_000));
  return mins < 1
    ? "Just now"
    : mins < 60
      ? `${mins}m`
      : mins < 1440
        ? `${Math.floor(mins / 60)}h`
        : `${Math.floor(mins / 1440)}d`;
}
type Action =
  | "worktree"
  | "mine"
  | "team"
  | "open"
  | "quit"
  | "close"
  | "refresh"
  | "range"
  | "settings"
  | "view-mine"
  | "view-team";
export function TrayPopover({
  snapshot,
  onAction,
  error,
  activityUnavailable = false,
}: {
  snapshot: TraySnapshot | null;
  onAction: (action: Action, index?: number, days?: number) => void;
  error?: string;
  activityUnavailable?: boolean;
}) {
  const [range, setRange] = useState(initialRange);
  const now = Date.now();
  // Cached reports may be displayed as last-known activity during a failed
  // refresh, but an unverified in-flight edit must not look live. Filter
  // after the index is captured so the native action still uses its exact
  // original snapshot index, never a re-numbered visible row.
  const worktrees = visibleWorktrees(
    snapshot?.worktrees ?? [],
    range,
    now,
  ).filter(({ row }) => !activityUnavailable || !row.editing);
  const active = worktrees.filter(({ row }) => row.editing);
  const recent = worktrees.filter(({ row }) => !row.editing);
  const editingCount = active.length;
  const renderWorktree = ({
    row,
    index,
  }: {
    row: TrayWorktreeRow;
    index: number;
  }) => (
    <button
      key={index}
      className={`tray-row ${row.editing ? "tray-editing" : ""}`}
      onClick={() => onAction("worktree", index)}
      title={`${row.project} · ${row.worktree}`}
    >
      <span className="tray-row-icon">
        {row.editing ? <PulseIcon size={18} /> : <ClockIcon size={18} />}
      </span>
      <span className="tray-row-content">
        <span className="tray-row-title">{row.project}</span>
        <span className="tray-row-meta">
          {row.worktree} · {row.fileCount} {row.editing ? "editing" : "changed"}{" "}
          {row.fileCount === 1 ? "file" : "files"}
        </span>
      </span>
      <span className="tray-row-status">
        {row.editing ? "Now" : age(row.timestamp, now)}
      </span>
      <CaretRightIcon size={12} className="tray-muted" />
    </button>
  );
  const selectRange = (r: WorktreeRange) => {
    setRange(r);
    try {
      localStorage.setItem(RANGE_KEY, r);
    } catch {
      /* session remains selected */
    }
  };
  return (
    <main className="tray-panel" aria-label="GitEverything activity">
      <header className="tray-header">
        <span className="tray-brand">
          <GitBranch size={19} aria-hidden="true" />
        </span>
        <div>
          <strong>GitEverything</strong>
          <small>Activity & review</small>
        </div>
        <button
          className="tray-icon-button"
          aria-label="Refresh activity"
          onClick={() => onAction("refresh")}
        >
          <RefreshCw size={16} />
        </button>
        <button
          className="tray-icon-button"
          aria-label="Agent integration settings"
          onClick={() => onAction("settings")}
        >
          <GearIcon size={16} />
        </button>
      </header>
      <div className="tray-scroll">
        <section aria-label="Active Worktrees">
          <div className="tray-section-heading">
            <h2>
              Active Worktrees{" "}
              <span className="tray-count">{editingCount}</span>
            </h2>
            {editingCount > 0 && (
              <span className="tray-live">
                <span />
                Editing now
              </span>
            )}
          </div>
          {active.length ? (
            active.map(renderWorktree)
          ) : (
            <p className="tray-empty">
              {activityUnavailable
                ? "Active edits unavailable"
                : snapshot
                  ? "No active edits"
                  : "Loading activity…"}
            </p>
          )}
        </section>
        <section aria-label="Recent Worktrees">
          <div className="tray-section-heading">
            <h2>
              Recent Worktrees{" "}
              <span className="tray-count">{recent.length}</span>
            </h2>
          </div>
          <div className="tray-segment" aria-label="Worktree activity range">
            {WORKTREE_RANGES.map((r) => (
              <button
                key={r}
                aria-pressed={range === r}
                onClick={() => selectRange(r)}
              >
                {r}
              </button>
            ))}
          </div>
          {recent.length ? (
            recent.map(renderWorktree)
          ) : (
            <p className="tray-empty">
              {snapshot
                ? "No recorded activity in this range"
                : "Loading activity…"}
            </p>
          )}
          {range === "3 days" && (
            <p className="tray-note">
              History is collected locally since tracking began.
            </p>
          )}
        </section>
        <section className="tray-mrs" aria-label="Merge Requests">
          <div className="tray-section-heading">
            <h2>
              Merge Requests{" "}
              <span className="tray-count">
                {(snapshot?.mine.length ?? 0) + (snapshot?.team.length ?? 0)}
              </span>
            </h2>
            <span className="tray-muted">Newly opened</span>
          </div>
          <div className="tray-segment" aria-label="Merge Request range">
            {([1, 3, 7] as const).map((days) => (
              <button
                key={days}
                aria-pressed={(snapshot?.days ?? 1) === days}
                onClick={() => onAction("range", undefined, days)}
              >
                {days === 1 ? "24h" : days === 3 ? "3 days" : "1 week"}
              </button>
            ))}
          </div>
          {(["mine", "team"] as const).map((group) => {
            const rows = snapshot?.[group] ?? [];
            return (
              <div key={group} className="tray-mr-group">
                <h3>
                  {group === "mine"
                    ? "My Merge Requests"
                    : "Team Merge Requests"}{" "}
                  <span className="tray-count">{rows.length}</span>
                  <button
                    className="tray-view-all"
                    onClick={() =>
                      onAction(group === "mine" ? "view-mine" : "view-team")
                    }
                  >
                    View all →
                  </button>
                </h3>
                {rows.length === 0 && (
                  <p className="tray-empty">
                    {snapshot ? "No new merge requests" : "Loading…"}
                  </p>
                )}
                {rows.map((row, index) => (
                  <button
                    key={`${snapshot?.generation}-${index}`}
                    className={`tray-row tray-${group}-row`}
                    onClick={() => onAction(group, index)}
                    title={row.title}
                  >
                    <span className="tray-row-icon tray-mr-icon">
                      <GitMerge size={17} />
                    </span>
                    <span className="tray-row-content">
                      <span className="tray-row-title">
                        <span className="tray-number">!{row.number}</span>{" "}
                        {row.title}
                      </span>
                      <span className="tray-row-meta">
                        {row.project}
                        {row.author ? ` · @${row.author}` : ""}
                      </span>
                    </span>
                    <span className="tray-row-status">
                      {row.isDraft && <span className="tray-draft">Draft</span>}
                      {age(row.createdAt, now)}
                    </span>
                    <CaretRightIcon size={12} className="tray-muted" />
                  </button>
                ))}
              </div>
            );
          })}
        </section>
      </div>
      {error && (
        <p role="status" className="tray-error">
          <CircleDot size={14} />
          {error}
        </p>
      )}
      <footer className="tray-footer">
        <div className="tray-footer-actions">
          <button onClick={() => onAction("open")}>
            <ArrowUpRight size={16} />
            Open GitEverything
          </button>
          <button onClick={() => onAction("quit")}>
            <Power size={16} />
            Quit
          </button>
        </div>
        <div className="tray-footer-note">
          <span>Click an entry to open its review</span>
          <span>Esc to close</span>
        </div>
      </footer>
    </main>
  );
}
export function TrayPopoverWindow() {
  const [snapshot, setSnapshot] = useState<TraySnapshot | null>(null);
  const [error, setError] = useState("");
  const [activityUnavailable, setActivityUnavailable] = useState(false);
  const request = useRef(0);
  const generation = useRef<number | null>(null);
  const reload = useCallback(async () => {
    const current = ++request.current;
    try {
      const next = await invoke<TraySnapshot>("tray_popover_snapshot");
      // A late result must not restore an old edit pulse, clear a newer
      // failure, or undo a newer successful reconnect.
      if (current !== request.current) return;
      if (generation.current !== null && next.generation < generation.current)
        return;
      generation.current = next.generation;
      setSnapshot(next);
      setActivityUnavailable(false);
      setError("");
    } catch {
      if (current !== request.current) return;
      setActivityUnavailable(true);
      setError("Activity unavailable");
    }
  }, []);
  useEffect(() => {
    const refresh = () => {
      void reload();
    };
    const id = window.setInterval(() => {
      if (document.hasFocus()) refresh();
    }, 1000);
    refresh();
    const keydown = (event: KeyboardEvent) => {
      if (event.key === "Escape")
        void invoke("tray_popover_action", { action: "close" });
    };
    window.addEventListener("keydown", keydown);
    window.addEventListener("focus", refresh);
    return () => {
      ++request.current;
      clearInterval(id);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("focus", refresh);
    };
  }, [reload]);
  const handle = (action: Action, index?: number, days?: number) => {
    setError("");
    void invoke("tray_popover_action", {
      action,
      index,
      days,
      generation: snapshot?.generation,
    })
      .then(() => reload())
      .catch(() => {
        setActivityUnavailable(true);
        setError("Activity changed. Please try again.");
        void reload();
      });
  };
  return (
    <TrayPopover
      snapshot={snapshot}
      onAction={handle}
      error={error}
      activityUnavailable={activityUnavailable}
    />
  );
}
