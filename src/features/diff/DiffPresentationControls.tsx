import {
  ArrowsInSimpleIcon,
  ArrowsOutSimpleIcon,
  ClockCounterClockwiseIcon,
  ListBulletsIcon,
  SidebarSimpleIcon,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { openDiffHistory } from "@/features/history/diff-history-request";
import type { DiffPresentation, DiffSideMode } from "./diff-presentation-model";
import type { DiffSources } from "./diff-presentation-source";
import { lineComposerOpen } from "./whitespace-mode";
export type PresentationControl = {
  value: DiffPresentation;
  change: (patch: Partial<DiffPresentation>) => void;
};
export function DiffPresentationToolbar({
  control,
  sources,
  disabled = false,
}: {
  control: PresentationControl;
  sources: DiffSources;
  disabled?: boolean;
}) {
  const { value, change } = control;
  const history =
    value.side === "old" ? sources.old : (sources.new ?? sources.old);
  return (
    <span className="ge-diff-presentation-controls">
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="View History"
        title="View History"
        disabled={disabled || !history}
        onClick={() => {
          if (history)
            openDiffHistory({
              repoPath: history.repoPath,
              path: history.path,
              revision: history.revision,
              kind: "file",
              lens: history.lens,
            });
        }}
      >
        <ClockCounterClockwiseIcon aria-hidden className="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="xs"
        aria-label="Blame"
        title="Blame"
        aria-pressed={value.blame}
        disabled={disabled}
        onClick={() => change({ blame: !value.blame })}
      >
        <ListBulletsIcon aria-hidden className="size-3.5" />
        <span className="ge-diff-presentation-label">Blame</span>
      </Button>
      <Button
        variant="ghost"
        size="xs"
        aria-label="Gutter only"
        title="Gutter only"
        aria-pressed={value.gutterOnly}
        disabled={disabled}
        onClick={() => change({ gutterOnly: !value.gutterOnly })}
      >
        <SidebarSimpleIcon aria-hidden className="size-3.5" />
        <span className="ge-diff-presentation-label">Gutter</span>
      </Button>
    </span>
  );
}
export function DiffExpandButtons({
  control,
  mode,
  disabled = false,
}: {
  control: PresentationControl;
  mode: "split" | "unified";
  disabled?: boolean;
}) {
  const expanded = control.value.side !== "split";
  if (!expanded && mode !== "split") return null;
  const pick = (side: DiffSideMode) => {
    if (!lineComposerOpen()) control.change({ side });
  };
  return (
    <div
      className="ge-diff-expand-controls"
      data-mode={expanded ? "expanded" : "split"}
    >
      {expanded ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="ge-diff-expand-control"
          data-side="single"
          aria-label="Restore split view"
          title="Restore split view"
          disabled={disabled}
          onClick={() => pick("split")}
        >
          <ArrowsInSimpleIcon aria-hidden className="size-3.5" />
        </Button>
      ) : (
        <>
          <Button
            variant="ghost"
            size="icon-xs"
            className="ge-diff-expand-control"
            data-side="old"
            aria-label="Expand before version"
            title="Expand before version"
            disabled={disabled}
            onClick={() => pick("old")}
          >
            <ArrowsOutSimpleIcon aria-hidden className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            className="ge-diff-expand-control"
            data-side="new"
            aria-label="Expand after version"
            title="Expand after version"
            disabled={disabled}
            onClick={() => pick("new")}
          >
            <ArrowsOutSimpleIcon aria-hidden className="size-3.5" />
          </Button>
        </>
      )}
    </div>
  );
}
