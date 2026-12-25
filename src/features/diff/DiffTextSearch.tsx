import {
  ArrowDownIcon,
  ArrowUpIcon,
  ArrowUpRightIcon,
  MagnifyingGlassIcon,
  XIcon,
} from "@phosphor-icons/react";
import {
  type Ref,
  type RefObject,
  useContext,
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { usePanelActive } from "@/components/panel-portal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { recordDiagnostic } from "@/lib/diagnostics";
import { formatBinding } from "@/lib/hotkeys/binding";
import { useEffectiveBindings, useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { useT } from "@/lib/i18n/runtime";
import { useSettings } from "@/lib/settings/queries";
import { useSeedOnOpen } from "@/lib/use-seed-on-open";
import { useDiffPaneHold } from "./diff-pane-hold";
import { RepoGlobalFindContext } from "./repo-global-find-context";
import { selectedSearchText } from "./selected-search-text";
import {
  type DiffFindScope,
  type DiffTextMatch,
  findDiffText,
  highlightDiffMatches,
  revealDiffMatch,
} from "./text-search";
import "./text-search.css";

export interface DiffFindSeed {
  query: string;
  matchCase: boolean;
}

export interface DiffFindHandle {
  show: (seed?: DiffFindSeed) => void;
}

/** One find bar for the staging renderer and every read-only diff layout. */
export function DiffTextSearch({
  contentRef,
  scope = "diff",
  ref,
  onGlobalSearch,
  activePane = true,
}: {
  contentRef: RefObject<HTMLDivElement | null>;
  scope?: DiffFindScope;
  ref?: Ref<DiffFindHandle>;
  onGlobalSearch?: (seed: DiffFindSeed) => boolean;
  activePane?: boolean;
}) {
  const t = useT();
  const repoGlobalSearch = useContext(RepoGlobalFindContext);
  const globalSearch = onGlobalSearch ?? repoGlobalSearch;
  const searchLabel =
    scope === "review"
      ? t("Find in review section")
      : scope === "source"
        ? t("Find in file")
        : "Find in diff";
  const closeLabel =
    scope === "review"
      ? t("Close review search")
      : scope === "source"
        ? t("Close file search")
        : "Close diff search";
  const { interactive } = useDiffPaneHold();
  const panelActive = usePanelActive();
  const enabled = interactive && panelActive && activePane;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const [matchCase, setMatchCase] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [navigation, setNavigation] = useState(0);
  const revealedNavigation = useRef(-1);
  const [found, setFound] = useState<{
    query: string;
    matchCase: boolean;
    matches: DiffTextMatch[];
    capped: boolean;
  }>({ query: "", matchCase: false, matches: [], capped: false });
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const owner = useId();
  const bindings = useEffectiveBindings();
  const settings = useSettings();
  const shortcut = Object.hasOwn(settings.data?.hotkeys ?? {}, "find-in-diff")
    ? bindings.get("find-in-diff")
    : bindings.get("focus-filter");
  const hint = shortcut ? formatBinding(shortcut) : undefined;
  if (!enabled && open) setOpen(false);

  function show(seed?: DiffFindSeed) {
    recordDiagnostic("file_find_open_started");
    if (
      !enabled ||
      !contentRef.current?.isConnected ||
      contentRef.current.closest('[inert],[hidden],[aria-hidden="true"]')
    ) {
      recordDiagnostic("file_find_open_blocked");
      return;
    }
    if (!open)
      previousFocus.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    if (!open || seed) requestNavigation();
    if (seed) {
      setQuery(seed.query);
      setMatchCase(seed.matchCase);
      setCursor(0);
    }
    setOpen(true);
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
    recordDiagnostic("file_find_opened");
  }
  function close() {
    setOpen(false);
    setFound({ query: "", matchCase: false, matches: [], capped: false });
    if (previousFocus.current?.isConnected)
      previousFocus.current.focus({ preventScroll: true });
  }
  useImperativeHandle(ref, () => ({ show }));
  useHotkeyAction(
    "find-in-diff",
    () => {
      const selected = selectedSearchText(contentRef.current);
      show(selected ? { query: selected, matchCase } : undefined);
    },
    enabled,
  );
  useSeedOnOpen(open && enabled, () => {
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.select();
  });
  useEffect(() => {
    const host = contentRef.current;
    if (!host || !open || !enabled) return;
    const read = () =>
      setFound({
        query: deferredQuery,
        matchCase,
        ...findDiffText(host, deferredQuery, matchCase, scope),
      });
    read();
    const observer = new MutationObserver((mutations) => {
      // Scrolling or decorating a virtual source changes its DOM, not its text.
      if (
        mutations.some(
          ({ target, attributeName }) =>
            attributeName === "data-find-source-editor" ||
            !(
              target instanceof Element ? target : target.parentElement
            )?.closest("[data-find-source-editor]"),
        )
      )
        read();
    });
    observer.observe(host, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: [
        "hidden",
        "inert",
        "aria-hidden",
        "data-find-source-editor",
        "data-flow-current",
      ],
    });
    return () => observer.disconnect();
  }, [contentRef, open, enabled, deferredQuery, matchCase, scope]);
  const searching =
    query !== deferredQuery ||
    found.query !== query ||
    found.matchCase !== matchCase;
  const matches = searching ? [] : found.matches;
  const active = Math.min(cursor, Math.max(0, matches.length - 1));
  const highlighting = open && enabled && query !== "" && !searching;
  useEffect(() => {
    if (!highlighting) return;
    const clear = highlightDiffMatches(owner, matches, active);
    // DOM changes can refresh matches while the user scrolls. Only a new
    // search or explicit navigation may move the viewport.
    const shouldScroll = revealedNavigation.current !== navigation;
    revealedNavigation.current = navigation;
    const clearReveal = revealDiffMatch(matches[active], shouldScroll);
    return () => {
      clearReveal?.();
      clear();
    };
  }, [highlighting, owner, matches, active, navigation]);
  function requestNavigation() {
    setNavigation((value) => value + 1);
  }
  function step(direction: number) {
    if (!searching && matches.length) {
      setCursor((active + direction + matches.length) % matches.length);
      requestNavigation();
    }
  }
  if (!open || !enabled) return null;
  return (
    <div className="pointer-events-none sticky top-0 z-30 flex h-0 items-start justify-end">
      <div
        role="search"
        aria-label={scope === "diff" ? "Diff text search" : searchLabel}
        className="ph-no-capture pointer-events-auto mr-2 mt-1 flex w-full max-w-[min(100%,30rem)] min-w-0 items-center gap-1 border bg-popover p-1 text-popover-foreground shadow-md"
        data-mr-scoped-find={onGlobalSearch ? "" : undefined}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.stopPropagation();
            close();
          }
        }}
      >
        <MagnifyingGlassIcon
          aria-hidden
          className="ml-1 size-3.5 shrink-0 text-muted-foreground"
        />
        <Input
          ref={inputRef}
          type="search"
          aria-label={searchLabel}
          placeholder={searchLabel}
          className="h-7 flex-1 border-0 px-1"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setCursor(0);
            requestNavigation();
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter") {
              event.preventDefault();
              step(event.shiftKey ? -1 : 1);
            }
          }}
        />
        <span
          role="status"
          className="shrink-0 text-[11px] text-muted-foreground"
          aria-live="polite"
        >
          {query === ""
            ? ""
            : searching
              ? "Searching…"
              : matches.length
                ? `${active + 1} of ${matches.length}${found.capped ? "+" : ""}`
                : "No matches"}
        </span>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Match case"
          aria-pressed={matchCase}
          title="Match case"
          onClick={() => {
            setMatchCase((value) => !value);
            setCursor(0);
            requestNavigation();
          }}
        >
          Aa
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Previous match"
          title="Previous match (Shift+Enter)"
          disabled={matches.length === 0 || searching}
          onClick={() => step(-1)}
        >
          <ArrowUpIcon aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label="Next match"
          title="Next match (Enter)"
          disabled={matches.length === 0 || searching}
          onClick={() => step(1)}
        >
          <ArrowDownIcon aria-hidden />
        </Button>
        {globalSearch && (
          <Button
            variant="link"
            size="xs"
            aria-haspopup="dialog"
            className="shrink-0"
            onClick={() => {
              if (!globalSearch({ query, matchCase })) return;
              setOpen(false);
              setFound({
                query: "",
                matchCase: false,
                matches: [],
                capped: false,
              });
            }}
          >
            {t(onGlobalSearch ? "Search entire MR" : "Search repository")}
            <ArrowUpRightIcon aria-hidden data-icon="inline-end" />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={closeLabel}
          title={
            hint ? `${closeLabel} (Esc) · Find: ${hint}` : `${closeLabel} (Esc)`
          }
          onClick={close}
        >
          <XIcon aria-hidden />
        </Button>
      </div>
    </div>
  );
}
