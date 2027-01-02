import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useId,
  useRef,
} from "react";
import { ResizeSeparator } from "@/components/resize-separator";
import { DiffLineDecorations } from "@/features/diff/DiffLineDecorations";
import {
  DiffExpandButtons,
  type PresentationControl,
} from "@/features/diff/DiffPresentationControls";
import type { DiffChangeIndex } from "@/features/diff/diff-presentation-model";
import type { DiffSources } from "@/features/diff/diff-presentation-source";
import "@/features/diff/diff-presentation.css";
import { DiffGoToLine } from "@/features/diff/DiffGoToLine";
import { DiffTextSearch } from "@/features/diff/DiffTextSearch";
import {
  type DiffRenderProbe,
  useDiffRenderProbe,
} from "@/features/diff/diff-render-diagnostics";
import { useRenderedTextCaret } from "@/features/diff/rendered-text-caret";
import { useDiffRowFocus } from "@/features/diff/row-focus";
import { useSplitTextSelection } from "@/features/diff/split-text-selection";
import { useDiffLayoutStore } from "@/lib/stores/diff-layout";
import { useContainerWidth } from "@/lib/use-container-width";
import "./diff-columns.css";

const DiffSearchScope = createContext(false);

/** A containing page owns the find action for the diff renderers it hosts. */
export function SuppressNestedDiffSearch({
  children,
}: {
  children: ReactNode;
}) {
  return <DiffSearchScope value>{children}</DiffSearchScope>;
}

/** Adjusts either library split layout without replacing its tables or widgets. */
export function DiffColumns({
  mode,
  children,
  searchable = false,
  focusIdentity,
  unchanged = false,
  renderProbe,
  presentation,
  qualifiedViewport = false,
}: {
  mode: "split" | "unified";
  children: ReactNode;
  searchable?: boolean;
  focusIdentity?: string;
  unchanged?: boolean;
  renderProbe?: DiffRenderProbe;
  qualifiedViewport?: boolean;
  presentation?: {
    control: PresentationControl;
    model: DiffChangeIndex | null;
    sources: DiffSources;
    patch: string;
    filePath: string;
    available: boolean;
    oldExists: boolean;
    newExists: boolean;
    active: boolean;
    disabled?: boolean;
  };
}) {
  const side = presentation?.control.value.side ?? "split";
  const expanded = side !== "split";
  const hasSide =
    side === "old" ? presentation?.oldExists : presentation?.newExists;
  const unavailable = expanded && (!presentation?.available || !hasSide);

  const [measureRef, width] = useContainerWidth<HTMLDivElement>();
  const contentRef = useRef<HTMLDivElement>(null);
  useDiffRenderProbe(contentRef, mode, expanded ? undefined : renderProbe);
  useDiffRowFocus(contentRef, mode, focusIdentity, !qualifiedViewport);
  useRenderedTextCaret(contentRef, false, focusIdentity);
  useSplitTextSelection(contentRef, mode === "split");
  const parentSearch = useContext(DiffSearchScope);
  const id = useId();
  const preferred = useDiffLayoutStore((s) => s.oldPanePercent);
  const setPercent = useDiffLayoutStore((s) => s.setOldPanePercent);
  const measuredWidth = width !== null && width > 0 ? width : null;
  const min =
    measuredWidth === null
      ? 20
      : Math.min(50, Math.max(20, (240 / measuredWidth) * 100));
  const max = 100 - min;
  const percent = Math.min(max, Math.max(min, preferred));
  const rounded = Math.round(percent * 10) / 10;
  return (
    <div
      ref={measureRef}
      id={id}
      className="gd-diff-columns"
      data-unchanged-split={unchanged && mode === "split" ? "" : undefined}
      data-ge-expanded={expanded ? side : undefined}
      data-ge-gutter-only={presentation?.control.value.gutterOnly || undefined}
      data-ge-blame={presentation?.control.value.blame || undefined}
      data-ge-expand-controls={
        (presentation && (expanded || mode === "split")) || undefined
      }
      style={
        {
          "--gd-diff-old-width": `${percent}%`,
          "--gd-diff-old-width-px":
            measuredWidth === null
              ? undefined
              : `${(measuredWidth * percent) / 100}px`,
          "--gd-diff-new-width-px":
            measuredWidth === null
              ? undefined
              : `${(measuredWidth * (100 - percent)) / 100}px`,
        } as CSSProperties
      }
    >
      <DiffGoToLine contentRef={contentRef} identity={focusIdentity} />
      {searchable && !parentSearch && (
        <DiffTextSearch contentRef={contentRef} />
      )}
      {presentation && (
        <DiffExpandButtons
          control={presentation.control}
          mode={mode}
          disabled={presentation.disabled || !presentation.active}
        />
      )}
      <div
        ref={contentRef}
        data-gd-diff-row-focus
        tabIndex={0}
        role="group"
        className="relative min-w-0 outline-none"
      >
        <DiffSearchScope value={searchable || parentSearch}>
          {unavailable ? (
            <div
              className="ge-diff-empty-side"
              data-ge-empty-side
              role="status"
            >
              {hasSide
                ? "Full file context unavailable for this version. Restore split view to inspect the available diff."
                : "This file has no version on this side."}
            </div>
          ) : (
            children
          )}
        </DiffSearchScope>
        {presentation && (
          <DiffLineDecorations
            hostRef={contentRef}
            value={presentation.control.value}
            patch={presentation.patch}
            model={presentation.model}
            sources={presentation.sources}
            filePath={presentation.filePath}
            active={presentation.active}
          />
        )}
      </div>
      {mode === "split" && !expanded && !unchanged && max > min && (
        <ResizeSeparator
          label="Resize old and new diff panes"
          controls={id}
          min={min}
          max={max}
          value={percent}
          valueText={`Old pane ${rounded}%, new pane ${Math.round((100 - percent) * 10) / 10}%`}
          onValueChange={setPercent}
          pixelsPerUnit={measuredWidth === null ? 1 : measuredWidth / 100}
          step={2}
          largeStep={10}
          style={{ left: "var(--gd-diff-old-width)", marginLeft: -4 }}
        />
      )}
    </div>
  );
}
