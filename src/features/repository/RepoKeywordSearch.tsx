import { useQueryClient } from "@tanstack/react-query";
import {
  type Ref,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { requestMarkdownSourceForLine } from "@/features/diff/markdown-preview";
import { PersistentReviewSearchHighlights } from "@/features/diff/PersistentReviewSearchHighlights";
import {
  literalSearchPattern,
  revealDiffMatch,
} from "@/features/diff/text-search";
import {
  consumeGlobalDiffLanding,
  useGlobalDiffLanding,
} from "@/features/global-search/diff-landing";
import {
  type MinimizedReviewSearch,
  PrDiffSearch,
  type PrDiffSearchHandle,
} from "@/features/pulls/PrDiffSearch";
import type { PrDiffSearchMatch } from "@/features/pulls/pr-diff-search";
import { repoKeys } from "@/lib/git/queries";
import { fileAtRevOptions } from "@/lib/git/queries/workingtree";
import { useUiStore } from "@/lib/stores/ui";
import { useLatestRef } from "@/lib/use-latest-ref";
import {
  type RepoSearchSnapshot,
  repoSearchKey,
  repoUnchangedScope,
  searchRepoChanges,
  validateRepoSearchMatch,
} from "./repo-keyword-search";

const EMPTY = new Map<string, string>();
const BLOCKED =
  '[inert],[hidden],[aria-hidden="true"],[data-flow-current="false"]';

function revealSource(marker: HTMLElement, match: PrDiffSearchMatch) {
  if (requestMarkdownSourceForLine(marker)) return false;
  const pre = marker.querySelector<HTMLElement>("pre[data-find-source]");
  if (!pre || !match.query) return false;
  const text = pre.textContent ?? "";
  const lines = text.split("\n");
  const line = lines[match.line - 1];
  const found = literalSearchPattern(
    match.query,
    match.matchCase ?? false,
  )?.exec(line ?? "");
  if (!found || found.index + 1 !== match.column) return false;
  const start =
    lines
      .slice(0, match.line - 1)
      .reduce((sum, value) => sum + value.length + 1, 0) + found.index;
  const end = start + found[0].length;
  const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let offset = 0;
  let started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (!started && start < offset + length) {
      range.setStart(node, start - offset);
      started = true;
    }
    if (started && end <= offset + length) {
      range.setEnd(node, end - offset);
      revealDiffMatch({ cell: pre, range }, true);
      marker.tabIndex = -1;
      marker.focus({ preventScroll: true });
      return true;
    }
    offset += length;
  }
  return false;
}

function revealMatch(
  host: HTMLElement,
  snapshot: RepoSearchSnapshot,
  match: PrDiffSearchMatch,
) {
  const markers = Array.from(
    host.querySelectorAll<HTMLElement>("[data-diff-file-path]"),
  );
  // The definition-navigation host also labels its surrounding file. A real
  // staging pane stamps its own marker only while its read is current.
  const candidates =
    snapshot.kind === "worktree" && match.source !== "unchanged"
      ? markers.filter(
          (node) =>
            node.dataset.repoSearchStaging !== undefined ||
            node.getAttribute("role") === "group",
        )
      : markers;
  const marker = candidates.find((node) => {
    if (node.dataset.diffFilePath !== match.path || node.closest(BLOCKED))
      return false;
    if (
      snapshot.kind === "commit" &&
      node.dataset.diffHeadSha !== snapshot.hash
    )
      return false;
    if (snapshot.kind === "worktree") {
      const flow = node.closest<HTMLElement>("[data-review-flow-path]");
      const expected =
        match.source === "unchanged"
          ? `preview:${match.path}`
          : `${match.staged ? "staged" : "unstaged"}:${match.path}`;
      if (flow && flow.dataset.reviewFlowPath !== expected) return false;
      if (
        node.dataset.repoSearchStaging &&
        node.dataset.repoSearchStaging !==
          (match.staged ? "staged" : "unstaged")
      )
        return false;
      const selected = useUiStore.getState().selectedFile;
      if (
        match.source !== "unchanged" &&
        (!selected ||
          selected.path !== match.path ||
          selected.staged !== match.staged)
      )
        return false;
    }
    return true;
  });
  if (!marker) return false;
  if (requestMarkdownSourceForLine(marker)) return false;
  if (match.source === "unchanged") return revealSource(marker, match);
  const row = marker
    .querySelector(
      `[data-line-${match.side}-num="${match.line}"],[data-side="${match.side}"] [data-line-num="${match.line}"],.diff-line-${match.side}-num [data-line-num="${match.line}"]`,
    )
    ?.closest<HTMLElement>("tr.diff-line");
  if (!row || !match.query) return false;
  const code =
    row.querySelector<HTMLElement>(`.diff-line-${match.side}-content`) ??
    row.querySelector<HTMLElement>(
      `[data-side="${match.side}"] .diff-line-content-raw,[data-side="${match.side}"] .diff-line-syntax-raw`,
    ) ??
    row.querySelector<HTMLElement>(
      ".diff-line-content-raw,.diff-line-syntax-raw",
    );
  const found = code
    ? literalSearchPattern(match.query, match.matchCase ?? false)?.exec(
        code.textContent ?? "",
      )
    : null;
  if (!found || found.index + 1 !== match.column) return false;
  row.scrollIntoView({ block: "center", inline: "nearest" });
  marker.tabIndex = -1;
  marker.focus({ preventScroll: true });
  return true;
}

/** One global-search UI and result session manager shared by worktree and commit. */
export function RepoKeywordSearch({
  snapshot,
  enabled,
  contentRef,
  onNavigate,
  searchRef,
}: {
  snapshot: RepoSearchSnapshot;
  enabled: boolean;
  contentRef: RefObject<HTMLDivElement | null>;
  onNavigate: (match: PrDiffSearchMatch) => void;
  searchRef?: Ref<PrDiffSearchHandle>;
}) {
  const key = repoSearchKey(snapshot);
  const client = useQueryClient();
  const live = useLatestRef({ key, snapshot, enabled, onNavigate });
  const [searches, setSearches] = useState<readonly MinimizedReviewSearch[]>(
    [],
  );
  const [landing, setLanding] = useState<{
    match: PrDiffSearchMatch;
    epoch: number;
  } | null>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const unchangedScope = useMemo(
    () => repoUnchangedScope(snapshot),
    [snapshot],
  );
  const pendingGlobal = useGlobalDiffLanding((state) => state.pending);
  useEffect(() => {
    if (
      !enabled ||
      !pendingGlobal ||
      pendingGlobal.key !== key ||
      snapshot.kind !== "worktree"
    )
      return;
    let cancelled = false;
    const current = () =>
      !cancelled &&
      active.current &&
      live.current.key === key &&
      live.current.enabled &&
      useUiStore.getState().interactionEpoch === pendingGlobal.epoch &&
      useGlobalDiffLanding.getState().pending === pendingGlobal;
    void (async () => {
      const match = pendingGlobal.match;
      const valid = await validateRepoSearchMatch(snapshot, match);
      if (!current()) return;
      if (!valid) {
        consumeGlobalDiffLanding(pendingGlobal);
        toast.info(
          "This search result has changed. Close the search and run it again.",
        );
        return;
      }
      await client.invalidateQueries({
        queryKey: repoKeys.diff(
          snapshot.repoPath,
          match.path,
          match.staged === true,
        ),
        refetchType: "active",
      });
      if (!current()) return;
      consumeGlobalDiffLanding(pendingGlobal);
      live.current.onNavigate(match);
      setLanding({ match, epoch: useUiStore.getState().interactionEpoch });
    })().catch(() => {
      if (current()) {
        consumeGlobalDiffLanding(pendingGlobal);
        toast.info(
          "The matching line is no longer visible. Search again or switch to source view.",
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [client, enabled, key, pendingGlobal, snapshot]);
  useEffect(() => {
    if (!landing || !enabled) return;
    let canceled = false;
    let attempts = 0;
    let frame = 0;
    const tick = () => {
      if (canceled || useUiStore.getState().interactionEpoch !== landing.epoch)
        return;
      const host = contentRef.current;
      if (host && revealMatch(host, snapshot, landing.match)) {
        setLanding(null);
        return;
      }
      if (++attempts < 180) frame = requestAnimationFrame(tick);
      else {
        setLanding(null);
        toast.info(
          "The matching line is no longer visible. Search again or switch to source view.",
        );
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      canceled = true;
      cancelAnimationFrame(frame);
    };
  }, [landing, enabled, contentRef, snapshot]);
  return (
    <>
      <PrDiffSearch
        ref={searchRef}
        kind={snapshot.kind}
        enabled={enabled}
        sections={EMPTY}
        pending={false}
        failed={false}
        incomplete={false}
        unchangedScope={unchangedScope}
        selectionHostRef={contentRef}
        onRetry={() => undefined}
        loadChanged={(query, matchCase, signal, previous) =>
          searchRepoChanges(snapshot, query, matchCase, signal, previous)
        }
        onMinimizedSearchesChange={setSearches}
        onSelect={async (match) => {
          const epoch = useUiStore.getState().interactionEpoch;
          const valid = await validateRepoSearchMatch(snapshot, match);
          if (
            !active.current ||
            !live.current.enabled ||
            live.current.key !== key ||
            useUiStore.getState().interactionEpoch !== epoch
          )
            return;
          if (!valid) {
            toast.info(
              "This search result has changed. Close the search and run it again.",
            );
            return false;
          }
          if (snapshot.kind === "worktree") {
            const queryKey =
              match.source === "unchanged"
                ? fileAtRevOptions(snapshot.repoPath, null, match.path).queryKey
                : repoKeys.diff(
                    snapshot.repoPath,
                    match.path,
                    match.staged === true,
                  );
            await client.invalidateQueries({ queryKey, refetchType: "active" });
            if (
              !active.current ||
              !live.current.enabled ||
              live.current.key !== key ||
              useUiStore.getState().interactionEpoch !== epoch
            )
              return;
          }
          live.current.onNavigate(match);
          setLanding({ match, epoch: useUiStore.getState().interactionEpoch });
        }}
      />
      {enabled && searches.length > 0 && (
        <PersistentReviewSearchHighlights
          contentRef={contentRef}
          scope="diff"
          searches={searches}
        />
      )}
    </>
  );
}
