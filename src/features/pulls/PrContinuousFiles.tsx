import "@/features/diff/diff-toolbar.css";
import { XIcon } from "@phosphor-icons/react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { DiffStatSlot } from "@/components/diff-stat";
import { PathText } from "@/components/path-text";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { DiffFilePath } from "@/features/diff/DiffFilePath";
import { DiffPathControlsHost } from "@/features/diff/DiffPathRow";
import { DiffPaneHold } from "@/features/diff/diff-pane-hold";
import { lineComposerOpen } from "@/features/diff/whitespace-mode";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  eventToBinding,
  hasChordModifier,
  isModWheel,
} from "@/lib/hotkeys/binding";
import { getAvailableSnapshot } from "@/lib/hotkeys/handler-registry";
import { useT } from "@/lib/i18n/runtime";
import {
  DEFAULT_DIFF_NAVIGATION,
  type DiffNavigationSettings,
} from "@/lib/settings/diff-navigation-profile";
import {
  prepareFileScrollTransition,
  takeFileScrollTransition,
} from "./file-scroll-transition";
import type { ChangeFileNavigation } from "./PrChangesNav";
import {
  advanceFileEdgeGesture,
  emptyFileEdgeGesture,
  type FileScrollDirection,
  fileEdgeIdleMs,
  fileEdgePullOffset,
  releaseFileEdgeGesture,
} from "./pr-file-edge-gesture";

const HEIGHT_KEY = "gitdesktop.review.follow-file-content";
const HEIGHT_EVENT = "gitdesktop-review-file-height";
function readHeight() {
  try {
    return window.localStorage.getItem(HEIGHT_KEY) === "true";
  } catch {
    return false;
  }
}
function subscribeHeight(listener: () => void) {
  window.addEventListener(HEIGHT_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(HEIGHT_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}
export function usePrFollowFileContent() {
  const enabled = useSyncExternalStore(
    subscribeHeight,
    readHeight,
    () => false,
  );
  const [temporary, setTemporary] = useState<boolean | null>(null);
  const value = temporary ?? enabled;
  return [
    value,
    () => {
      recordDiagnostic(
        value ? "file_height_single_started" : "file_height_continuous_started",
      );
      try {
        window.localStorage.setItem(HEIGHT_KEY, String(!value));
        window.dispatchEvent(new Event(HEIGHT_EVENT));
        recordDiagnostic("file_height_saved");
      } catch {
        setTemporary(!value);
        recordDiagnostic("file_height_storage_failed");
      }
    },
  ] as const;
}

type FileRow = {
  path: string;
  displayPath?: string;
  sideLabel?: string;
  temporary?: boolean;
  additions?: number;
  deletions?: number;
  statsUnknown?: boolean;
};

const STICKY_INSET = 4;

/** Keep the existing changed-file order. A preview goes by path immediately
 * before the first greater changed path; it never changes the MR file list. */
export function continuousFileRows(
  changes: readonly FileRow[],
  preview: ReadonlySet<string>,
) {
  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  const changed = new Set(changes.map(({ path }) => path));
  const rows = [...changes];
  for (const path of [...preview].sort(compare)) {
    if (changed.has(path)) continue;
    const before = rows.findIndex((row) => compare(row.path, path) > 0);
    rows.splice(before === -1 ? rows.length : before, 0, {
      path,
      temporary: true,
    });
  }
  return rows;
}

export type ContinuousFileJump = {
  path: string;
  sequence: number;
  instant?: boolean;
  scrollTop?: number;
};

type FilesProps = {
  rows: readonly FileRow[];
  active: string | null;
  jump: ContinuousFileJump | null;
  stickyInset?: number;
  follow: boolean;
  enabled: boolean;
  navigationPrefs?: Readonly<DiffNavigationSettings>;
  gotoBinding?: string | null;
  scrollRef: RefObject<HTMLDivElement | null>;
  onVisible: (path: string) => void;
  onClosePreview: (path: string) => void;
  renderFile: (row: FileRow, allowFull?: boolean) => ReactNode;
  /** Only eligible complete comparisons use serialized hydration. Paged mode
   * already owns a single body and needs no queue. */
  serialFullRow?: (row: FileRow) => boolean;
  renderHeaderActions?: (
    row: FileRow,
    scrollToChange: (target: HTMLElement) => boolean,
    keyboard: ChangeFileNavigation,
  ) => ReactNode;
};

export function FitFileHeightButton({
  follow,
  enabled,
  onToggle,
}: {
  follow: boolean;
  enabled: boolean;
  onToggle: (hadFocus: boolean) => void;
}) {
  const t = useT();
  const select = (mode: boolean, hadFocus: boolean) => {
    if (enabled && follow !== mode) onToggle(hadFocus);
  };
  const handleKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (
      !enabled ||
      hasChordModifier(event) ||
      event.shiftKey ||
      event.getModifierState("AltGraph")
    )
      return;
    let mode: boolean;
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowUp":
      case "ArrowRight":
      case "ArrowDown":
        mode = !follow;
        break;
      case "Home":
        mode = false;
        break;
      case "End":
        mode = true;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    select(mode, true);
  };
  return (
    <div
      role="radiogroup"
      aria-label={t("Fit file height")}
      aria-disabled={!enabled || undefined}
      className="review-workbench-height-modes diff-toolbar-group"
    >
      {[false, true].map((mode) => (
        <Tooltip key={String(mode)}>
          <TooltipTrigger
            render={
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                role="radio"
                aria-checked={follow === mode}
                aria-label={mode ? t("Continuous files") : t("Single file")}
                aria-disabled={!enabled || undefined}
                tabIndex={follow === mode ? 0 : -1}
                onClick={(event) =>
                  select(mode, document.activeElement === event.currentTarget)
                }
                onKeyDown={handleKey}
                data-review-height-switch={follow === mode ? "" : undefined}
                className="review-workbench-height-mode diff-toolbar-segment diff-toolbar-icon"
              />
            }
          >
            <svg
              aria-hidden
              focusable="false"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="size-4"
            >
              {mode ? (
                <>
                  <rect x="3" y="2" width="14" height="7" rx="1.25" />
                  <path d="M6 5.5h8" />
                  <rect x="3" y="11" width="14" height="7" rx="1.25" />
                  <path d="M6 14.5h8" />
                </>
              ) : (
                <>
                  <rect x="3" y="2" width="14" height="16" rx="1.25" />
                  <path d="M13 2v16M15 6v4M6 6h4M6 10h4M6 14h3" />
                </>
              )}
            </svg>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="end">
            {mode
              ? t(
                  "Continuous files — Scroll all files continuously, each file fits its content.",
                )
              : t(
                  "Single file — Scroll within this file. Pause at an edge, then push and release to switch files.",
                )}
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

function ReviewFileBody({
  interactive,
  header,
  settlePath,
  onFullSettled,
  children,
}: {
  interactive: boolean;
  header: HTMLElement | null;
  settlePath?: string;
  onFullSettled?: (path: string) => void;
  children: ReactNode;
}) {
  const [pending, setPending] = useState(0);
  const reportSettled = useCallback((settled: boolean) => {
    if (settled) return () => undefined;
    setPending((count) => count + 1);
    return () => setPending((count) => count - 1);
  }, []);
  // A ready gate reports from layout effects; wait through two animation
  // frames before starting another expensive comparison. This yields actual
  // paint/input opportunities and keeps a canceled/remounted card from
  // granting a stale continuation.
  useEffect(() => {
    if (!settlePath || !onFullSettled || pending !== 0) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => onFullSettled(settlePath));
    });
    return () => {
      cancelAnimationFrame(first);
      if (second) cancelAnimationFrame(second);
    };
  }, [settlePath, onFullSettled, pending]);
  return (
    <DiffPaneHold.Provider
      value={{ phase: "shown", interactive, reportSettled }}
    >
      {pending > 0 && <span hidden data-review-file-loading />}
      <DiffPathControlsHost.Provider value={header}>
        {children}
      </DiffPathControlsHost.Provider>
    </DiffPaneHold.Provider>
  );
}

export function PrContinuousFiles(props: FilesProps) {
  return props.follow ? <PrFileFlow {...props} /> : <PrPagedFiles {...props} />;
}

/** One natural-flow vertical scroller. Only lightweight headings and measured
 * placeholders exist far away. In-range cards own their existing diff model
 * and revision queries; observing an unloaded row never fetches the whole file. */
function PrFileFlow({
  rows,
  active,
  jump,
  follow,
  stickyInset = STICKY_INSET,
  enabled,
  gotoBinding,
  scrollRef,
  onVisible,
  onClosePreview,
  renderFile,
  serialFullRow,
  renderHeaderActions,
}: FilesProps) {
  const t = useT();
  const [nearby, setNearby] = useState<ReadonlySet<string>>(() => new Set());
  const [viewport, setViewport] = useState(0);
  const [retained, setRetained] = useState<string | null>(null);
  const drawn = (row: FileRow, index: number) =>
    row.path === active ||
    nearby.has(row.path) ||
    retained === row.path ||
    (active === null && index === 0);
  const eligible = rows.filter(
    (row, index) => drawn(row, index) && serialFullRow?.(row),
  );
  const eligiblePaths = new Set(eligible.map((row) => row.path));
  const [readyFull, setReadyFull] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  // A full card which unmounted cannot carry readiness to a subsequent mount.
  // The caller keys this flow on the exact MR/head identity.
  const validReady = new Set(
    [...readyFull].filter((path) => eligiblePaths.has(path)),
  );
  if (validReady.size !== readyFull.size) setReadyFull(validReady);
  // Current intent always preempts a neighbor. Retained-only, non-nearby
  // cards may keep an already-painted full body, but never start a new one.
  const activeCandidate = active === null ? eligible[0]?.path : active;
  const needsActive =
    activeCandidate !== undefined &&
    eligiblePaths.has(activeCandidate) &&
    !validReady.has(activeCandidate);
  const pendingFull = !enabled
    ? undefined
    : needsActive
      ? activeCandidate
      : eligible.find(
          (row) => nearby.has(row.path) && !validReady.has(row.path),
        )?.path;
  const pendingRef = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    pendingRef.current = pendingFull;
    return () => {
      pendingRef.current = undefined;
    };
  }, [pendingFull]);
  const grantFull = useCallback((path: string) => {
    if (pendingRef.current !== path) return;
    setReadyFull((previous) =>
      previous.has(path) ? previous : new Set([...previous, path]),
    );
  }, []);
  const [headerTarget, setHeaderTarget] = useState<{
    path: string;
    node: HTMLElement;
  } | null>(null);
  const attachHeader = useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || !active) return;
      setHeaderTarget({ path: active, node });
      return () => setHeaderTarget((old) => (old?.node === node ? null : old));
    },
    [active],
  );
  const elements = useRef(new Map<string, HTMLElement>());
  const committed = useRef(0);
  const previousFollow = useRef(follow);
  const lock = useRef<{
    path: string;
    until: number;
    alignHeader?: boolean;
    headerLanded?: boolean;
    pointerOwned?: boolean;
  } | null>(null);
  const measured = useRef(new Map<string, number>());
  const requestVisibilityRead = useRef<(() => void) | null>(null);
  // A single viewport anchor survives observer recreation and React commits.
  // Two independent anchor snapshots can compensate for the same lazy body
  // growth twice (and momentarily select an offscreen neighbor).
  const flowAnchor = useRef<{
    path: string;
    top: number;
    height: number;
  } | null>(null);
  const keyboard = useChangeFileNavigation(rows, active, onVisible);
  const keyboardArrival = keyboard.arrival;
  // Once a tree jump first reaches its chosen header, retain that exact
  // header through placeholder swaps and delayed body measurement. The
  // observer can be recreated by the same React commit that moved the card,
  // so relying only on a prior ResizeObserver position loses this anchor.
  // Wheel, touch, pointer and keyboard takeover still clear the lock below.
  const retainLandedHeader = useCallback(
    (host: HTMLElement) => {
      const request = lock.current;
      if (!request?.alignHeader || performance.now() >= request.until)
        return false;
      const target = elements.current.get(request.path);
      if (!target) return false;
      const delta =
        target.getBoundingClientRect().top -
        host.getBoundingClientRect().top -
        stickyInset;
      const firstArrival = !request.headerLanded && Math.abs(delta) < 15;
      if (firstArrival) request.headerLanded = true;
      if (!request.headerLanded) return false;
      const top = Math.max(
        0,
        Math.min(host.scrollHeight - host.clientHeight, host.scrollTop + delta),
      );
      if (firstArrival || Math.abs(top - host.scrollTop) > 1) {
        if (typeof host.scrollTo === "function")
          host.scrollTo({ top, behavior: "instant" });
        else host.scrollTop = top;
      }
      return true;
    },
    [stickyInset],
  );

  // A keyboard switch isn't a scroll-driven selection. Put its file on the
  // sticky line now; the hunk navigator will land on a line once it renders.
  useLayoutEffect(() => {
    const host = scrollRef.current;
    const target =
      keyboardArrival && elements.current.get(keyboardArrival.path);
    if (!host || !target || !keyboardArrival) return;
    lock.current = {
      path: keyboardArrival.path,
      until: performance.now() + 850,
    };
    host.scrollTo?.({
      top:
        host.scrollTop +
        target.getBoundingClientRect().top -
        host.getBoundingClientRect().top -
        stickyInset,
      behavior: "instant",
    });
  }, [keyboardArrival, scrollRef, stickyInset]);
  const visible = useEffectEvent((path: string) => {
    if (enabled && path !== active) onVisible(path);
  });

  const headerMenuOpen = useEffectEvent(
    () =>
      active !== null &&
      Boolean(
        elements.current
          .get(active)
          ?.querySelector('[data-review-file-header] [aria-expanded="true"]'),
      ),
  );

  useLayoutEffect(() => {
    const host = scrollRef.current;
    if (!host) return;
    const sync = () => setViewport(host.clientHeight);
    sync();
    if (!window.ResizeObserver) return;
    const resize = new ResizeObserver(sync);
    resize.observe(host);
    return () => resize.disconnect();
  }, [scrollRef]);

  // Stats or renderer status updates can replace row objects without changing
  // the order. Keep observers and a pending explicit jump alive for that case.
  const orderKey = JSON.stringify(rows.map((row) => row.path));
  const order = useMemo(() => JSON.parse(orderKey) as string[], [orderKey]);
  const viewportCard = useCallback(
    (host: HTMLElement) => {
      const nodes = host.children;
      const viewport = host.getBoundingClientRect();
      const top = viewport.top + stickyInset + 1;
      let lo = 0;
      let hi = nodes.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (nodes[mid].getBoundingClientRect().top <= top) lo = mid + 1;
        else hi = mid;
      }
      let node = nodes[Math.max(0, lo - 1)] as HTMLElement | undefined;
      const next = nodes[lo] as HTMLElement | undefined;
      const headerHeight =
        node
          ?.querySelector("[data-review-file-header]")
          ?.getBoundingClientRect().height ?? 0;
      // A neighboring heading only takes ownership when that card really
      // intersects the viewport, not when it is still a distant placeholder.
      if (
        node &&
        next &&
        node !== next &&
        node.getBoundingClientRect().bottom <= top + headerHeight &&
        next.getBoundingClientRect().top < viewport.top + host.clientHeight
      )
        node = next;
      return node;
    },
    [stickyInset],
  );

  const rememberViewport = useCallback(
    (host: HTMLElement) => {
      if (!host.clientHeight) return;
      const node = viewportCard(host);
      const path = node?.dataset.reviewFlowPath;
      if (!node || !path) return;
      const rect = node.getBoundingClientRect();
      flowAnchor.current = {
        path,
        top: host.scrollTop + rect.top - host.getBoundingClientRect().top,
        height: rect.height,
      };
    },
    [viewportCard],
  );

  const reconcileViewport = useCallback(
    (host: HTMLElement) => {
      if (retainLandedHeader(host)) return;
      const anchor = flowAnchor.current;
      const node = anchor && elements.current.get(anchor.path);
      const locked = Boolean(
        lock.current && performance.now() < lock.current.until,
      );
      if (!anchor || !node || !host.clientHeight) return;
      const priorRelative = anchor.top - host.scrollTop;
      const alignedLockedTarget =
        locked &&
        lock.current?.path === anchor.path &&
        (lock.current.alignHeader ||
          Math.abs(priorRelative - stickyInset) < 40);
      if (
        priorRelative < host.clientHeight &&
        priorRelative + anchor.height > stickyInset &&
        host.scrollTop > 0 &&
        (!locked || alignedLockedTarget)
      ) {
        const rect = node.getBoundingClientRect();
        const top =
          host.scrollTop + rect.top - host.getBoundingClientRect().top;
        const change = top - anchor.top;
        if (Math.abs(change) > 1) host.scrollTop += change;
        // Consume this geometry change exactly once, even if Intersection
        // and ResizeObserver report it in different frames.
        flowAnchor.current = { path: anchor.path, top, height: rect.height };
      }
    },
    [retainLandedHeader, stickyInset],
  );

  useEffect(() => {
    const host = scrollRef.current;
    if (!host || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(
      (entries) => {
        reconcileViewport(host);
        if (!lock.current || performance.now() >= lock.current.until)
          rememberViewport(host);
        setNearby((previous) => {
          const next = new Set(previous);
          for (const entry of entries) {
            const node = entry.target as HTMLElement;
            const path = node.dataset.reviewFlowPath;
            if (!path) continue;
            if (entry.isIntersecting) next.add(path);
            else {
              if (
                node.dataset.reviewFlowBody === "true" &&
                !node.querySelector("[data-review-file-loading]") &&
                node.offsetHeight > 0
              )
                measured.current.set(path, node.offsetHeight);
              next.delete(path);
            }
          }
          if (
            next.size === previous.size &&
            [...next].every((path) => previous.has(path))
          )
            return previous;
          return next;
        });
      },
      { root: host, rootMargin: "160px 0px" },
    );
    for (const path of order) {
      const node = elements.current.get(path);
      if (node) observer.observe(node);
    }
    return () => observer.disconnect();
  }, [order, scrollRef, reconcileViewport, rememberViewport]);

  // Preserve the actual card against lazy mount/unmount and delayed syntax
  // measurements. Native anchoring is disabled for this sticky-header flow.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-observe newly mounted nearby bodies
  useLayoutEffect(() => {
    const host = scrollRef.current;
    if (!host || !window.ResizeObserver) return;
    reconcileViewport(host);
    const observer = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const node = target as HTMLElement;
        const path = node.dataset.reviewFlowPath;
        if (
          path &&
          node.dataset.reviewFlowBody === "true" &&
          !node.querySelector("[data-review-file-loading]") &&
          node.offsetHeight > 0
        )
          measured.current.set(path, node.offsetHeight);
      }
      reconcileViewport(host);
      requestVisibilityRead.current?.();
    });
    // Only observe mounted bodies and earlier placeholders affected by hydration.
    for (const node of elements.current.values()) {
      if (node.dataset.reviewFlowBody === "true") observer.observe(node);
    }
    return () => observer.disconnect();
  }, [active, nearby, retained, order, scrollRef, reconcileViewport]);

  useLayoutEffect(() => {
    const host = scrollRef.current;
    if (
      !host ||
      !jump ||
      jump.path !== active ||
      committed.current === jump.sequence ||
      !order.includes(jump.path)
    )
      return;
    const target = elements.current.get(jump.path);
    if (!target) return;
    committed.current = jump.sequence;
    const distance = () =>
      target.getBoundingClientRect().top -
      host.getBoundingClientRect().top -
      stickyInset;
    const reduced = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const animate = !jump.instant && !reduced;
    const delta = distance();
    const end = host.scrollTop + delta;
    const request = {
      path: jump.path,
      // This is a ceiling for interrupted/slow content, not a fixed hold:
      // release after the actual header and loading bodies settle instead.
      until: performance.now() + 10000,
      alignHeader: true,
      headerLanded: false,
    };
    lock.current = request;
    let frame = 0;
    // Native smooth scrolling resolves an absolute destination once. Lazy
    // comparison bodies can move that destination before the animation ends.
    // Drive only the bounded, final leg against the *live* header geometry;
    // after landing, own correction until timeout or fresh user input.
    if (animate && Math.abs(delta) > host.clientHeight * 2)
      host.scrollTo?.({
        top: end - Math.sign(delta) * 140,
        behavior: "instant",
      });
    const start = performance.now();
    const duration = 220;
    let progress = 0;
    let stableSince: number | null = null;
    const remainingToHeader = () =>
      Math.max(
        0,
        Math.min(
          host.scrollHeight - host.clientHeight,
          host.scrollTop + distance(),
        ),
      ) - host.scrollTop;
    const land = () => {
      request.headerLanded = true;
      retainLandedHeader(host);
    };
    if (!animate) land();
    const tick = (now: number) => {
      if (
        lock.current !== request ||
        !target.isConnected ||
        now >= request.until
      )
        return;
      const before = remainingToHeader();
      if (!retainLandedHeader(host)) {
        const elapsed = Math.max(0, Math.min(1, (now - start) / duration));
        const eased = 1 - (1 - elapsed) ** 3;
        if (elapsed >= 1 || Math.abs(before) < 15) land();
        else {
          const remaining = Math.max(0.0001, 1 - progress);
          const fraction = Math.max(
            0,
            Math.min(1, (eased - progress) / remaining),
          );
          host.scrollTo?.({
            top: host.scrollTop + before * fraction,
            behavior: "instant",
          });
          progress = eased;
          retainLandedHeader(host);
        }
      }
      if (request.headerLanded) {
        // A near card can still be loading after the initial header lands.
        // Hold until the real destination has stayed steady, not until an
        // arbitrary wall-clock time from the initiating click.
        if (
          Math.abs(before) > 1 ||
          host.querySelector("[data-review-file-loading]")
        )
          stableSince = null;
        else if (stableSince === null) stableSince = now;
        else if (now - stableSince >= 650) {
          rememberViewport(host);
          request.until = now;
          return;
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [
    active,
    jump,
    order,
    scrollRef,
    stickyInset,
    retainLandedHeader,
    rememberViewport,
  ]);

  useLayoutEffect(() => {
    const host = scrollRef.current;
    if (!host || committed.current !== 0 || !active) return;
    const target = elements.current.get(active);
    if (target && target !== host.firstElementChild) {
      host.scrollTop +=
        target.getBoundingClientRect().top -
        host.getBoundingClientRect().top -
        stickyInset;
    }
    committed.current = -1;
  }, [active, scrollRef, stickyInset]);

  useLayoutEffect(() => {
    if (previousFollow.current === follow) return;
    previousFollow.current = follow;
    measured.current.clear();
    const host = scrollRef.current;
    const node = active && elements.current.get(active);
    if (host && node) {
      host.scrollTop +=
        node.getBoundingClientRect().top -
        host.getBoundingClientRect().top -
        stickyInset;
    }
  }, [active, follow, scrollRef, stickyInset]);

  useEffect(() => {
    const host = scrollRef.current;
    if (!host) return;
    let frame = 0;
    const cancel = (event: Event) => {
      if (
        event.type === "pointerdown" &&
        event.target instanceof Element &&
        event.target.closest("[data-review-file-header] button")
      )
        return;
      const request = lock.current;
      if (
        request &&
        ((request.alignHeader && !request.headerLanded) ||
          request.pointerOwned) &&
        performance.now() < request.until &&
        event.type === "pointerdown" &&
        event.target instanceof Element &&
        (!(event instanceof MouseEvent) || event.button === 0)
      ) {
        const target = event.target;
        const card = target.closest<HTMLElement>("[data-review-flow-path]");
        const code = target.closest<HTMLElement>("[data-gd-diff-row-focus]");
        const viewport = host.getBoundingClientRect();
        const bounds = card?.getBoundingClientRect();
        const codeBounds = code?.getBoundingClientRect();
        if (
          code &&
          card &&
          bounds &&
          codeBounds &&
          card.parentElement === host &&
          elements.current.get(request.path) === card &&
          card.dataset.reviewFlowPath === request.path &&
          card.dataset.flowCurrent === "true" &&
          card.dataset.reviewFlowBody === "true" &&
          !target.closest('[inert],[hidden],[aria-hidden="true"]') &&
          bounds.bottom > viewport.top + stickyInset &&
          bounds.top < viewport.bottom &&
          codeBounds.bottom > viewport.top + stickyInset &&
          codeBounds.top < viewport.bottom
        ) {
          // The explicit selection is already visible and the user is clicking
          // its actual code, even though its header may still be approaching
          // the sticky line. Cancel the animation, not that file ownership.
          // Reuse the original ceiling without extending it or moving content
          // beneath the pointer. Wheel/touch, a new click or scroll/navigation
          // key still hand ownership back to the normal viewport selection.
          lock.current = {
            path: request.path,
            until: request.until,
            pointerOwned: true,
          };
          flowAnchor.current = null;
          return;
        }
      }
      if (
        request?.pointerOwned &&
        performance.now() < request.until &&
        event.type === "keydown" &&
        event instanceof globalThis.KeyboardEvent &&
        gotoBinding &&
        eventToBinding(event) === gotoBinding &&
        getAvailableSnapshot().has("diff-go-to-line") &&
        event.target instanceof Element &&
        event.target.closest("[data-gd-diff-row-focus]") &&
        elements.current.get(request.path)?.dataset.flowCurrent === "true" &&
        elements.current.get(request.path)?.contains(event.target)
      ) {
        // Only the actual effective, live Goto chord keeps the current
        // clicked file. All other keys (including custom navigation) yield
        // to the normal viewport ownership logic.
        return;
      }
      lock.current = null;
      flowAnchor.current = null;
    };
    const read = () => {
      frame = 0;
      if (!host.clientHeight) return;
      if (
        lock.current?.pointerOwned &&
        elements.current.get(lock.current.path)?.dataset.flowCurrent !== "true"
      )
        lock.current = null;
      if (lock.current && performance.now() < lock.current.until) return;
      // A focus move into a file's popup must not swap the file beneath it.
      if (headerMenuOpen()) return;
      const maxScroll = host.scrollHeight - host.clientHeight;
      if (maxScroll <= 1) return;
      // A short final card never reaches the sticky line at the scroll end.
      // A one-pixel tolerance accounts for fractional scrollTop values.
      if (maxScroll - host.scrollTop <= 1) {
        const last = host.lastElementChild as HTMLElement | null;
        const path = last?.dataset.reviewFlowPath;
        if (path) visible(path);
        return;
      }
      const node = viewportCard(host);
      const path = node?.dataset.reviewFlowPath;
      if (path) visible(path);
    };
    const refresh = () => {
      // Reconcile geometry before paint, but do not synchronously change the
      // selected card from a layout effect. Changing the current header or
      // mounting/unmounting Full file bodies can change geometry again and
      // recursively enter another React commit. Coalesce selection reads with
      // native scroll reads, once per animation frame.
      reconcileViewport(host);
      if (!lock.current || performance.now() >= lock.current.until)
        rememberViewport(host);
      if (!frame) frame = requestAnimationFrame(read);
    };
    const onScroll = () => {
      // A native scroll changes the viewport, not the document geometry.
      // Snapshot its real location rather than compensating the scroll itself.
      retainLandedHeader(host);
      if (!lock.current || performance.now() >= lock.current.until)
        rememberViewport(host);
      if (!frame) frame = requestAnimationFrame(read);
    };
    // Child-only hydration and React commits may move the chosen card
    // without a scroll event. Revalidate before the next painted frame.
    requestVisibilityRead.current = refresh;
    host.addEventListener("scroll", onScroll, { passive: true });
    host.addEventListener("wheel", cancel, { passive: true });
    host.addEventListener("touchstart", cancel, { passive: true });
    host.addEventListener("pointerdown", cancel, { passive: true });
    host.addEventListener("keydown", cancel);
    return () => {
      cancelAnimationFrame(frame);
      if (requestVisibilityRead.current === refresh)
        requestVisibilityRead.current = null;
      host.removeEventListener("scroll", onScroll);
      host.removeEventListener("wheel", cancel);
      host.removeEventListener("touchstart", cancel);
      host.removeEventListener("pointerdown", cancel);
      host.removeEventListener("keydown", cancel);
    };
  }, [
    scrollRef,
    viewportCard,
    reconcileViewport,
    rememberViewport,
    retainLandedHeader,
    stickyInset,
    gotoBinding,
  ]);

  useLayoutEffect(() => {
    requestVisibilityRead.current?.();
  });

  function scrollToChange(path: string, target: HTMLElement) {
    const host = scrollRef.current;
    const card = elements.current.get(path);
    if (!enabled || path !== active || !host || !card?.contains(target))
      return false;

    const viewportTop = host.getBoundingClientRect().top + host.clientTop;
    const firstTop = card.getBoundingClientRect().top - viewportTop;
    const stickyHeight =
      card.querySelector("[data-review-file-header]")?.getBoundingClientRect()
        .height ?? 0;
    const line = target.getBoundingClientRect();
    const center =
      line.top -
      viewportTop +
      (line.height - host.clientHeight + stickyHeight) / 2;
    // Centering the first change of a file can otherwise put the previous
    // file above the sticky line, which makes it the active file.
    const top = host.scrollTop + Math.max(firstTop - stickyInset, center);
    // At the scroll limit, a short last card normally takes over. Keep this
    // explicit within-file jump anchored, just like a jump to a file header.
    lock.current = { path, until: performance.now() + 850 };
    host.scrollTo({ top, behavior: "instant" });
    return true;
  }

  return (
    <div
      ref={scrollRef}
      role="region"
      aria-label={t("Continuous file changes")}
      tabIndex={0}
      className="review-continuous-flow ph-no-capture"
      data-follow-content={follow}
      data-mr-review-scroller
      data-mr-review-flow
      style={
        {
          "--review-file-min": `${viewport}px`,
          "--review-sticky-inset": `${stickyInset}px`,
        } as CSSProperties
      }
      onFocusCapture={(event) => {
        const path =
          event.target.closest<HTMLElement>("[data-review-flow-path]")?.dataset
            .reviewFlowPath ?? null;
        setRetained(
          event.target.closest("[data-review-file-header]") ? null : path,
        );
      }}
      onBlurCapture={(event) => {
        if (
          lineComposerOpen() ||
          event.currentTarget.contains(event.relatedTarget)
        )
          return;
        setRetained(null);
      }}
    >
      {rows.map((row, index) => {
        const current = row.path === active;
        const draw = drawn(row, index);
        const fullEligible = eligiblePaths.has(row.path);
        const allowFull =
          !fullEligible || validReady.has(row.path) || pendingFull === row.path;
        const estimated = Math.max(
          200,
          Math.min(
            1200,
            36 + ((row.additions ?? 0) + (row.deletions ?? 0)) * 20,
          ),
        );
        const remembered = measured.current.get(row.path) ?? estimated;
        return (
          <section
            key={row.path}
            ref={(node) => {
              if (node) elements.current.set(row.path, node);
              else elements.current.delete(row.path);
            }}
            data-review-flow-path={row.path}
            data-review-flow-body={draw}
            data-flow-current={current}
            className="review-continuous-card"
            style={
              {
                "--review-flow-placeholder": `${remembered}px`,
              } as CSSProperties
            }
          >
            <ReviewFileHeader
              row={row}
              current={current}
              onClosePreview={onClosePreview}
              attachHeader={attachHeader}
              actions={
                current &&
                renderHeaderActions?.(
                  row,
                  (target) => scrollToChange(row.path, target),
                  keyboard,
                )
              }
            />
            {draw && (
              <ReviewFileBody
                interactive={enabled && current}
                settlePath={pendingFull === row.path ? row.path : undefined}
                onFullSettled={grantFull}
                header={
                  current && headerTarget?.path === row.path
                    ? headerTarget.node
                    : null
                }
              >
                {!allowFull && (
                  <div
                    data-review-full-queued
                    className="px-3 py-1 text-xs text-muted-foreground"
                  >
                    {t("Full file queued…")}
                  </div>
                )}
                {renderFile(row, allowFull)}
              </ReviewFileBody>
            )}
          </section>
        );
      })}
    </div>
  );
}

function ReviewFileHeader({
  row,
  current,
  onClosePreview,
  attachHeader,
  actions,
}: {
  row: FileRow;
  current: boolean;
  onClosePreview: FilesProps["onClosePreview"];
  attachHeader: (node: HTMLDivElement | null) => void | (() => void);
  actions: ReactNode;
}) {
  const t = useT();
  return (
    <header className="review-continuous-file-header" data-review-file-header>
      <DiffFilePath path={row.displayPath ?? row.path} />
      {row.sideLabel && (
        <span className="shrink-0 text-xs text-muted-foreground">
          {row.sideLabel}
        </span>
      )}
      {current && row.temporary && (
        <div ref={attachHeader} className="review-continuous-header-controls" />
      )}
      {row.temporary ? (
        <>
          <span className="text-xs text-muted-foreground">
            {t("Temporary preview")}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={`${t("Close preview")}: ${row.displayPath ?? row.path}`}
            onClick={() => onClosePreview(row.path)}
          >
            <XIcon aria-hidden />
          </Button>
        </>
      ) : row.statsUnknown ? (
        <span
          aria-label={t("Diff line counts unavailable")}
          className="text-xs text-muted-foreground"
        >
          —
        </span>
      ) : !row.sideLabel ||
        row.additions !== undefined ||
        row.deletions !== undefined ? (
        <DiffStatSlot
          stat={{
            added: row.additions ?? 0,
            deleted: row.deletions ?? 0,
          }}
          className="shrink-0 whitespace-nowrap font-mono text-xs"
        />
      ) : null}
      {!row.temporary && (
        <span aria-hidden className="review-file-header-spacer" />
      )}
      {actions}
      {current && !row.temporary && (
        <div ref={attachHeader} className="review-continuous-header-controls" />
      )}
    </header>
  );
}

/** Both layouts use the same changed-file order for keyboard navigation. */
function useChangeFileNavigation(
  rows: readonly FileRow[],
  active: string | null,
  onVisible: FilesProps["onVisible"],
  beforeOpen?: (path: string) => void,
) {
  const [requested, setRequested] = useState<{
    path: string;
    forward: boolean;
  } | null>(null);
  const index = rows.findIndex((row) => row.path === active);
  const previous =
    index < 0
      ? undefined
      : rows.slice(0, index).findLast((row) => !row.temporary);
  const next =
    index < 0 ? undefined : rows.slice(index + 1).find((row) => !row.temporary);
  const arrival = requested?.path === active ? requested : null;

  const keyboard: ChangeFileNavigation = {
    previous,
    next,
    arrival,
    open(forward) {
      const neighbor = forward ? next : previous;
      if (!neighbor) return false;
      beforeOpen?.(neighbor.path);
      setRequested({ path: neighbor.path, forward });
      onVisible(neighbor.path);
      return true;
    },
    clearArrival() {
      setRequested(null);
    },
  };
  return keyboard;
}

function PrPagedFiles({
  rows,
  active,
  jump,
  enabled,
  navigationPrefs = DEFAULT_DIFF_NAVIGATION,
  scrollRef,
  onVisible,
  onClosePreview,
  renderFile,
  renderHeaderActions,
}: FilesProps) {
  const t = useT();
  const index = rows.findIndex((row) => row.path === active);
  const motionContext = useRef({ rows, navigationPrefs, jump });
  motionContext.current = { rows, navigationPrefs, jump };
  const row = rows[Math.max(0, index)];
  const path = row?.path;
  const keyboard = useChangeFileNavigation(
    rows,
    path ?? null,
    onVisible,
    (nextPath) => {
      if (scrollRef.current)
        prepareFileScrollTransition(
          scrollRef.current,
          nextPath,
          navigationPrefs,
        );
    },
  );
  const hasFile = path !== undefined;
  const [target, setTarget] = useState<HTMLDivElement | null>(null);
  const [cue, setCue] = useState<{
    path: string;
    neighbor: string;
    direction: FileScrollDirection;
    armed: boolean;
    progress: number;
  } | null>(null);
  const frame = useRef<HTMLDivElement | null>(null);
  const sheet = useRef<HTMLDivElement | null>(null);
  const content = useRef<HTMLElement | null>(null);
  const body = useRef<HTMLDivElement | null>(null);
  const landing = useRef<{
    path: string;
    direction: FileScrollDirection;
  } | null>(null);
  const wheel = useRef(emptyFileEdgeGesture);
  const lastJumpSequence = useRef<number | undefined>(undefined);
  const lastPositionedPath = useRef<string | undefined>(undefined);
  const quietTimer = useRef(0);
  const pullFrame = useRef<number | null>(null);
  const pendingPull = useRef<{ view: HTMLElement; translation: string } | null>(
    null,
  );
  const detachPin = useRef<(() => void) | null>(null);
  const started = useRef(false);
  // One fresh geometry read per input/release. Do not re-read layout after
  // writing the pull transform: that would force a synchronous style/layout
  // pass over a potentially large diff. Never cache across packets, since
  // lazy file content, zoom and resizing can change the actual scroll edge.
  const shortContent = (clientHeight: number) =>
    Boolean(
      body.current &&
        body.current.getBoundingClientRect().height <
          (clientHeight * navigationPrefs.shortFill) / 100,
    );

  const endPull = useCallback(() => {
    if (pullFrame.current !== null) cancelAnimationFrame(pullFrame.current);
    pullFrame.current = null;
    pendingPull.current = null;
    const view = sheet.current;
    if (!view) return;
    if (view.hasAttribute("data-edge-pulling"))
      view.removeAttribute("data-edge-pulling");
    if (view.style.getPropertyValue("--review-edge-translation"))
      view.style.removeProperty("--review-edge-translation");
  }, []);
  const finishDiagnostic = useCallback((requested: boolean) => {
    if (!started.current) return;
    started.current = false;
    recordDiagnostic(
      requested ? "file_edge_switch_requested" : "file_edge_cancelled",
    );
  }, []);
  const cancelGesture = useCallback(() => {
    window.clearTimeout(quietTimer.current);
    wheel.current = emptyFileEdgeGesture;
    setCue(null);
    endPull();
    finishDiagnostic(false);
  }, [endPull, finishDiagnostic]);

  const switchNeighbor = useEffectEvent((direction: FileScrollDirection) => {
    const neighbor = rows[Math.max(0, index) + direction];
    if (!neighbor || !enabled || !path || !scrollRef.current) {
      cancelGesture();
      return;
    }
    finishDiagnostic(true);
    wheel.current = { ...wheel.current, switched: true };
    landing.current = { path: neighbor.path, direction };
    prepareFileScrollTransition(
      scrollRef.current,
      neighbor.path,
      navigationPrefs,
    );
    onVisible(neighbor.path);
    // Immediate pixel-mode gestures need the same latch as discrete wheels:
    // the next file may be short, and the remaining momentum is not a new push.
    wheel.current = {
      ...wheel.current,
      at: performance.now(),
      switched: true,
    };
    setCue(null);
    endPull();
    window.clearTimeout(quietTimer.current);
    // The next file can have a different height. Check at the earliest
    // possible release without forcing layout after selection/paint;
    // releaseGesture rechecks fresh actual geometry and extends if short.
    quietTimer.current = window.setTimeout(
      releaseGesture,
      navigationPrefs.release,
    );
  });

  const releaseGesture: () => void = useEffectEvent(() => {
    const state = wheel.current;
    const host = scrollRef.current;
    const clientHeight = host?.clientHeight ?? 0;
    const shortFile = shortContent(clientHeight);
    const quiet = fileEdgeIdleMs(navigationPrefs, shortFile);
    const now = performance.now();
    const remaining = quiet - (now - state.at);
    // Native webviews may round timer deadlines to milliseconds. Never
    // mistake an early callback for an unarmed release.
    if (remaining > 0) {
      quietTimer.current = window.setTimeout(
        releaseGesture,
        Math.ceil(remaining),
      );
      return;
    }
    if (
      state.direction &&
      host &&
      enabled &&
      !host.querySelector("[data-diff-line-widget]") &&
      releaseFileEdgeGesture(state, now, navigationPrefs, shortFile)
    ) {
      const limit = Math.max(0, host.scrollHeight - clientHeight);
      const top = Math.max(0, Math.min(limit, host.scrollTop));
      if (limit <= 1 || (state.direction === 1 ? limit - top <= 1 : top <= 1)) {
        switchNeighbor(state.direction);
        return;
      }
    }
    cancelGesture();
  });

  const handleWheel = useEffectEvent((event: WheelEvent) => {
    const host = scrollRef.current;
    if (!host || !path) return;
    if (!enabled || host.querySelector("[data-diff-line-widget]")) {
      cancelGesture();
      return;
    }
    if (isModWheel(event)) {
      cancelGesture();
      return;
    }
    // Tiny horizontal/sign noise is normal on a trackpad. A deliberate
    // horizontal scroll, however, should preserve normal sideways scrolling
    // and cancel an armed vertical switch.
    if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) {
      if (Math.abs(event.deltaX) >= (event.deltaMode === 0 ? 12 : 1))
        cancelGesture();
      return;
    }
    if (
      event.defaultPrevented ||
      (event.target instanceof Element &&
        event.target.closest(
          "textarea, input, select, [contenteditable=true], [role=menu], [role=dialog]",
        ))
    ) {
      cancelGesture();
      return;
    }
    const clientHeight = host.clientHeight;
    const limit = Math.max(0, host.scrollHeight - clientHeight);
    const shortFile = shortContent(clientHeight);
    const quiet = fileEdgeIdleMs(navigationPrefs, shortFile);
    // Safari may report an offset outside the scroll range during bounce.
    const top = Math.max(0, Math.min(limit, host.scrollTop));
    // Empty space in a short file's viewport is also an input surface; the
    // toolbar is not. Keep receiving input on the fixed frame during a pull.
    if (
      event.target instanceof Node &&
      !host.contains(event.target) &&
      !(shortFile && host.parentElement?.contains(event.target)) &&
      wheel.current.cueSince === undefined &&
      !wheel.current.switched
    )
      return;
    const direction: FileScrollDirection = event.deltaY > 0 ? 1 : -1;
    const neighbor = rows[Math.max(0, index) + direction];
    const edge = limit <= 1 || (direction === 1 ? limit - top <= 1 : top <= 1);
    const pixels =
      event.deltaY *
      (event.deltaMode === 1
        ? navigationPrefs.linePx
        : event.deltaMode === 2
          ? clientHeight
          : 1);
    const now = performance.now();
    // Only dedicated browser-fixture builds define this flag. The ordinary
    // production build folds the branch away. The fixture's own synthetic
    // event carries a write-only observation slot, never an input clock or
    // callback; application gesture timing still uses this actual sample.
    if (import.meta.env.GE_FIXTURE_WHEEL_CLOCK === "1" && !event.isTrusted) {
      const slot = Symbol.for("ge.fixture.wheel-handler-clock");
      const descriptor = Object.getOwnPropertyDescriptor(event, slot);
      if (descriptor?.writable && descriptor.value === null)
        Reflect.defineProperty(event, slot, { value: now });
    }
    const carry = wheel.current.switched && now - wheel.current.at < quiet;
    if (Math.abs(pixels) < Math.max(0.001, navigationPrefs.noise)) {
      if (
        shortFile &&
        navigationPrefs.shortGuard &&
        now - wheel.current.at < quiet &&
        (wheel.current.startedAt !== undefined ||
          wheel.current.blocked ||
          wheel.current.switched)
      ) {
        wheel.current = { ...wheel.current, at: now };
        window.clearTimeout(quietTimer.current);
        quietTimer.current = window.setTimeout(releaseGesture, quiet);
      }
      return;
    }
    if (!carry) detachPin.current?.();
    // At the first/last file, outward wheel input cannot select a neighbor.
    if (edge && !neighbor && !carry) {
      event.preventDefault();
      // No adjacent file; cancel a pull but keep the sequence latched so
      // reversing a short file at the list boundary cannot switch instantly.
      if (wheel.current.cueSince !== undefined) finishDiagnostic(false);
      wheel.current = {
        ...emptyFileEdgeGesture,
        direction,
        at: now,
        blocked: true,
      };
      if (navigationPrefs.showCue) setCue(null);
      endPull();
      window.clearTimeout(quietTimer.current);
      quietTimer.current = window.setTimeout(releaseGesture, quiet);
      return;
    }
    const result = advanceFileEdgeGesture(
      wheel.current,
      {
        now,
        delta: pixels,
        atEdge: edge,
        discrete: event.deltaMode !== 0,
        short: shortFile,
      },
      navigationPrefs,
    );
    wheel.current = result.next;
    if (result.cue && !started.current) {
      started.current = true;
      recordDiagnostic("file_edge_push_started");
    }
    if (result.switchFile && !started.current) {
      started.current = true;
      recordDiagnostic("file_edge_push_started");
    }
    if (!result.cue && !result.switchFile) finishDiagnostic(false);
    if (edge || carry) event.preventDefault();
    if (result.cue && neighbor) {
      const view = sheet.current;
      if (view) {
        if (!view.hasAttribute("data-edge-pulling"))
          view.setAttribute("data-edge-pulling", "");
        const translation = `0 ${fileEdgePullOffset(direction, result.next.distance, navigationPrefs.distance)}px`;
        // Gesture state/marker is synchronous; only decorative translation is
        // scheduled for the next visual frame. This prevents each packet
        // from invalidating the diff subtree before other wheel listeners
        // have finished and preserves the latest offset across rapid input.
        pendingPull.current = { view, translation };
        if (pullFrame.current === null) {
          if (
            view.style.getPropertyValue("--review-edge-translation") ===
            translation
          ) {
            pendingPull.current = null;
          } else {
            pullFrame.current = requestAnimationFrame(() => {
              pullFrame.current = null;
              const latest = pendingPull.current;
              pendingPull.current = null;
              if (
                !latest ||
                sheet.current !== latest.view ||
                !latest.view.hasAttribute("data-edge-pulling")
              )
                return;
              if (
                latest.view.style.getPropertyValue(
                  "--review-edge-translation",
                ) !== latest.translation
              )
                latest.view.style.setProperty(
                  "--review-edge-translation",
                  latest.translation,
                );
            });
          }
        }
      }
      // Hidden cues must not schedule React updates for the entire diff on
      // the input path. The sheet's visible elastic pull is still updated.
      if (navigationPrefs.showCue) {
        const progress = Math.round(
          (result.next.distance / navigationPrefs.distance) * 100,
        );
        setCue((previous) =>
          previous?.neighbor === neighbor.path &&
          previous.path === path &&
          previous.armed === result.next.armed &&
          previous.progress === progress
            ? previous
            : {
                path,
                neighbor: neighbor.path,
                direction,
                armed: result.next.armed,
                progress,
              },
        );
      }
    } else {
      if (navigationPrefs.showCue) setCue(null);
      endPull();
    }
    window.clearTimeout(quietTimer.current);
    quietTimer.current = window.setTimeout(releaseGesture, quiet);
    if (result.switchFile && neighbor) switchNeighbor(direction);
  });

  useLayoutEffect(() => {
    const host = scrollRef.current;
    if (!host) return;
    endPull();
    setCue(null);
    const pending = landing.current;
    const explicitJump = lastJumpSequence.current !== jump?.sequence;
    const oldPath = lastPositionedPath.current;
    const changedFile = oldPath !== path;
    const { rows, navigationPrefs, jump: currentJump } = motionContext.current;
    const previousIndex = rows.findIndex((row) => row.path === oldPath);
    const nextIndex = rows.findIndex((row) => row.path === path);
    const direction: FileScrollDirection = previousIndex <= nextIndex ? 1 : -1;
    lastJumpSequence.current = jump?.sequence;
    lastPositionedPath.current = path;
    // Activity re-shows the same DOM and restarts layout effects; do not
    // discard the reviewer's offset unless a new path or jump was requested.
    if (!changedFile && !explicitJump) {
      cancelGesture();
      return;
    }
    if (explicitJump || !pending || pending.path !== path) {
      landing.current = null;
      cancelGesture();
      const desired = currentJump?.scrollTop ?? 0;
      const align = () => {
        host.scrollTop = Math.min(
          desired,
          Math.max(0, host.scrollHeight - host.clientHeight),
        );
      };
      align();
      const stopSlide =
        changedFile && !currentJump?.instant
          ? takeFileScrollTransition(host, path, direction, navigationPrefs)
          : undefined;
      if (desired <= 0) return stopSlide;
      const observer = window.ResizeObserver && new ResizeObserver(align);
      if (observer && content.current) observer.observe(content.current);
      const dispose = () => {
        observer?.disconnect();
        window.clearTimeout(until);
        detachPin.current = null;
      };
      const until = window.setTimeout(dispose, 1200);
      detachPin.current = dispose;
      return () => {
        dispose();
        stopSlide?.();
      };
    }
    landing.current = null;
    if (pending.direction > 0) {
      host.scrollTop = 0;
      return takeFileScrollTransition(
        host,
        path,
        pending.direction,
        navigationPrefs,
      );
    }
    // A lazy-rendered previous file can grow after selection. Pin its bottom
    // only while it lands, and release immediately on any user input.
    const align = () => {
      host.scrollTop = Math.max(0, host.scrollHeight - host.clientHeight);
    };
    align();
    const stopArrival = takeFileScrollTransition(
      host,
      path,
      pending.direction,
      navigationPrefs,
    );
    const observer = window.ResizeObserver && new ResizeObserver(align);
    if (observer && content.current) observer.observe(content.current);
    const dispose = () => {
      observer?.disconnect();
      window.clearTimeout(until);
      detachPin.current = null;
    };
    const until = window.setTimeout(dispose, 1200);
    detachPin.current = dispose;
    return () => {
      dispose();
      stopArrival?.();
    };
  }, [path, jump?.sequence, scrollRef, endPull, cancelGesture]);

  useEffect(() => {
    if (!hasFile) return;
    const host = frame.current;
    if (!host) return;
    const cancel = () => {
      detachPin.current?.();
      cancelGesture();
    };
    const onWheel = (event: WheelEvent) => handleWheel(event);
    host.addEventListener("wheel", onWheel, { passive: false });
    host.addEventListener("pointerdown", cancel);
    host.addEventListener("keydown", cancel);
    host.addEventListener("touchstart", cancel, { passive: true });
    host.addEventListener("pointerleave", cancel);
    window.addEventListener("blur", cancel);
    return () => {
      window.clearTimeout(quietTimer.current);
      endPull();
      finishDiagnostic(false);
      host.removeEventListener("wheel", onWheel);
      host.removeEventListener("pointerdown", cancel);
      host.removeEventListener("keydown", cancel);
      host.removeEventListener("touchstart", cancel);
      host.removeEventListener("pointerleave", cancel);
      window.removeEventListener("blur", cancel);
    };
  }, [cancelGesture, endPull, finishDiagnostic, hasFile]);

  useEffect(() => {
    if (!enabled) cancelGesture();
  }, [enabled, cancelGesture]);

  useEffect(() => {
    if (!navigationPrefs.showCue) setCue(null);
  }, [navigationPrefs.showCue]);

  if (!row) return null;
  const shownCue =
    enabled && navigationPrefs.showCue && cue?.path === path ? cue : null;
  const scrollToChange = (element: HTMLElement) => {
    const host = scrollRef.current;
    if (!enabled || !host || !content.current?.contains(element)) return false;
    detachPin.current?.();
    const line = element.getBoundingClientRect();
    const top =
      line.top -
      host.getBoundingClientRect().top +
      (line.height - host.clientHeight) / 2;
    host.scrollTo?.({ top: host.scrollTop + top, behavior: "instant" });
    return true;
  };
  return (
    <div ref={frame} className="review-paged-frame" data-review-paged-frame>
      <div ref={sheet} className="review-paged-sheet">
        <ReviewFileHeader
          row={row}
          current
          onClosePreview={onClosePreview}
          attachHeader={setTarget}
          actions={renderHeaderActions?.(row, scrollToChange, keyboard)}
        />
        <div className="review-paged-viewport">
          <div
            ref={scrollRef}
            role="region"
            aria-label={t("File changes")}
            tabIndex={0}
            className="review-continuous-flow review-paged-scroll ph-no-capture"
            data-follow-content="false"
            data-mr-review-scroller
            data-mr-review-flow
          >
            <section
              key={row.path}
              ref={content}
              data-review-flow-path={row.path}
              data-review-flow-body="true"
              data-flow-current="true"
              className="review-continuous-card review-paged-card"
              style={{ minBlockSize: `${navigationPrefs.shortFill}%` }}
            >
              <div ref={body} className="review-paged-content">
                <ReviewFileBody interactive={enabled} header={target}>
                  {renderFile(row)}
                </ReviewFileBody>
              </div>
            </section>
          </div>
          {shownCue && (
            <div
              className="review-file-edge-cue"
              data-direction={shownCue.direction}
              data-armed={shownCue.armed || undefined}
              role="status"
            >
              <span>
                {t(
                  shownCue.armed
                    ? "Release to switch"
                    : shownCue.direction === 1
                      ? "Next file"
                      : "Previous file",
                )}
              </span>
              <PathText
                path={
                  rows.find((row) => row.path === shownCue.neighbor)
                    ?.displayPath ?? shownCue.neighbor
                }
                className="min-w-0 truncate font-mono"
              />
              <span className="tabular-nums text-muted-foreground">
                {shownCue.progress}%
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
