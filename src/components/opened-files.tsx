import { CaretDownIcon, CaretRightIcon, XIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { FileTreeFileGlyph } from "@/components/file-tree-row";
import {
  RailSectionDivider,
  useRailSectionResize,
} from "@/components/rail-section-resize";
import { Button } from "@/components/ui/button";
import { recordDiagnostic } from "@/lib/diagnostics";
import { useT } from "@/lib/i18n/runtime";
import { cn } from "@/lib/utils";

const EMPTY: readonly string[] = [];

/** Opened files are scoped to a resolved checkout/snapshot, never just a
 * basename. Observe source choices from every entry point, including direct
 * symbol navigation and restored file history. */
export function useOpenedFiles(scope: string, selectedSource: string | null) {
  const [state, setState] = useState<{
    scope: string;
    observed: string | null;
    paths: readonly string[];
  }>({ scope, observed: null, paths: EMPTY });
  let paths = state.scope === scope ? state.paths : EMPTY;
  if (state.scope !== scope || state.observed !== selectedSource) {
    if (selectedSource && !paths.includes(selectedSource))
      paths = [...paths, selectedSource];
    setState({ scope, paths, observed: selectedSource });
  }
  return {
    paths,
    close(path: string) {
      setState((old) =>
        old.scope === scope
          ? { ...old, paths: old.paths.filter((entry) => entry !== path) }
          : old,
      );
    },
  };
}

export type OpenedFilesModel = {
  paths: readonly string[];
  current: string | null;
  onSelect: (path: string) => void;
  onClose: (path: string) => void;
  disabled?: boolean;
};

function OpenedRows({ model }: { model: OpenedFilesModel }) {
  const t = useT();
  return (
    <ul
      aria-label={t("Opened Files")}
      className="ge-opened-files-list m-0 list-none px-1.5 pb-1"
    >
      {model.paths.map((path) => {
        const slash = path.lastIndexOf("/");
        const name = path.slice(slash + 1);
        const parent = slash >= 0 ? path.slice(0, slash) : t("Repository root");
        const selected = model.current === path;
        return (
          <li
            key={path}
            data-opened-file=""
            className={cn(
              "group flex min-w-0 items-center rounded-md pr-1",
              selected ? "bg-primary/10 text-primary" : "hover:bg-muted/60",
            )}
          >
            <button
              type="button"
              className="flex min-h-10 min-w-0 flex-1 items-center gap-2 px-2 py-1 text-left text-xs focus-visible:outline-ring"
              title={path}
              aria-label={`${t("Open file")} ${path}`}
              aria-current={selected ? "true" : undefined}
              disabled={model.disabled}
              onClick={() => {
                recordDiagnostic("opened_file_select_started");
                model.onSelect(path);
                recordDiagnostic("opened_file_selected");
              }}
            >
              <FileTreeFileGlyph path={path} tree={false} />
              <span className="min-w-0 flex-1">
                <span
                  className={cn("block truncate", selected && "font-semibold")}
                >
                  {name}
                </span>
                <span className="block truncate text-[10px] text-muted-foreground">
                  {parent}
                </span>
              </span>
            </button>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`${t("Close file")} ${path}`}
              title={`${t("Close file")} ${name}`}
              disabled={model.disabled}
              onClick={() => {
                recordDiagnostic("opened_file_close_started");
                model.onClose(path);
                recordDiagnostic("opened_file_closed");
              }}
              className="shrink-0 text-muted-foreground"
            >
              <XIcon aria-hidden />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

export function OpenedFilesSection({
  model,
  expanded: controlledExpanded,
  onExpandedChange,
  resizable = false,
  resizeRepoPath,
}: {
  model: OpenedFilesModel;
  expanded?: boolean;
  onExpandedChange?: (value: boolean) => void;
  resizable?: boolean;
  resizeRepoPath?: string;
}) {
  const t = useT();
  const [ownExpanded, setOwnExpanded] = useState(true);
  const expanded = controlledExpanded ?? ownExpanded;
  const setExpanded = onExpandedChange ?? setOwnExpanded;
  const sizing = useRailSectionResize({
    enabled: resizable && model.paths.length > 0,
    expanded,
    containerSelector: "[data-repository-changes-panel]",
    reserve: 220,
    initialMax: 144,
    preference:
      resizable && resizeRepoPath
        ? { repoPath: resizeRepoPath, section: "opened-files" }
        : undefined,
  });
  if (model.paths.length === 0) return null;
  return (
    <section
      ref={sizing.sectionRef}
      className={cn(
        "shrink-0",
        (!resizable || !expanded) && "border-t border-border/40",
      )}
    >
      {resizable && expanded && (
        <RailSectionDivider label={t("Resize Opened Files")} section={sizing} />
      )}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          recordDiagnostic("opened_files_group_toggle_started");
          setExpanded(!expanded);
          recordDiagnostic("opened_files_group_toggled");
        }}
        className="flex h-7 w-full items-center gap-1.5 px-2 text-left text-xs font-medium text-muted-foreground hover:bg-muted/60"
      >
        {expanded ? (
          <CaretDownIcon aria-hidden />
        ) : (
          <CaretRightIcon aria-hidden />
        )}
        {t("Opened Files")}
        <span className="ge-rail-flyout-chip">{model.paths.length}</span>
      </button>
      {expanded && (
        <div
          ref={sizing.bodyRef}
          id={sizing.bodyId}
          style={sizing.style}
          className={cn("overflow-y-auto", !resizable && "max-h-[144px]")}
        >
          <OpenedRows model={model} />
        </div>
      )}
    </section>
  );
}
export function openedFileFallback(paths: readonly string[], closing: string) {
  const index = paths.indexOf(closing);
  return index < 0 ? null : (paths[index + 1] ?? paths[index - 1] ?? null);
}
