import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { usePanelActive } from "@/components/panel-portal";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  hostMarkdownDiff,
  MARKDOWN_DIFF_ID,
  type MarkdownDiffView,
} from "@/lib/extensions/markdown-diff-adapter";
import { useLatestRef } from "@/lib/use-latest-ref";
import type { DiffContentRevs } from "./DiffSurface";
import { useDiffPaneHold } from "./diff-pane-hold";
import { MARKDOWN_SOURCE_REQUEST } from "./markdown-preview";
import { lineComposerOpen } from "./whitespace-mode";

export const FILE_VIEW_KEY = "gitdesktop.review.file-view.v1";
export const MARKDOWN_VIEW_KEY = "gitdesktop.review.markdown-view.v1";
export const WORD_WRAP_KEY = "gitdesktop.review.word-wrap.v1";
const EVENT = "gitdesktop-review-view-preferences";
const memory = new Map<string, string>();
const markdown = hostMarkdownDiff.resolve(MARKDOWN_DIFF_ID);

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

function readWordWrap() {
  return read(WORD_WRAP_KEY) !== "off";
}
export function setWordWrapPreference(wrap: boolean) {
  if (!lineComposerOpen()) write(WORD_WRAP_KEY, wrap ? "on" : "off");
}
export function useWordWrapPreference() {
  return [
    useSyncExternalStore(subscribe, readWordWrap, () => true),
    setWordWrapPreference,
  ] as const;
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
const leaveFullPreferenceUnsubscribed = () => () => undefined;

export function useFullFilePreference() {
  const active = usePanelActive();
  // React Activity disconnects hidden effects, but can still render a hidden
  // subtree at low priority. A fresh storage read there must not expand all
  // concealed diffs. Retain each previously painted mode until reactivation;
  // a cold hidden panel starts with the cheaper Diff mode.
  const live = useSyncExternalStore(
    active ? subscribe : leaveFullPreferenceUnsubscribed,
    readFull,
    () => false,
  );
  const [shown, setShown] = useState(() => active && live);
  if (active && shown !== live) setShown(live);
  return [shown, setFullFilePreference] as const;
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
  return markdown.effectiveView(preferred, revs);
}

export function useMarkdownFileView(
  identity: string,
  revs: DiffContentRevs | undefined,
  enabled = true,
) {
  const [preferred, setPreferred] = useMarkdownPreference();
  const { interactive } = useDiffPaneHold();
  const oldRev = revs?.oldRev;
  const newRev = revs?.newRev;
  const action = useMemo(
    () => ({ identity, revs: { oldRev, newRev }, interactive, enabled }),
    [identity, oldRev, newRev, interactive, enabled],
  );
  const scopeKey = JSON.stringify({ identity, oldRev, newRev });
  const current = useLatestRef({ ...action, preferred });
  const [forced, setForced] = useState<{
    scopeKey: string;
    preferred: MarkdownDiffView;
  } | null>(null);
  if (
    forced &&
    (!interactive ||
      !enabled ||
      forced.scopeKey !== scopeKey ||
      forced.preferred !== preferred)
  )
    setForced(null);
  const view =
    forced?.scopeKey === scopeKey && forced.preferred === preferred
      ? "raw"
      : effectiveMarkdownView(preferred, revs);
  const onChange = (next: MarkdownDiffView) => {
    if (
      !markdown.validView(next) ||
      !markdown.currentAction(action, current.current) ||
      lineComposerOpen()
    )
      return false;
    setForced(null);
    setPreferred(next);
    return true;
  };
  const requestRaw = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const reveal = () => {
        if (
          markdown.currentAction(action, current.current) &&
          current.current.preferred === preferred
        )
          setForced({ scopeKey, preferred });
      };
      node.addEventListener(MARKDOWN_SOURCE_REQUEST, reveal);
      return () => node.removeEventListener(MARKDOWN_SOURCE_REQUEST, reveal);
    },
    [action, scopeKey, preferred],
  );
  return [view, onChange, requestRaw] as const;
}
