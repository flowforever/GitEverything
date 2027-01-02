import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useId,
  useSyncExternalStore,
} from "react";
import {
  type DiffPresentation,
  defaultDiffPresentation,
} from "./diff-presentation-model";

const states = new Map<string, DiffPresentation>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
function read(key: string) {
  return states.get(key) ?? defaultDiffPresentation;
}
export function updateDiffPresentation(
  key: string,
  patch: Partial<DiffPresentation>,
) {
  const previous = read(key);
  const next = { ...previous, ...patch };
  if (
    next.side === previous.side &&
    next.blame === previous.blame &&
    next.gutterOnly === previous.gutterOnly
  )
    return;
  states.delete(key);
  states.set(key, next);
  while (states.size > 128) {
    const first = states.keys().next().value;
    if (first === undefined) break;
    states.delete(first);
  }
  for (const fn of listeners) fn();
}
const exactMrOwner = createContext<string | null>(null);
export function DiffPresentationOwner({
  identity,
  children,
}: {
  identity?: string;
  children: ReactNode;
}) {
  return createElement(
    exactMrOwner.Provider,
    { value: identity ?? null },
    children,
  );
}
export function useDiffPresentation(scope: string | null) {
  const instance = useId();
  const owner = useContext(exactMrOwner);
  const key =
    owner && scope?.startsWith('["mr",')
      ? JSON.stringify(["mr-document", owner, scope])
      : (scope ?? instance);
  const value = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => defaultDiffPresentation,
  );
  return {
    value,
    key,
    change: (patch: Partial<DiffPresentation>) =>
      updateDiffPresentation(key, patch),
  };
}
