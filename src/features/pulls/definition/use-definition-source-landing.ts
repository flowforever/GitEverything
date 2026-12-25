import { type RefObject, useContext, useEffect } from "react";
import { recordNavigationDiagnostic } from "@/lib/diagnostics";
import { useUiStore } from "@/lib/stores/ui";
import { DefinitionSourceOpenContext } from "./open-unchanged-source";

export function useDefinitionSourceLanding(
  contentRef: RefObject<HTMLDivElement | null>,
  repoPath: string,
  path: string,
  revision: string | null,
  source: string | undefined,
  settled: boolean,
) {
  const context = useContext(DefinitionSourceOpenContext);
  const target = context?.landing;
  const consume = context?.consume;
  useEffect(() => {
    if (
      !target ||
      !consume ||
      !settled ||
      target.repoPath !== repoPath ||
      target.path !== path ||
      target.sha !== (revision ?? "worktree")
    )
      return;
    const host = contentRef.current;
    if (!host) return;
    let completed = false;
    let loadingEditor = false;
    const current = () =>
      !completed && useUiStore.getState().interactionEpoch === target.epoch;
    function finish(outcome: "success" | "cancelled" | "failed") {
      if (completed) return;
      completed = true;
      recordNavigationDiagnostic({
        mode: "definition",
        stage: "source",
        outcome,
      });
      consume?.(target!);
    }
    if (source !== target.text || !current()) {
      finish("cancelled");
      return;
    }
    function land() {
      if (completed) return;
      if (!current()) {
        finish("cancelled");
        return;
      }
      const editor = host?.querySelector<HTMLElement>(".cm-editor");
      if (editor) {
        if (loadingEditor) return;
        loadingEditor = true;
        void import("@uiw/react-codemirror")
          .then(({ EditorView }) => {
            if (!current()) {
              finish("cancelled");
              return;
            }
            const view = EditorView.findFromDOM(editor);
            if (!view || target!.line > view.state.doc.lines) {
              finish("failed");
              return;
            }
            const line = view.state.doc.line(target!.line);
            view.dispatch({
              selection: {
                anchor: Math.min(line.to, line.from + target!.column),
              },
              effects: EditorView.scrollIntoView(line.from, { y: "center" }),
            });
            view.focus();
            finish("success");
          })
          .catch(() => finish("failed"));
        return;
      }
      const pre = host?.querySelector<HTMLElement>("pre[data-find-source]");
      if (!pre) return;
      const text = pre.textContent ?? "";
      const lines = text.split("\n");
      if (target!.line < 1 || target!.line > lines.length) {
        finish("failed");
        return;
      }
      let offset =
        lines
          .slice(0, target!.line - 1)
          .reduce((sum, line) => sum + line.length + 1, 0) +
        Math.min(lines[target!.line - 1].length, target!.column);
      const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (
        node &&
        offset >= (node.textContent?.length ?? 0) &&
        node.nextSibling
      ) {
        offset -= node.textContent?.length ?? 0;
        node = walker.nextNode();
      }
      while (node && offset > (node.textContent?.length ?? 0)) {
        offset -= node.textContent?.length ?? 0;
        node = walker.nextNode();
      }
      if (!node) {
        finish("failed");
        return;
      }
      const range = document.createRange();
      range.setStart(node, offset);
      range.collapse(true);
      const rect = range.getBoundingClientRect();
      for (
        let element = pre.parentElement;
        element;
        element = element.parentElement
      ) {
        if (
          element.clientHeight > 0 &&
          element.scrollHeight > element.clientHeight &&
          /auto|scroll/.test(getComputedStyle(element).overflowY)
        ) {
          element.scrollTop +=
            rect.top -
            element.getBoundingClientRect().top -
            element.clientHeight / 2;
          break;
        }
      }
      pre.focus({ preventScroll: true });
      finish("success");
    }
    const observer = new MutationObserver(land);
    observer.observe(host, { childList: true, subtree: true });
    const timeout = setTimeout(() => finish("failed"), 3000);
    land();
    return () => {
      completed = true;
      observer.disconnect();
      clearTimeout(timeout);
    };
  }, [contentRef, consume, path, repoPath, revision, settled, source, target]);
}
