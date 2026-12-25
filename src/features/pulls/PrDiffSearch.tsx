import {
  MagnifyingGlassIcon,
  MinusIcon,
  PlusIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  Fragment,
  type Ref,
  type RefObject,
  useCallback,
  useDeferredValue,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { usePanelActive } from "@/components/panel-portal";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { DiffFindSeed } from "@/features/diff/DiffTextSearch";
import { selectedSearchText } from "@/features/diff/selected-search-text";
import { literalSearchPattern } from "@/features/diff/text-search";
import {
  LAYOUT_COMPOSER_HELD,
  lineComposerOpen,
} from "@/features/diff/whitespace-mode";
import { useCloseSettled } from "@/features/repository/publish-confirm";
import { formatBinding } from "@/lib/hotkeys/binding";
import { useEffectiveBindings, useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { listKeyboardNav } from "@/lib/list-keyboard-nav";
import { useUiStore } from "@/lib/stores/ui";
import { useLatestRef } from "@/lib/use-latest-ref";
import { type PrDiffSearchMatch, searchPrDiffs } from "./pr-diff-search";

import {
  searchUnchangedFiles,
  type UnchangedSearchResult,
  type UnchangedSearchScope,
} from "./pr-unchanged-search";

function SearchSnippet({
  text,
  query,
  matchCase,
}: {
  text: string;
  query: string;
  matchCase: boolean;
}) {
  const pattern = literalSearchPattern(query, matchCase);
  if (!pattern) return text;
  const parts = [];
  let end = 0;
  for (const match of text.matchAll(pattern)) {
    parts.push(text.slice(end, match.index));
    parts.push(
      <mark key={match.index} className="bg-warning/30 text-foreground">
        {match[0]}
      </mark>,
    );
    end = match.index + match[0].length;
  }
  parts.push(text.slice(end));
  return parts;
}

export interface PrDiffSearchHandle {
  show: (seed?: DiffFindSeed) => boolean;
}

export interface MinimizedReviewSearch {
  id: number;
  query: string;
  matchCase: boolean;
}
type Session = MinimizedReviewSearch & {
  seed?: DiffFindSeed;
  count: number;
  partial: boolean;
  pending: boolean;
};
export interface ChangedSearchResult {
  matches: PrDiffSearchMatch[];
  total: number;
  files: number;
  partial: boolean;
  nextOffset?: number | null;
  paths?: string[];
}
type SearchProps = {
  kind?: "worktree" | "commit";
  loadChanged?: (
    query: string,
    matchCase: boolean,
    signal: AbortSignal,
    previous?: ChangedSearchResult,
  ) => Promise<ChangedSearchResult>;

  sections: ReadonlyMap<string, string>;
  enabled: boolean;
  pending: boolean;
  failed: boolean;
  paused?: boolean;
  incomplete: boolean;
  onRetry: () => void;
  onSelect: (
    match: PrDiffSearchMatch,
  ) => void | boolean | Promise<void | boolean>;
  ref?: Ref<PrDiffSearchHandle>;
  showTrigger?: boolean;
  onReturnToPage?: (seed: DiffFindSeed) => void;
  selectionHostRef?: RefObject<HTMLElement | null>;
  returnFocusRef?: RefObject<HTMLButtonElement | null>;
  unchangedScope?: UnchangedSearchScope | null;
  onMinimizedSearchesChange?: (
    searches: readonly MinimizedReviewSearch[],
  ) => void;
};

/** Retain each minimized search independently until explicitly closed. */
export function PrDiffSearch({
  ref,
  showTrigger = true,
  onMinimizedSearchesChange,
  ...props
}: SearchProps) {
  const t = useT();
  const title =
    props.kind === "worktree"
      ? t("Search working changes")
      : props.kind === "commit"
        ? t("Search commit changes")
        : t("Search MR changes");
  const panelActive = usePanelActive();
  const available = props.enabled && panelActive;
  const [sessions, setSessions] = useState<Session[]>([]);
  const [current, setCurrent] = useState<number | null>(null);
  const nextId = useRef(0);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(window.innerWidth);
  const hasChips = sessions.some((session) => session.id !== current);
  useEffect(() => {
    if (!hasChips) return;
    const nav = chipsRef.current?.closest(
      ".review-workbench-nav,.gd-workspace-toolbar,[data-repo-search-toolbar]",
    );
    const resize = () => setWidth(nav?.clientWidth || window.innerWidth);
    resize();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    if (nav) observer?.observe(nav);
    window.addEventListener("resize", resize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [hasChips]);
  const minimized = sessions.filter((session) => session.id !== current);
  const termsKey = JSON.stringify(
    minimized.map(({ id, query, matchCase }) => ({ id, query, matchCase })),
  );
  const callback = useLatestRef(onMinimizedSearchesChange);
  useEffect(() => {
    callback.current?.(JSON.parse(termsKey));
  }, [termsKey]);
  useEffect(() => () => callback.current?.([]), []);
  const update = useCallback(
    (id: number, info: Omit<Session, "id" | "seed">) => {
      setSessions((items) =>
        items.map((item) => (item.id === id ? { ...item, ...info } : item)),
      );
    },
    [],
  );
  function close(id: number) {
    useUiStore.getState().noteUserInteraction();
    setSessions((items) => items.filter((item) => item.id !== id));
    setCurrent((active) => (active === id ? null : active));
  }
  function show(seed?: DiffFindSeed) {
    if (
      !available ||
      (!current &&
        triggerRef.current?.closest('[inert],[hidden],[aria-hidden="true"]'))
    )
      return false;
    if (lineComposerOpen()) {
      toast.info(LAYOUT_COMPOSER_HELD);
      return false;
    }
    if (current !== null) return true;
    useUiStore.getState().noteUserInteraction();
    const id = ++nextId.current;
    setSessions((items) => [
      ...items,
      {
        id,
        seed,
        query: seed?.query ?? "",
        matchCase: seed?.matchCase ?? false,
        count: 0,
        partial: false,
        pending: false,
      },
    ]);
    setCurrent(id);
    return true;
  }
  useImperativeHandle(ref, () => ({ show }));
  useHotkeyAction(
    "search-pr-changes",
    () => {
      const selected = selectedSearchText(props.selectionHostRef?.current);
      return show(selected ? { query: selected, matchCase: false } : undefined);
    },
    available,
  );
  const bindings = useEffectiveBindings();
  const binding =
    bindings.get("search-pr-changes") ?? bindings.get("show-in-explorer");
  const hint = binding ? formatBinding(binding) : null;
  const visibleCount = width >= 1100 ? 2 : width >= 760 ? 1 : 0;
  const chip = (session: Session) => (
    <div
      key={session.id}
      className="flex min-w-0 max-w-32 items-center border rounded-sm"
    >
      <Button
        variant="ghost"
        size="xs"
        className="min-w-0 flex-1"
        aria-label={`Restore search: ${session.query || title}`}
        title={session.query}
        onClick={() => {
          useUiStore.getState().noteUserInteraction();
          setCurrent(session.id);
        }}
      >
        <MagnifyingGlassIcon aria-hidden />
        <span className="truncate">{session.query || title}</span>
        <span className="shrink-0 text-muted-foreground">
          {session.pending
            ? "…"
            : `${session.count}${session.partial ? "+" : ""}`}
        </span>
      </Button>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`Close search: ${session.query || title}`}
        onClick={() => close(session.id)}
      >
        <XIcon />
      </Button>
    </div>
  );
  return (
    <>
      {showTrigger && (
        <Button
          ref={triggerRef}
          variant="ghost"
          size="icon-xs"
          aria-label={title}
          title={hint ? `${title} (${hint})` : title}
          disabled={!available}
          onClick={() => show()}
        >
          <MagnifyingGlassIcon aria-hidden />
        </Button>
      )}
      {available && minimized.length > 0 && (
        <>
          {/* The responsive chip count already limits the cluster at narrow
              widths. Keep its overflow and New search buttons inside their
              own flex seat; otherwise they spill over adjacent MR metadata.
              The enclosing toolbar owns scrolling when space runs out. */}
          <div ref={chipsRef} className="flex shrink-0 items-center gap-1">
            {minimized.slice(0, visibleCount).map(chip)}
            {minimized.length > visibleCount && (
              <Popover>
                <PopoverTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="xs"
                      aria-label={t("More minimized searches")}
                    />
                  }
                >
                  +{minimized.length - visibleCount}
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="w-auto max-h-[min(16rem,var(--available-height))] overflow-y-auto [&>*]:shrink-0"
                >
                  {minimized.slice(visibleCount).map(chip)}
                </PopoverContent>
              </Popover>
            )}
            {!showTrigger && (
              <Button
                variant="ghost"
                size="icon-xs"
                aria-label={t(
                  props.kind ? "New repository search" : "New MR search",
                )}
                onClick={() => show()}
              >
                <PlusIcon />
              </Button>
            )}
          </div>
        </>
      )}
      {sessions.map((session) => (
        <SearchSession
          key={session.id}
          {...props}
          session={session}
          open={current === session.id}
          onMinimize={() =>
            setCurrent((active) => (active === session.id ? null : active))
          }
          onClose={() => close(session.id)}
          onRestore={() => setCurrent(session.id)}
          onSummary={update}
        />
      ))}
    </>
  );
}

function SearchSession({
  sections,
  kind,
  loadChanged,
  enabled,
  pending,
  failed,
  paused = false,
  incomplete,
  onRetry,
  onSelect,
  session,
  open,
  onMinimize,
  onClose,
  onRestore,
  onSummary,
  unchangedScope,
  onReturnToPage,
  returnFocusRef,
}: SearchProps & {
  session: Session;
  open: boolean;
  onMinimize: () => void;
  onClose: () => void;
  onRestore: () => void;
  onSummary: (id: number, info: Omit<Session, "id" | "seed">) => void;
}) {
  const t = useT();
  const title =
    kind === "worktree"
      ? t("Search working changes")
      : kind === "commit"
        ? t("Search commit changes")
        : "Search MR changes";
  const panelActive = usePanelActive();
  const available = enabled && panelActive;
  const [query, setQuery] = useState(session.seed?.query ?? "");
  const [matchCase, setMatchCase] = useState(session.seed?.matchCase ?? false);
  const [active, setActive] = useState(-1);
  const selectionVersion = useRef(0);
  const live = useLatestRef({ available, onSelect, onReturnToPage });
  const closing = useCloseSettled(open && available);
  useEffect(() => {
    if (!available) selectionVersion.current++;
    return () => {
      selectionVersion.current++;
    };
  }, [available]);
  const deferredQuery = useDeferredValue(query);
  const [include, setInclude] = useState(false);
  const [unchanged, setUnchanged] = useState<
    UnchangedSearchResult | undefined
  >();
  const [scanning, setScanning] = useState(false);
  const [continuation, setContinuation] = useState(0);
  const previous = useRef<UnchangedSearchResult | undefined>(undefined);
  const identity = useRef("");
  const scopeRef = useLatestRef(unchangedScope);
  const scopeKey = unchangedScope
    ? JSON.stringify([
        unchangedScope.repoPath,
        unchangedScope.number,
        unchangedScope.lens,
        unchangedScope.headSha,
        [...unchangedScope.excluded].sort(),
      ])
    : "";
  const scanKey = JSON.stringify([include, scopeKey, deferredQuery, matchCase]);
  const scanRequest = JSON.stringify([scanKey, continuation]);
  const [scanIdentity, setScanIdentity] = useState("");
  useEffect(() => {
    // Both the query and a user-requested continuation select the current scan.
    if (!scanRequest) return;
    const scope = scopeRef.current;
    const same = identity.current === scanKey;
    if (!same) {
      previous.current = undefined;
      setUnchanged(undefined);
      identity.current = scanKey;
    }
    setScanIdentity(scanKey);
    if (!include || !scope || !deferredQuery) {
      setScanning(false);
      return;
    }
    if (same && previous.current?.nextOffset === null) return;
    const abort = new AbortController();
    setScanning(true);
    void searchUnchangedFiles(
      scope,
      deferredQuery,
      matchCase,
      abort.signal,
      previous.current,
    ).then((found) => {
      if (abort.signal.aborted) return;
      previous.current = found;
      setUnchanged(found);
      setScanning(false);
    });
    return () => abort.abort();
  }, [scanKey, scanRequest, include, deferredQuery, matchCase]);
  const currentUnchanged = scanIdentity === scanKey ? unchanged : undefined;
  const contents = include ? currentUnchanged : undefined;
  const inputRef = useRef<HTMLInputElement>(null);
  const savedScroll = useRef(0);
  // The dialog releases its portal on minimize. Restore its scroll only when
  // the result viewport is attached again, never on query/result updates.
  const listRef = useCallback((node: HTMLDivElement | null) => {
    if (node) node.scrollTop = savedScroll.current;
  }, []);
  const patchKey = JSON.stringify([deferredQuery, matchCase]);
  const loader = useLatestRef(loadChanged);
  const hasLoader = Boolean(loadChanged);
  const [loadedPatch, setLoadedPatch] = useState<{
    key: string;
    batch: number;
    result: ChangedSearchResult;
  } | null>(null);
  const [patchContinuation, setPatchContinuation] = useState(0);
  const latestPatch = useLatestRef(loadedPatch);
  useEffect(() => {
    if (!hasLoader || !deferredQuery) return;
    const controller = new AbortController();
    const run = loader.current;
    const prior =
      latestPatch.current?.key === patchKey &&
      latestPatch.current.batch !== patchContinuation &&
      latestPatch.current.result.nextOffset != null
        ? latestPatch.current.result
        : undefined;
    // Debounce typing; a superseded query never launches a torrent of native reads.
    const timer = setTimeout(() => {
      if (run)
        void run(deferredQuery, matchCase, controller.signal, prior)
          .then((result) => {
            if (!controller.signal.aborted)
              setLoadedPatch({
                key: patchKey,
                batch: patchContinuation,
                result,
              });
          })
          .catch(() => {
            if (!controller.signal.aborted)
              setLoadedPatch({
                key: patchKey,
                batch: patchContinuation,
                result: { matches: [], total: 0, files: 0, partial: true },
              });
          });
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [patchKey, hasLoader, deferredQuery, matchCase, patchContinuation]);
  const patchLoading =
    hasLoader &&
    Boolean(deferredQuery) &&
    (loadedPatch?.key !== patchKey || loadedPatch.batch !== patchContinuation);
  const changed = useMemo<ChangedSearchResult>(
    () =>
      hasLoader
        ? loadedPatch?.key === patchKey
          ? loadedPatch.result
          : { matches: [], total: 0, files: 0, partial: false }
        : {
            ...searchPrDiffs(sections, deferredQuery, matchCase),
            partial: false,
          },
    [sections, deferredQuery, matchCase, hasLoader, loadedPatch, patchKey],
  );
  const results = useMemo(
    () => ({
      matches: [...changed.matches, ...(contents?.matches ?? [])],
      total: changed.total + (contents?.total ?? 0),
      files: changed.files + (contents?.files ?? 0),
    }),
    [changed, contents],
  );
  const index = Math.min(active, results.matches.length - 1);
  const partial =
    changed.partial ||
    changed.nextOffset != null ||
    incomplete ||
    failed ||
    (include &&
      (!unchangedScope || !!contents?.partial || contents?.nextOffset != null));
  useEffect(() => {
    onSummary(session.id, {
      query,
      matchCase,
      count: results.total,
      partial,
      pending: scanning || pending || patchLoading,
    });
  }, [
    onSummary,
    session.id,
    query,
    matchCase,
    results.total,
    partial,
    scanning,
    pending,
    patchLoading,
  ]);
  async function choose(match: PrDiffSearchMatch) {
    if (
      !available ||
      query !== deferredQuery ||
      (match.source === "unchanged" && scanIdentity !== scanKey)
    )
      return;
    const version = ++selectionVersion.current;
    const epoch = useUiStore.getState().interactionEpoch;
    onMinimize();
    // A cached file can settle before the dialog releases its modal/focus hold.
    await closing.waitClosed();
    if (
      selectionVersion.current !== version ||
      !live.current.available ||
      useUiStore.getState().interactionEpoch !== epoch
    )
      return;
    if (
      (await live.current.onSelect(match)) === false &&
      selectionVersion.current === version
    )
      onRestore();
  }
  async function returnToPage() {
    const version = ++selectionVersion.current;
    const epoch = useUiStore.getState().interactionEpoch;
    onMinimize();
    await closing.waitClosed();
    if (
      selectionVersion.current === version &&
      live.current.available &&
      useUiStore.getState().interactionEpoch === epoch
    )
      live.current.onReturnToPage?.({ query, matchCase });
  }

  const navigation = listKeyboardNav({
    items: results.matches,
    activeIndex: index,
    onActivate: (_match, to) => setActive(to),
    rowKey: (match) => String(results.matches.indexOf(match)),
    rowAttr: "data-search-result",
  });
  return (
    <>
      <Dialog
        open={open && available}
        onOpenChange={(next) => {
          selectionVersion.current++;
          if (!next) onClose();
        }}
        onOpenChangeComplete={closing.onOpenChangeComplete}
      >
        <DialogContent
          className="ph-no-capture flex max-h-[80vh] min-h-0 flex-col gap-3 sm:max-w-2xl"
          staticPosition
          onKeyDown={navigation}
          initialFocus={inputRef}
          finalFocus={returnFocusRef}
        >
          <Button
            variant="ghost"
            size="icon-sm"
            className="absolute top-2 right-10"
            aria-label={t("Minimize search")}
            onClick={onMinimize}
          >
            <MinusIcon />
          </Button>
          <DialogHeader className="pr-16">
            <DialogTitle className="pr-8">{title}</DialogTitle>
            <DialogDescription>
              {kind
                ? t(
                    "Find text across added, removed and context lines in the current changes list.",
                  )
                : "Find text across added, removed and context lines in this MR's diffs."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-w-0 items-center gap-2">
            <Input
              ref={inputRef}
              type="search"
              aria-label={title}
              placeholder="Search all changed files"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(-1);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                  const match = results.matches[Math.max(0, index)];
                  if (match) {
                    event.preventDefault();
                    choose(match);
                  }
                }
              }}
            />
            <Button
              variant={matchCase ? "secondary" : "ghost"}
              size="xs"
              aria-label="Match case"
              aria-pressed={matchCase}
              onClick={() => {
                setMatchCase((value) => !value);
                setActive(-1);
              }}
            >
              Aa
            </Button>
            {onReturnToPage && (
              <Button
                variant="outline"
                size="xs"
                onClick={() => void returnToPage()}
              >
                {t("Back to current page search")}
              </Button>
            )}
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={include}
              disabled={!unchangedScope}
              onChange={(event) => {
                setInclude(event.target.checked);
                setActive(-1);
              }}
            />
            <span>{t("Include unchanged files")}</span>
            <span className="text-muted-foreground">
              {t(
                include
                  ? kind
                    ? "Search unchanged files as well"
                    : "Search the MR head snapshot as well"
                  : "Search only the current changes list",
              )}
            </span>
          </label>
          {!unchangedScope && (
            <p className="text-xs text-muted-foreground">
              {t(
                kind
                  ? "Unchanged search requires an exact commit."
                  : "Unchanged search requires a complete file list and exact MR revision.",
              )}
            </p>
          )}
          {include && scanning && (
            <p role="status" className="text-xs text-muted-foreground">
              {t("Searching unchanged files…")}
            </p>
          )}
          {include && !scanning && contents?.nextOffset != null && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => setContinuation((n) => n + 1)}
            >
              {t("Continue searching unchanged files")}
            </Button>
          )}
          {include && (contents?.partial || contents?.nextOffset != null) && (
            <p role="status" className="text-xs text-muted-foreground">
              {t("Unchanged search is incomplete. Some files may be missing.")}
            </p>
          )}
          {changed.nextOffset != null && !patchLoading && (
            <Button
              variant="outline"
              size="xs"
              onClick={() => setPatchContinuation((n) => n + 1)}
            >
              {t("Continue searching changed files")}
            </Button>
          )}
          {(incomplete || changed.partial) && (
            <p role="status" className="text-xs text-muted-foreground">
              {kind
                ? t(
                    "Some file diffs are unavailable. Results may be incomplete.",
                  )
                : "Some file diffs are unavailable. Results may be incomplete."}
            </p>
          )}
          {failed && (
            <div role="status" className="flex items-center gap-2 text-xs">
              <span>
                {kind
                  ? t("Could not load changes.")
                  : "Could not load MR diffs."}
              </span>
              <Button variant="outline" size="xs" onClick={onRetry}>
                Retry
              </Button>
            </div>
          )}
          <div
            role="status"
            aria-live="polite"
            className="text-xs text-muted-foreground"
          >
            {paused
              ? kind
                ? t("Changes will load when you're back online.")
                : "MR diffs will load when you're back online."
              : pending || patchLoading
                ? kind
                  ? t("Searching changes…")
                  : "Loading MR diffs…"
                : query !== deferredQuery
                  ? "Searching…"
                  : !query
                    ? kind
                      ? t("Enter text to search the current changes.")
                      : "Enter text to search the MR's diffs."
                    : results.total
                      ? `${results.total} matching ${results.total === 1 ? "line" : "lines"} in ${results.files} ${results.files === 1 ? "file" : "files"}`
                      : scanning
                        ? t("Searching unchanged files…")
                        : failed
                          ? ""
                          : partial
                            ? t("No matches in searched files")
                            : "No matches"}
          </div>
          {results.total > results.matches.length && (
            <p className="text-xs text-muted-foreground">
              Showing {results.matches.length} matching lines. Narrow the search
              to see more.
            </p>
          )}
          <div
            className="ph-no-capture min-h-0 overflow-auto border-t"
            aria-label={
              kind ? t("Repository search results") : "MR search results"
            }
            ref={listRef}
            onScroll={(event) => {
              savedScroll.current = event.currentTarget.scrollTop;
            }}
            aria-busy={
              query !== deferredQuery || pending || scanning || patchLoading
            }
          >
            {results.matches.map((match, row) => (
              <Fragment
                key={`${match.path}:${match.staged}:${match.side}:${match.line}`}
              >
                {(row === 0 ||
                  results.matches[row - 1].path !== match.path ||
                  results.matches[row - 1].staged !== match.staged) && (
                  <p className="break-all bg-muted/40 px-2 py-2 font-mono text-xs font-medium">
                    {match.path}{" "}
                    {match.staged !== undefined && (
                      <span className="text-muted-foreground font-normal">
                        {match.staged ? t("Staged") : t("Unstaged")}
                      </span>
                    )}{" "}
                    {match.source === "unchanged" && (
                      <span className="ml-2 text-muted-foreground font-normal">
                        {t("Unchanged")}
                      </span>
                    )}
                  </p>
                )}
                <button
                  type="button"
                  data-search-result={row}
                  aria-current={index === row ? true : undefined}
                  tabIndex={
                    index === row || (index === -1 && row === 0) ? 0 : -1
                  }
                  onFocus={() => setActive(row)}
                  onClick={() => choose(match)}
                  aria-label={`${match.path}, ${match.source === "unchanged" ? "Head" : match.side === "old" ? "Before" : "After"} line ${match.line}: ${match.text}`}
                  className="flex w-full min-w-0 items-start gap-3 border-b px-2 py-2 text-left font-mono text-xs hover:bg-muted/50 focus-visible:bg-accent aria-current:bg-accent focus-visible:outline-none"
                >
                  <span className="w-24 shrink-0 text-muted-foreground">
                    {match.source === "unchanged"
                      ? "Head"
                      : match.side === "old"
                        ? "Before"
                        : "After"}{" "}
                    · {match.line}
                  </span>
                  <span className="min-w-0 whitespace-pre-wrap break-all">
                    <SearchSnippet
                      text={match.text}
                      query={deferredQuery}
                      matchCase={matchCase}
                    />
                  </span>
                </button>
              </Fragment>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
