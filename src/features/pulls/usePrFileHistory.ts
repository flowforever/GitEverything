import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";

export type PrFileVisit = Readonly<{
  path: string;
  kind: "change" | "source";
  allFiles: boolean;
  scrollTop?: number;
}>;

type HistoryState = {
  identity: string;
  selectedPath: string | null;
  visits: readonly PrFileVisit[];
  openedPaths: readonly string[];
  cursor: number;
};

export type PrFileHistory = {
  current: PrFileVisit | null;
  openedPaths: readonly string[];
  closeSource: (path: string) => void;
  previous: PrFileVisit | null;
  next: PrFileVisit | null;
  entries: readonly PrFileVisit[];
  cursor: number;
  rememberScroll: (path: string, top: number) => void;
  goTo: (index: number, expected: PrFileVisit) => PrFileVisit | null;
  visit: (next: PrFileVisit) => void;
  back: () => PrFileVisit | null;
  forward: () => PrFileVisit | null;
  clear: () => void;
};

function initialHistory(identity: string, path: string | null): HistoryState {
  return {
    identity,
    selectedPath: path,
    visits: path ? [{ path, kind: "change", allFiles: false }] : [],
    openedPaths: [],
    cursor: path ? 0 : -1,
  };
}

function visit(state: HistoryState, next: PrFileVisit): HistoryState {
  if (!next.path) return state;
  const current = state.visits[state.cursor];
  const location = {
    ...next,
    allFiles: next.allFiles || next.kind === "source",
  };
  if (location.kind === "source" && !state.openedPaths.includes(location.path))
    state = { ...state, openedPaths: [...state.openedPaths, location.path] };
  if (current?.path === location.path) {
    if (
      current.kind === location.kind &&
      current.allFiles === location.allFiles
    )
      return state;
    const visits = [...state.visits];
    visits[state.cursor] = location;
    return { ...state, visits };
  }
  const visits = [...state.visits.slice(0, state.cursor + 1), location];
  return { ...state, visits, cursor: visits.length - 1 };
}

function move(value: HistoryState, cursor: number): HistoryState {
  if (cursor < 0 || cursor >= value.visits.length) return value;
  const target = value.visits[cursor];
  return {
    ...value,
    cursor,
    openedPaths:
      target?.kind === "source" && !value.openedPaths.includes(target.path)
        ? [...value.openedPaths, target.path]
        : value.openedPaths,
  };
}

/** The parent owns history while Files unmounts. Entries follow selection intent,
 *  never the deferred renderer; a controlled changed-path update acknowledges it. */
export function usePrFileHistory(
  identity: string,
  selectedPath: string | null,
  enabled = true,
): PrFileHistory {
  const [stored, setStored] = useState(() =>
    initialHistory(identity, enabled ? selectedPath : null),
  );
  let state = stored;
  if (state.identity !== identity)
    state = initialHistory(identity, enabled ? selectedPath : null);
  else if (enabled && selectedPath && selectedPath !== state.selectedPath) {
    const acknowledged = { ...state, selectedPath };
    const current = state.visits[state.cursor];
    state =
      current?.kind === "change" && current.path === selectedPath
        ? acknowledged
        : visit(acknowledged, {
            path: selectedPath,
            kind: "change",
            allFiles: current?.allFiles ?? false,
          });
  }
  if (state !== stored) setStored(state);

  const live = useRef<{ state: HistoryState; enabled: boolean } | null>(null);
  useLayoutEffect(() => {
    live.current = { state, enabled };
  });
  useLayoutEffect(
    () => () => {
      live.current = null;
    },
    [],
  );

  const apply = useCallback(
    (change: (value: HistoryState) => HistoryState) => {
      const current = live.current;
      if (!current?.enabled || current.state.identity !== identity) return null;
      const next = change(current.state);
      if (next === current.state) return null;
      // Multiple activations before a paint continue from the latest cursor.
      live.current = { ...current, state: next };
      setStored(next);
      return next.visits[next.cursor] ?? null;
    },
    [identity],
  );
  const record = useCallback(
    (next: PrFileVisit) => {
      apply((value) => visit(value, next));
    },
    [apply],
  );
  const back = useCallback(
    () => apply((value) => move(value, value.cursor - 1)),
    [apply],
  );
  const forward = useCallback(
    () => apply((value) => move(value, value.cursor + 1)),
    [apply],
  );
  const goTo = useCallback(
    (index: number, expected: PrFileVisit) => {
      return apply((value) => {
        const actual = value.visits[index];
        if (
          !actual ||
          actual.path !== expected.path ||
          actual.kind !== expected.kind ||
          actual.allFiles !== expected.allFiles ||
          index === value.cursor
        )
          return value;
        return move(value, index);
      });
    },
    [apply],
  );
  const rememberScroll = useCallback(
    (path: string, top: number) => {
      if (!Number.isFinite(top) || top < 0) return;
      apply((value) => {
        const current = value.visits[value.cursor];
        if (
          !current ||
          current.path !== path ||
          (current.scrollTop ?? 0) === top
        )
          return value;
        const visits = [...value.visits];
        const { scrollTop: _old, ...rest } = current;
        visits[value.cursor] = top > 0 ? { ...rest, scrollTop: top } : rest;
        return { ...value, visits };
      });
    },
    [apply],
  );
  const closeSource = useCallback(
    (path: string) => {
      apply((value) => ({
        ...value,
        openedPaths: value.openedPaths.filter((entry) => entry !== path),
      }));
    },
    [apply],
  );
  const clear = useCallback(() => {
    apply((value) => ({ ...value, visits: [], cursor: -1 }));
  }, [apply]);
  return useMemo(
    () => ({
      current: state.visits[state.cursor] ?? null,
      openedPaths: state.openedPaths,
      closeSource,
      previous: state.visits[state.cursor - 1] ?? null,
      next: state.visits[state.cursor + 1] ?? null,
      entries: state.visits,
      cursor: state.cursor,
      goTo,
      rememberScroll,
      visit: record,
      back,
      forward,
      clear,
    }),
    [state, record, back, forward, clear, closeSource, goTo, rememberScroll],
  );
}
