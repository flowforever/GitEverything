import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DiffTextSearch } from "@/features/diff/DiffTextSearch";
import { diffLang } from "@/features/diff/diff-lang";
import { HighlightedLine } from "@/features/diff/HighlightedLine";
import { usePagedSourceFind } from "@/features/diff/use-paged-source-find";
import { useBuiltinEnabled } from "@/features/extensions/builtins";
import { recordNavigationDiagnostic } from "@/lib/diagnostics";
import {
  readSymbolResponse,
  supportsCodeNavigation,
  symbolRequest,
} from "@/lib/extensions/code-navigation-contract";
import { hasChordModifier, isModClick } from "@/lib/hotkeys/binding";
import { useHotkeyAction } from "@/lib/hotkeys/hotkeys";
import { cn } from "@/lib/utils";
import { ReviewQuickOpen } from "./ReviewQuickOpen";
import {
  type ReviewDefinitionPosition,
  readReviewDefinitionPosition,
} from "./review-definition-position";
import { SourceRevisionPicker } from "./SourceRevisionPicker";
import {
  usePeekDefinitionHover,
  useReviewDefinitionHover,
} from "./use-definition-hover";
import {
  type DefinitionScope,
  type ReviewDefinitionPreview,
  useReviewDefinition,
} from "./use-review-definition";

function positionAtPoint(
  event: MouseEvent,
  host: HTMLElement,
  localIdentity?: string,
) {
  const point = document.caretPositionFromPoint?.(event.clientX, event.clientY);
  if (point)
    return readReviewDefinitionPosition(
      host,
      point.offsetNode,
      point.offset,
      localIdentity,
    );
  const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
  return range
    ? readReviewDefinitionPosition(
        host,
        range.startContainer,
        range.startOffset,
        localIdentity,
      )
    : null;
}

type ViewState = {
  index: number;
  page: number;
  scrollTop: number;
  scrollLeft: number;
};

const REFERENCES_WIDTH_KEY = "gd-find-references-width";
const MIN_REFERENCE_WIDTH = 260;
const DEFAULT_REFERENCE_WIDTH = 368;

function savedReferencesWidth() {
  try {
    const width = Number(localStorage.getItem(REFERENCES_WIDTH_KEY));
    if (Number.isFinite(width) && width >= MIN_REFERENCE_WIDTH) return width;
  } catch {
    // Storage may be disabled in a restricted webview.
  }
  return DEFAULT_REFERENCE_WIDTH;
}

function DefinitionPreview({
  result,
  close,
  follow,
  backInHistory,
  forwardInHistory,
  viewStates,
  changedPaths,
}: {
  result: ReviewDefinitionPreview;
  close: () => void;
  follow: (
    path: string,
    line: number,
    column: number,
    lineText: string,
  ) => void;
  backInHistory: (() => void) | null;
  forwardInHistory: (() => void) | null;
  changedPaths: readonly string[];
  viewStates: WeakMap<ReviewDefinitionPreview, ViewState>;
}) {
  const initial = useRef(viewStates.get(result));
  const [index, setIndex] = useState(initial.current?.index ?? 0);
  const target = result.targets[index] ?? result.targets[0];
  const changed = new Set(changedPaths);
  const option = (
    item: ReviewDefinitionPreview["targets"][number],
    i: number,
  ) => (
    <option key={`${item.path}:${item.line}:${item.column}`} value={i}>
      {item.name} · {item.path}:{item.line}
    </option>
  );
  const lines = useMemo(() => target.text.split(/\r?\n/), [target.text]);
  const [page, setPage] = useState(
    () => initial.current?.page ?? Math.floor((target.line - 1) / 350),
  );
  const [location, setLocation] = useState(() => target.line);
  const [symbolQuery, setSymbolQuery] = useState("");
  const [symbols, setSymbols] = useState<{ name: string; line: number }[]>([]);
  const [scannedPath, setScannedPath] = useState<string | null>(null);
  const [symbolError, setSymbolError] = useState(false);
  const seekingSymbols = symbolQuery.startsWith("@");
  useEffect(() => {
    if (
      !seekingSymbols ||
      scannedPath === target.path ||
      !supportsCodeNavigation(target.path)
    )
      return;
    const start = Date.now();
    recordNavigationDiagnostic({
      mode: "peek",
      stage: "worker",
      outcome: "started",
    });
    let worker: Worker;
    try {
      worker = new Worker(
        new URL("./review-definition-worker.ts", import.meta.url),
        { type: "module" },
      );
    } catch {
      setSymbolError(true);
      recordNavigationDiagnostic({
        mode: "peek",
        stage: "worker",
        outcome: "failed",
        reason: "worker_failed",
        elapsedMs: Date.now() - start,
      });
      return;
    }
    const request = symbolRequest(target.path, target.text);
    let alive = true;
    worker.onmessage = ({ data }) => {
      if (!alive) return;
      const result = readSymbolResponse(request, data);
      if (!result) {
        setSymbolError(true);
        recordNavigationDiagnostic({
          mode: "peek",
          stage: "worker",
          outcome: "failed",
          reason: "worker_failed",
          elapsedMs: Date.now() - start,
        });
      } else {
        setSymbols(result);
        setScannedPath(target.path);
        recordNavigationDiagnostic({
          mode: "peek",
          stage: "worker",
          outcome: "success",
          elapsedMs: Date.now() - start,
          targets: result.length,
        });
      }
    };
    worker.onerror = () => {
      if (!alive) return;
      setSymbolError(true);
      recordNavigationDiagnostic({
        mode: "peek",
        stage: "worker",
        outcome: "failed",
        reason: "worker_failed",
        elapsedMs: Date.now() - start,
      });
    };
    worker.postMessage(request);
    return () => {
      alive = false;
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    };
  }, [scannedPath, seekingSymbols, target.path, target.text]);
  const matchingSymbols =
    scannedPath === target.path
      ? symbols
          .filter((symbol) =>
            symbol.name
              .toLowerCase()
              .includes(symbolQuery.slice(1).toLowerCase()),
          )
          .slice(0, 20)
      : [];
  const pageFrom = page * 350;
  const visible = lines.slice(pageFrom, pageFrom + 350);
  function changeTarget(next: number) {
    pendingScroll.current = true;
    setIndex(next);
    setLocation(result.targets[next].line);
    setSymbolQuery("");
    setSymbolError(false);
    setPage(Math.floor((result.targets[next].line - 1) / 350));
  }
  const selected = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const language = diffLang(target.path);
  const scroll = useRef<HTMLDivElement>(null);
  usePeekDefinitionHover(scroll, target.path);
  const pendingScroll = useRef(true);
  const [drawerFocused, setDrawerFocused] = useState(true);
  const findRanges = usePagedSourceFind(scroll, lines, 350, page, setPage);
  useLayoutEffect(() => {
    const saved = initial.current;
    if (saved && scroll.current) {
      scroll.current.scrollTop = saved.scrollTop;
      scroll.current.scrollLeft = saved.scrollLeft;
      pendingScroll.current = false;
    }
  }, []);
  useLayoutEffect(() => {
    if (!pendingScroll.current || Math.floor((location - 1) / 350) !== page)
      return;
    const position = selected.current;
    const host = scroll.current;
    if (
      position?.dataset.definitionLine === String(location) &&
      target.path &&
      host
    ) {
      host.scrollTop = position.offsetTop - host.clientHeight / 2;
      pendingScroll.current = false;
    }
  }, [location, page, target.path]);
  useLayoutEffect(() => {
    back.current?.focus({ preventScroll: true });
  }, []);
  const drawer = useRef<HTMLElement>(null);
  const drag = useRef<{ pointer: number; x: number; width: number } | null>(
    null,
  );
  const [width, setWidth] = useState(savedReferencesWidth);
  function resize(next: number) {
    // Width is still capped in CSS even while the surrounding pane is resized.
    const limit = drawer.current?.parentElement?.clientWidth || Infinity;
    if (limit < MIN_REFERENCE_WIDTH) return;
    const nextWidth = Math.max(MIN_REFERENCE_WIDTH, Math.min(limit, next));
    setWidth(nextWidth);
    try {
      localStorage.setItem(REFERENCES_WIDTH_KEY, String(nextWidth));
    } catch {
      // Resizing still works for the current preview.
    }
  }
  return (
    <section
      ref={drawer}
      data-find-isolated
      style={result.references ? { width: `min(100%, ${width}px)` } : undefined}
      aria-label={result.references ? "Find References" : "Definition"}
      className={cn(
        "ph-no-capture absolute inset-y-0 right-0 z-20 flex min-h-0 flex-col bg-background",
        result.references ? "border-l shadow-lg" : "left-0",
      )}
      onFocusCapture={() => setDrawerFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setDrawerFocused(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      {result.references && (
        <button
          type="button"
          aria-label="Resize Find References"
          title="Drag to resize Find References"
          className="absolute inset-y-0 left-0 z-10 w-2 touch-none cursor-col-resize bg-transparent after:absolute after:top-1/2 after:left-0 after:h-8 after:w-0.5 after:-translate-y-1/2 after:rounded-full after:bg-muted-foreground/50 hover:bg-ring/30 focus-visible:bg-ring/30"
          onPointerDown={(event) => {
            if (event.button !== 0 || drag.current) return;
            drag.current = {
              pointer: event.pointerId,
              x: event.clientX,
              width: drawer.current?.getBoundingClientRect().width || width,
            };
            event.currentTarget.setPointerCapture?.(event.pointerId);
          }}
          onPointerMove={(event) => {
            const state = drag.current;
            if (state?.pointer === event.pointerId)
              resize(state.width + state.x - event.clientX);
          }}
          onLostPointerCapture={() => {
            drag.current = null;
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onKeyDown={(event) => {
            if (hasChordModifier(event)) return;
            const delta =
              event.key === "ArrowLeft"
                ? 24
                : event.key === "ArrowRight"
                  ? -24
                  : 0;
            if (!delta) return;
            event.preventDefault();
            event.stopPropagation();
            resize(
              (drawer.current?.getBoundingClientRect().width || width) + delta,
            );
          }}
        />
      )}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2">
        <Button ref={back} variant="outline" size="xs" onClick={close}>
          <span aria-hidden>←</span> Back to review
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-label="Back in Peek history"
          disabled={!backInHistory}
          onClick={backInHistory ?? undefined}
        >
          ‹
        </Button>
        <Button
          variant="ghost"
          size="xs"
          aria-label="Forward in Peek history"
          disabled={!forwardInHistory}
          onClick={forwardInHistory ?? undefined}
        >
          ›
        </Button>
        <span
          className="min-w-0 flex-1 truncate font-mono text-xs"
          title={target.path}
        >
          {target.path}:{location}
        </span>
        <span className="text-xs text-muted-foreground">
          {("provenance" in target && typeof target.provenance === "string"
            ? target.provenance
            : result.sourceLabel) ??
            (result.side === "old" ? "Old side" : "New side")}{" "}
          ·{" "}
          {result.sha === "worktree" || result.sha === "index"
            ? "local"
            : result.sha.slice(0, 8)}
        </span>
      </div>
      {result.references ? (
        <div className="max-h-[38%] shrink-0 overflow-auto border-b px-2 py-1.5">
          {[true, false].map((isChanged) => {
            const entries = result.targets
              .map((item, i) => ({ item, i }))
              .filter(({ item }) => changed.has(item.path) === isChanged);
            return entries.length ? (
              <div
                key={String(isChanged)}
                role="group"
                aria-label={isChanged ? "Changed files" : "Unchanged files"}
              >
                <div className="px-2 pt-1 pb-0.5 text-[10px] font-medium uppercase text-muted-foreground">
                  {isChanged ? "Changed files" : "Unchanged files"}
                </div>
                {entries.map(({ item, i }) => (
                  <button
                    type="button"
                    key={`${item.path}:${item.line}:${item.column}`}
                    aria-pressed={i === index}
                    title={item.path}
                    className="block w-full truncate rounded px-2 py-1.5 text-left font-mono text-xs hover:bg-muted aria-pressed:bg-accent"
                    onClick={() => changeTarget(i)}
                  >
                    {item.path}:{item.line}
                  </button>
                ))}
              </div>
            ) : null;
          })}
        </div>
      ) : result.targets.length > 1 ? (
        <label className="flex shrink-0 items-center gap-2 border-b px-3 py-2 text-xs">
          Definitions
          <select
            className="min-w-0 flex-1 rounded-md border bg-background p-1"
            value={index}
            onChange={(event) => changeTarget(Number(event.target.value))}
          >
            {result.targets.map(option)}
          </select>
        </label>
      ) : null}
      {result.references && (
        <div className="shrink-0 border-b px-3 py-1 font-mono text-xs text-muted-foreground">
          Peek · {target.path}:{location}
        </div>
      )}
      {result.references?.partial && (
        <p className="shrink-0 border-b px-3 py-1 text-xs text-muted-foreground">
          Partial results · Some files or dependencies were not analyzed.
        </p>
      )}
      {supportsCodeNavigation(target.path) && (
        <div className="shrink-0 border-b px-3 py-1.5">
          <Input
            aria-label="Find symbol in this file"
            placeholder="@ Find symbol in this file"
            className="h-7"
            value={symbolQuery}
            onChange={(event) => {
              const value = event.target.value;
              setSymbolQuery(
                !value || value.startsWith("@") ? value : `@${value}`,
              );
            }}
          />
          {symbolQuery && (
            <div className="max-h-28 overflow-auto">
              {matchingSymbols.map((symbol, i) => (
                <Button
                  key={`${i}:${symbol.line}`}
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setSymbolQuery("");
                    pendingScroll.current = true;
                    setLocation(symbol.line);
                    setPage(Math.floor((symbol.line - 1) / 350));
                  }}
                >
                  {symbol.name} · {symbol.line}
                </Button>
              ))}
              {matchingSymbols.length === 0 && (
                <p role="status" className="text-xs">
                  {symbolError
                    ? "Could not read symbols."
                    : scannedPath === target.path
                      ? "No matching symbols."
                      : "Reading symbols…"}
                </p>
              )}
            </div>
          )}
        </div>
      )}
      <DiffTextSearch
        key={target.path}
        contentRef={scroll}
        scope="source"
        activePane={!result.references || drawerFocused}
      />
      <div
        ref={scroll}
        onScroll={(event) => {
          const { scrollTop, scrollLeft } = event.currentTarget;
          viewStates.set(result, { index, page, scrollTop, scrollLeft });
        }}
        onClick={(event) => {
          if (
            result.artifactScope ||
            !isModClick(event.nativeEvent) ||
            !(event.target instanceof Element) ||
            !supportsCodeNavigation(target.path)
          )
            return;
          const wrapper = event.target.closest<HTMLElement>(
            "[data-peek-content]",
          );
          const row = wrapper?.closest<HTMLElement>("[data-peek-line]");
          const line = Number(row?.dataset.peekLine);
          if (!wrapper || !Number.isSafeInteger(line) || !lines[line - 1])
            return;
          const point = document.caretPositionFromPoint?.(
            event.clientX,
            event.clientY,
          );
          const fallback =
            !point &&
            document.caretRangeFromPoint?.(event.clientX, event.clientY);
          const node =
            point?.offsetNode ?? (fallback ? fallback.startContainer : null);
          const offset = point?.offset ?? (fallback ? fallback.startOffset : 0);
          if (!node || !wrapper.contains(node)) return;
          const range = document.createRange();
          range.selectNodeContents(wrapper);
          range.setEnd(node, offset);
          const column = range.toString().length;
          if (column >= lines[line - 1].length) return;
          event.preventDefault();
          event.stopPropagation();
          follow(target.path, line, column, lines[line - 1]);
        }}
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-auto py-1 font-mono text-xs leading-relaxed"
      >
        {pageFrom > 0 && (
          <Button variant="ghost" size="xs" onClick={() => setPage(page - 1)}>
            Previous lines
          </Button>
        )}
        {visible.map((line, offset) => {
          const i = offset + pageFrom;
          return (
            <div
              key={i}
              data-peek-line={i + 1}
              data-paged-source-line={i}
              ref={i + 1 === location ? selected : undefined}
              data-definition-line={i + 1 === location ? location : undefined}
              className={
                i + 1 === location
                  ? "flex min-w-max bg-primary/10"
                  : "flex min-w-max"
              }
              aria-current={i + 1 === location ? "location" : undefined}
            >
              <span className="w-12 shrink-0 select-none px-2 text-right text-muted-foreground">
                {i + 1}
              </span>
              <span data-peek-content>
                <HighlightedLine
                  content={line}
                  findRanges={findRanges.get(i)}
                  language={
                    language === "tsx"
                      ? "typescript"
                      : language === "jsx"
                        ? "javascript"
                        : language
                  }
                  className="whitespace-pre"
                />
              </span>
            </div>
          );
        })}
        {pageFrom + visible.length < lines.length && (
          <Button variant="ghost" size="xs" onClick={() => setPage(page + 1)}>
            Next lines
          </Button>
        )}
      </div>
    </section>
  );
}

type Menu = { x: number; y: number; position: ReviewDefinitionPosition };
export function ReviewDefinitionNavigation(
  props: Parameters<typeof ActiveReviewDefinitionNavigation>[0],
) {
  const enabled = useBuiltinEnabled("ge.code-navigation.typescript");
  return enabled ? <ActiveReviewDefinitionNavigation {...props} /> : null;
}
function ActiveReviewDefinitionNavigation({
  contentRef,
  scope,
  quickOpen = false,
  externalImport,
  changedPaths = [],
  closeQuickOpen = () => undefined,
}: {
  contentRef: RefObject<HTMLDivElement | null>;
  scope: DefinitionScope;
  quickOpen?: boolean;
  externalImport?: RefObject<
    ((position: ReviewDefinitionPosition) => boolean) | null
  >;
  changedPaths?: readonly string[];
  closeQuickOpen?: () => void;
}) {
  const navigation = useReviewDefinition(scope);
  useReviewDefinitionHover(contentRef, scope, !!navigation.preview);
  const viewStates = useRef(new WeakMap<ReviewDefinitionPreview, ViewState>());
  const [menu, setMenu] = useState<Menu | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuPanel = useRef<HTMLDivElement>(null);
  const [referenceSearch, setReferenceSearch] = useState(false);
  const origin = useRef<HTMLElement | null>(null);
  // A keyboard request may use only the exact currently painted source caret,
  // never a guessed symbol/path or a selection retained from another revision.
  const [keyboardReady, setKeyboardReady] = useState(false);
  function keyboardPosition() {
    const host = contentRef.current;
    const selection = document.getSelection();
    if (
      !scope.enabled ||
      navigation.preview ||
      !host ||
      !selection?.focusNode ||
      !host.contains(selection.focusNode)
    )
      return null;
    if (
      document.activeElement !== document.body &&
      !host.contains(document.activeElement)
    )
      return null;
    try {
      const position = readReviewDefinitionPosition(
        host,
        selection.focusNode,
        selection.focusOffset,
        scope.local ? scope.headSha : undefined,
      );
      return position &&
        position.shownPath === scope.path &&
        position.paintedHead === scope.headSha &&
        supportsCodeNavigation(position.path)
        ? position
        : null;
    } catch {
      return null;
    }
  }
  const refreshKeyboardReady = useEffectEvent(() =>
    setKeyboardReady(!!keyboardPosition()),
  );
  useEffect(() => {
    document.addEventListener("selectionchange", refreshKeyboardReady);
    document.addEventListener("focusin", refreshKeyboardReady);
    refreshKeyboardReady();
    return () => {
      document.removeEventListener("selectionchange", refreshKeyboardReady);
      document.removeEventListener("focusin", refreshKeyboardReady);
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: these identities deliberately invalidate the rendered caret.
  useEffect(() => {
    refreshKeyboardReady();
  }, [scope.enabled, scope.path, scope.headSha, navigation.preview]);
  const keyboardNavigate = (references: boolean) => {
    const position = keyboardPosition();
    if (!position) return;
    origin.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : contentRef.current;
    setReferenceSearch(references);
    if (references) void navigation.findReferences(position);
    else void navigation.open(position);
  };
  useHotkeyAction(
    "review-go-definition",
    () => keyboardNavigate(false),
    keyboardReady && scope.enabled && !navigation.preview,
  );
  useHotkeyAction(
    "review-find-references",
    () => keyboardNavigate(true),
    keyboardReady && scope.enabled && !navigation.preview,
  );
  useLayoutEffect(() => {
    if (!externalImport) return;
    const open = (position: ReviewDefinitionPosition) => {
      if (!scope.enabled || navigation.preview) return false;
      origin.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : contentRef.current;
      setReferenceSearch(false);
      void navigation.open(position);
      return true;
    };
    externalImport.current = open;
    return () => {
      if (externalImport.current === open) externalImport.current = null;
    };
  });
  const capture = useEffectEvent((event: MouseEvent, contextMenu: boolean) => {
    const host = contentRef.current;
    if (!host || !scope.enabled || navigation.preview || event.defaultPrevented)
      return;
    if (!contextMenu && !isModClick(event)) return;
    if (
      !(event.target instanceof Element) ||
      event.target.closest("a,button,[inert]")
    )
      return;
    const position = positionAtPoint(
      event,
      host,
      scope.local ? scope.headSha : undefined,
    );
    if (
      !position ||
      position.shownPath !== scope.path ||
      position.paintedHead !== scope.headSha ||
      !supportsCodeNavigation(position.path)
    ) {
      // Only an explicit modifier-click is a navigation attempt; ordinary
      // context menus and pointer activity should not generate diagnostics.
      if (!contextMenu)
        recordNavigationDiagnostic({
          mode: "definition",
          stage: "result",
          outcome: "cancelled",
          reason: position ? "snapshot_mismatch" : "unsupported",
        });
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    origin.current = event.target.closest<HTMLElement>("[data-diff-file-path]");
    if (contextMenu)
      setMenu({
        x: Math.max(0, Math.min(event.clientX, window.innerWidth - 176)),
        y: Math.max(0, Math.min(event.clientY, window.innerHeight - 86)),
        position,
      });
    else {
      setReferenceSearch(false);
      void navigation.open(position);
    }
  });
  useEffect(() => {
    const host = contentRef.current;
    if (!host) return;
    const click = (event: MouseEvent) => capture(event, false);
    const context = (event: MouseEvent) => capture(event, true);
    host.addEventListener("click", click, true);
    host.addEventListener("contextmenu", context, true);
    return () => {
      host.removeEventListener("click", click, true);
      host.removeEventListener("contextmenu", context, true);
    };
  }, [contentRef]);
  useEffect(() => {
    if (!menu) return;
    menuButton.current?.focus({ preventScroll: true });
    function clickOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !menuPanel.current?.contains(event.target)
      )
        setMenu(null);
    }
    document.addEventListener("pointerdown", clickOutside, true);
    return () =>
      document.removeEventListener("pointerdown", clickOutside, true);
  }, [menu]);
  const previewOpen =
    navigation.preview !== null && !navigation.preview.references;
  useLayoutEffect(() => {
    const host = contentRef.current;
    if (!host || !previewOpen) return;
    const before = host.inert;
    host.inert = true;
    return () => {
      host.inert = before;
    };
  }, [contentRef, previewOpen]);
  function restoreFocus() {
    const element = origin.current;
    // Wait for the preview cleanup to release the inert code pane.
    requestAnimationFrame(() => {
      if (!element?.isConnected) return;
      if (!element.hasAttribute("tabindex")) element.tabIndex = -1;
      element.focus({ preventScroll: true });
    });
  }
  const activeMenu =
    menu?.position.shownPath === scope.path &&
    menu.position.paintedHead === scope.headSha &&
    scope.enabled
      ? menu
      : null;
  return (
    <>
      {quickOpen && scope.enabled && (
        <ReviewQuickOpen
          key={scope.headSha}
          scope={scope}
          changedPaths={changedPaths}
          close={closeQuickOpen}
          select={(path, line, sha) => {
            if (
              document.activeElement instanceof HTMLElement &&
              !document.activeElement.closest('[role="dialog"]')
            ) {
              origin.current = document.activeElement;
            } else {
              origin.current = contentRef.current;
            }
            closeQuickOpen();
            void navigation.openFile(path, line, sha);
          }}
        />
      )}
      {activeMenu &&
        createPortal(
          <div
            ref={menuPanel}
            className="fixed z-50 flex flex-col rounded-md border bg-popover p-1 shadow-md"
            style={{ left: activeMenu.x, top: activeMenu.y }}
          >
            <Button
              ref={menuButton}
              variant="ghost"
              size="sm"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setMenu(null);
                  restoreFocus();
                }
              }}
              onClick={() => {
                setMenu(null);
                setReferenceSearch(false);
                void navigation.open(activeMenu.position);
              }}
            >
              Go to definition
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setMenu(null);
                  restoreFocus();
                }
              }}
              onClick={() => {
                setMenu(null);
                setReferenceSearch(true);
                void navigation.findReferences(activeMenu.position);
              }}
            >
              Find References
            </Button>
          </div>,
          document.body,
        )}
      {navigation.working && (
        <div
          role="status"
          className="pointer-events-none absolute right-3 bottom-3 z-30 rounded-md border bg-background px-2 py-1 text-xs shadow-sm"
        >
          {referenceSearch ? "Analyzing MR references…" : "Loading MR source…"}
        </div>
      )}
      {navigation.artifactOffer && (
        <aside className="absolute top-0 right-0 z-40 flex w-[min(24rem,100%)] flex-col gap-3 rounded-md border border-border bg-background p-4 shadow-lg">
          <strong>Installed dependency source</strong>
          <p className="text-sm">{navigation.artifactOffer.label}</p>
          <p className="text-xs text-muted-foreground">
            Read the exact installed package selected by the current working
            copy. No download or package execution.
          </p>
          <Button
            disabled={navigation.working}
            onClick={() => void navigation.artifactOffer?.choose()}
          >
            Open installed source
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              navigation.cancelSource();
              restoreFocus();
            }}
          >
            Cancel
          </Button>
        </aside>
      )}
      {navigation.chooser && (
        <aside className="absolute top-0 right-0 bottom-0 z-40 flex w-[min(24rem,100%)] flex-col overflow-auto border-l border-border bg-background shadow-lg">
          <SourceRevisionPicker
            packageName={navigation.chooser.packageName}
            version={navigation.chooser.version}
            sourceHint={navigation.chooser.sourceHint}
            repos={navigation.chooser.repos}
            onChoose={navigation.chooseSource}
            onCancel={() => {
              navigation.cancelSource();
              restoreFocus();
            }}
          />
        </aside>
      )}
      {navigation.preview && (
        <DefinitionPreview
          key={navigation.preview.visitId}
          result={navigation.preview}
          changedPaths={changedPaths}
          viewStates={viewStates.current}
          backInHistory={navigation.canBack ? () => navigation.move(-1) : null}
          forwardInHistory={
            navigation.canForward ? () => navigation.move(1) : null
          }
          follow={(path, line, column, lineText) => {
            const from = navigation.preview;
            if (!from || from.artifactScope) return;
            void navigation.open(
              {
                path,
                line,
                column,
                lineText,
                side: from.side,
                shownPath: scope.path ?? path,
                paintedHead: scope.headSha,
              },
              from,
            );
          }}
          close={() => {
            navigation.close();
            restoreFocus();
          }}
        />
      )}
    </>
  );
}
