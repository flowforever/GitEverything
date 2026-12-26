import { useCallback, useState, useSyncExternalStore } from "react";
import { recordDiagnostic } from "@/lib/diagnostics";
import type { DiffContentRevs } from "./DiffSurface";
import { useDiffPaneHold } from "./diff-pane-hold";
import type { MarkdownDiffView } from "./MarkdownPreview";
import { MARKDOWN_SOURCE_REQUEST } from "./markdown-preview";
import { lineComposerOpen } from "./whitespace-mode";

export const FILE_VIEW_KEY = "gitdesktop.review.file-view.v1";
export const MARKDOWN_VIEW_KEY = "gitdesktop.review.markdown-view.v1";
const EVENT = "gitdesktop-review-view-preferences";
const memory = new Map<string, string>();

function subscribe(listener: () => void) {
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}

function read(key: string) {
  try {
    return memory.get(key) ?? window.localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
    memory.delete(key);
    recordDiagnostic("diff_toolbar_preference_saved");
  } catch {
    memory.set(key, value);
    recordDiagnostic("diff_toolbar_preference_storage_failed");
  }
  window.dispatchEvent(new Event(EVENT));
}

function readFull() {
  return read(FILE_VIEW_KEY) === "full";
}
export function setFullFilePreference(full: boolean) {
  recordDiagnostic(
    full ? "diff_toolbar_full_started" : "diff_toolbar_diff_started",
  );
  if (lineComposerOpen()) {
    recordDiagnostic("diff_toolbar_preference_blocked");
    return;
  }
  write(FILE_VIEW_KEY, full ? "full" : "diff");
}
export function useFullFilePreference() {
  return [
    useSyncExternalStore(subscribe, readFull, () => false),
    setFullFilePreference,
  ] as const;
}

function readMarkdown(): MarkdownDiffView {
  const value = read(MARKDOWN_VIEW_KEY);
  return value === "raw" || value === "preview" || value === "old"
    ? value
    : "diff";
}
export function setMarkdownPreference(view: MarkdownDiffView) {
  if (lineComposerOpen()) {
    recordDiagnostic("diff_toolbar_preference_blocked");
    return;
  }
  write(MARKDOWN_VIEW_KEY, view);
}
export function useMarkdownPreference() {
  return [
    useSyncExternalStore(subscribe, readMarkdown, () => "diff" as const),
    setMarkdownPreference,
  ] as const;
}

/** A missing counterpart is a temporary display fallback, never a preference write. */
export function effectiveMarkdownView(
  preferred: MarkdownDiffView,
  revs: DiffContentRevs | undefined,
): MarkdownDiffView {
  if (preferred === "raw") return "raw";
  const old = revs?.oldRev !== undefined;
  const next = revs?.newRev !== undefined;
  if (preferred === "diff" && old && next) return "diff";
  if (preferred === "old" && old) return "old";
  return next ? "preview" : old ? "old" : "raw";
}

export function useMarkdownFileView(
  identity: string,
  revs: DiffContentRevs | undefined,
) {
  const [preferred, setPreferred] = useMarkdownPreference();
  const { interactive } = useDiffPaneHold();
  const [forced, setForced] = useState<{
    identity: string;
    preferred: MarkdownDiffView;
  } | null>(null);
  if (
    forced &&
    (!interactive ||
      forced.identity !== identity ||
      forced.preferred !== preferred)
  )
    setForced(null);
  const view =
    forced?.identity === identity && forced.preferred === preferred
      ? "raw"
      : effectiveMarkdownView(preferred, revs);
  const onChange = (next: MarkdownDiffView) => {
    if (lineComposerOpen()) return;
    setForced(null);
    setPreferred(next);
  };
  const requestRaw = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const reveal = () => setForced({ identity, preferred });
      node.addEventListener(MARKDOWN_SOURCE_REQUEST, reveal);
      return () => node.removeEventListener(MARKDOWN_SOURCE_REQUEST, reveal);
    },
    [identity, preferred],
  );
  return [view, onChange, requestRaw] as const;
}
