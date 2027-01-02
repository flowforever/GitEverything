import {
  type CSSProperties,
  createContext,
  type ReactNode,
  useContext,
  useId,
  useRef,
} from "react";
import { ResizeSeparator } from "@/components/resize-separator";
import { DiffGoToLine } from "@/features/diff/DiffGoToLine";
import { DiffTextSearch } from "@/features/diff/DiffTextSearch";
import {
  type DiffRenderProbe,
  useDiffRenderProbe,
} from "@/features/diff/diff-render-diagnostics";
import { useRenderedTextCaret } from "@/features/diff/rendered-text-caret";
import { useDiffRowFocus } from "@/features/diff/row-focus";
import { useSplitTextSelection } from "@/features/diff/split-text-selection";
import { useT } from "@/lib/i18n/runtime";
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
}: {
  mode: "split" | "unified";
  children: ReactNode;
  searchable?: boolean;
  focusIdentity?: string;
  unchanged?: boolean;
  renderProbe?: DiffRenderProbe;
}) {
  const t = useT();
  const [measureRef, width] = useContainerWidth<HTMLDivElement>();
  const contentRef = useRef<HTMLDivElement>(null);
  useDiffRenderProbe(contentRef, mode, renderProbe);
  useDiffRowFocus(contentRef, mode, focusIdentity);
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
      {mode === "split" && !unchanged && (
        <div className="ge-diff-sides">
          <span>
            {t("Before")} · {t("Base version")}
          </span>
          <span>
            {t("After")} · {t("Compared version")}
          </span>
        </div>
      )}
      <div
        ref={contentRef}
        data-gd-diff-row-focus
        tabIndex={0}
        role="group"
        className="relative min-w-0 outline-none"
      >
        <DiffSearchScope value={searchable || parentSearch}>
          {children}
        </DiffSearchScope>
      </div>
      {mode === "split" && !unchanged && max > min && (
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
