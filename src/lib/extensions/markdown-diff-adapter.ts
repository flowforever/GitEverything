import type { DiffContentRevs } from "@/features/diff/DiffSurface";
import { isMarkdownPath } from "@/features/diff/markdown-preview";
import { lineComposerOpen } from "@/features/diff/whitespace-mode";
import {
  recordDiagnostic,
  recordMarkdownPreviewDiagnostic,
} from "@/lib/diagnostics";

/** Fixed host-owned professional Diff contribution. The Core owns selected
 * file/revision identity, actual rendering, sanitization and queries. */
export const MARKDOWN_DIFF_ID = "ge.diff.markdown" as const;
export const MARKDOWN_DIFF_CONTRIBUTION = Object.freeze({
  id: MARKDOWN_DIFF_ID,
  contributes: Object.freeze([
    "diff.markdown.view",
    "diff.markdown.toolbar",
  ] as const),
  authority: "host-read-only-selected-diff-revisions" as const,
});
export type MarkdownDiffView = "raw" | "preview" | "old" | "diff";

type Scope = {
  filePath: string;
  repoPath: string | undefined;
  revs: DiffContentRevs | undefined;
};
export type MarkdownViewAction = {
  identity: string;
  revs: DiffContentRevs | undefined;
  interactive: boolean;
  enabled: boolean;
};
type MarkdownRenderPlan =
  | { kind: "compare" }
  | { kind: "single"; view: "old" | "preview" };

function hasOld(revs: DiffContentRevs | undefined) {
  return revs?.oldRev !== undefined;
}
function hasNew(revs: DiffContentRevs | undefined) {
  return revs?.newRev !== undefined;
}
function hasVersion(revs: DiffContentRevs | undefined) {
  return hasOld(revs) || hasNew(revs);
}
function validView(view: unknown): view is MarkdownDiffView {
  return (
    view === "raw" || view === "preview" || view === "old" || view === "diff"
  );
}

function eligible({ filePath, repoPath, revs }: Scope) {
  return isMarkdownPath(filePath) && !!repoPath && hasVersion(revs);
}

function availableModes(revs: DiffContentRevs | undefined): MarkdownDiffView[] {
  const modes: MarkdownDiffView[] = ["raw"];
  if (hasNew(revs)) modes.push("preview");
  if (hasOld(revs)) modes.push("old");
  if (hasNew(revs) && hasOld(revs)) modes.push("diff");
  return modes;
}

/** Temporary display fallback only, never a persisted preference write. */
function effectiveView(
  preferred: MarkdownDiffView,
  revs: DiffContentRevs | undefined,
): MarkdownDiffView {
  if (preferred === "raw") return "raw";
  if (preferred === "diff" && hasOld(revs) && hasNew(revs)) return "diff";
  if (preferred === "old" && hasOld(revs)) return "old";
  return hasNew(revs) ? "preview" : hasOld(revs) ? "old" : "raw";
}

function displayedMode(view: MarkdownDiffView, revs: DiffContentRevs) {
  return view === "preview" && !hasNew(revs) && hasOld(revs) ? "old" : view;
}

/** Only a real Markdown scope and requested preview mounts an existing
 * renderer. Preserve the old-only preview fallback (including its note),
 * and never let an absent revision implicitly become the working tree. */
function renderPlan(
  scope: Scope,
  view: MarkdownDiffView,
): MarkdownRenderPlan | null {
  if (!eligible(scope) || !validView(view) || view === "raw") return null;
  if (view === "diff" && hasOld(scope.revs) && hasNew(scope.revs))
    return { kind: "compare" };
  return {
    kind: "single",
    view: view === "old" && hasOld(scope.revs) ? "old" : "preview",
  };
}

/** Exact selected file identity and side values (explicit null = checkout;
 * undefined = unavailable). A held/preparing pane may render to settle but
 * can never change global preference or force a retained source view. */
function currentAction(
  captured: MarkdownViewAction,
  current: MarkdownViewAction,
) {
  return (
    captured.interactive &&
    current.interactive &&
    captured.enabled &&
    current.enabled &&
    captured.identity === current.identity &&
    hasVersion(current.revs) &&
    captured.revs?.oldRev === current.revs?.oldRev &&
    captured.revs?.newRev === current.revs?.newRev
  );
}

function choose(
  view: MarkdownDiffView,
  onChange: (view: MarkdownDiffView) => void | boolean,
) {
  if (!validView(view)) return false;
  recordMarkdownPreviewDiagnostic("switch", view, "started");
  if (lineComposerOpen() || onChange(view) === false) {
    recordDiagnostic("diff_toolbar_preference_blocked");
    return false;
  }
  recordMarkdownPreviewDiagnostic("switch", view, "success");
  return true;
}

const provider = Object.freeze({
  eligible,
  availableModes,
  effectiveView,
  displayedMode,
  renderPlan,
  currentAction,
  validView,
  choose,
});
export const hostMarkdownDiff = Object.freeze({
  resolve(id: string) {
    if (id !== MARKDOWN_DIFF_ID)
      throw new Error("Unsupported host Markdown Diff contributor");
    return provider;
  },
});
