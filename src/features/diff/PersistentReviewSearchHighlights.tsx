import { type RefObject, useEffect, useId } from "react";
import {
  type DiffFindScope,
  findDiffText,
  highlightDiffMatches,
} from "./text-search";

export interface PersistentReviewSearch {
  id: number;
  query: string;
  matchCase: boolean;
}

/** Paint minimized MR searches on current review content, independently
 * of page-local Find. Never reveal a match or change the user's scroll. */
export function PersistentReviewSearchHighlights({
  contentRef,
  scope,
  searches,
}: {
  contentRef: RefObject<HTMLDivElement | null>;
  scope: DiffFindScope;
  searches: readonly PersistentReviewSearch[];
}) {
  const owner = useId();
  useEffect(() => {
    const host = contentRef.current;
    if (!host || !searches.some(({ query }) => query)) return;
    let clear: (() => void)[] = [];
    let frame = 0;
    function paint() {
      for (const release of clear) release();
      clear = [];
      // Definition previews have their own source scope rather than the
      // covered diff's scope. The base search excludes isolated previews.
      const sourcePanes = Array.from(
        host?.querySelectorAll<HTMLElement>("[data-find-isolated]") ?? [],
      );
      if (!host) return;
      for (const { id, query, matchCase } of searches) {
        if (!query) continue;
        const matches = [
          ...findDiffText(host, query, matchCase, scope, true).matches,
          ...sourcePanes.flatMap(
            (pane) =>
              findDiffText(pane, query, matchCase, "source", true).matches,
          ),
        ];
        clear.push(
          highlightDiffMatches(`${owner}:minimized:${id}`, matches, -1),
        );
      }
    }
    const observer = new MutationObserver((mutations) => {
      if (
        !mutations.some(
          ({ target, attributeName }) =>
            attributeName === "data-find-source-editor" ||
            !(
              target instanceof Element ? target : target.parentElement
            )?.closest("[data-find-source-editor]"),
        )
      )
        return;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint();
      });
    });
    paint();
    observer.observe(host, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        "hidden",
        "inert",
        "aria-hidden",
        "data-find-source-editor",
        "data-flow-current",
      ],
    });
    return () => {
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      for (const release of clear) release();
    };
  }, [contentRef, owner, scope, searches]);
  return null;
}
