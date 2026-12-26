import { useRef, useState } from "react";
import { recordDiagnostic } from "@/lib/diagnostics";
import {
  type WorkRepoPageRequest,
  workRepoPage,
} from "@/lib/git/api/work-paging";
import type { MyWorkItem } from "@/lib/git/types";

type State = {
  items: MyWorkItem[];
  cursor: string | null;
  loaded: boolean;
  pending: boolean;
  failed: boolean;
};
const EMPTY: State = {
  items: [],
  cursor: null,
  loaded: false,
  pending: false,
  failed: false,
};
type Book = { generation: number; groups: Record<string, State> };
export function useWorkRepoPages(scope: string) {
  const identity = useRef({ scope, generation: 0 });
  if (identity.current.scope !== scope)
    identity.current = { scope, generation: identity.current.generation + 1 };
  const { generation } = identity.current;
  const [book, setBook] = useState<Book>({ generation, groups: {} });
  const current = book.generation === generation ? book.groups : {};
  // Synchronous lock prevents a double click from starting two readers on the same cursor.
  const inFlight = useRef(new Set<string>());
  const update = (key: string, step: (state: State) => State) => {
    setBook((previous) => {
      if (identity.current.generation !== generation) return previous;
      const groups = previous.generation === generation ? previous.groups : {};
      return {
        generation,
        groups: { ...groups, [key]: step(groups[key] ?? EMPTY) },
      };
    });
  };
  async function load(
    key: string,
    request: Omit<WorkRepoPageRequest, "cursor">,
  ) {
    const id = JSON.stringify([generation, key]);
    const state = current[key] ?? EMPTY;
    if (
      inFlight.current.has(id) ||
      state.pending ||
      (state.loaded && state.cursor === null)
    )
      return;
    inFlight.current.add(id);
    recordDiagnostic("work_repo_load_requested");
    update(key, (prior) => ({ ...prior, pending: true, failed: false }));
    const known = new Set([
      ...request.knownUrls,
      ...state.items.map((item) => item.url),
    ]);
    const added: MyWorkItem[] = [];
    let cursor = state.cursor;
    let completed = false;
    try {
      // Native reads are independently bounded. Continue short nonterminal
      // pages inside this same action until 200 unique matching rows or
      // provider exhaustion; filter/opt-out generation changes stop the loop.
      do {
        const result = await workRepoPage({
          ...request,
          knownUrls: [...known],
          cursor,
          limit: 200 - added.length,
        });
        if (identity.current.generation !== generation) return;
        let progress = false;
        for (const item of result.items) {
          if (
            item.provider !== request.provider ||
            item.host.toLowerCase() !== request.host.toLowerCase() ||
            item.repoFullName.toLowerCase() !==
              request.repoFullName.toLowerCase() ||
            known.has(item.url)
          )
            continue;
          if (added.length >= 200)
            throw Error("Unexpected oversized work page");
          known.add(item.url);
          added.push(item);
          progress = true;
        }
        if (
          !progress &&
          result.nextCursor !== null &&
          result.nextCursor === cursor
        )
          throw Error("Work cursor did not advance");
        cursor = result.nextCursor;
        completed = true;
      } while (cursor !== null && added.length < 200);
      update(key, (prior) => ({
        items: [...prior.items, ...added],
        cursor,
        loaded: true,
        pending: false,
        failed: false,
      }));
      recordDiagnostic("work_repo_load_succeeded");
    } catch {
      if (identity.current.generation !== generation) return;
      update(key, (prior) => ({
        items: [...prior.items, ...added],
        cursor,
        loaded: prior.loaded || completed,
        pending: false,
        failed: true,
      }));
      recordDiagnostic("work_repo_load_failed");
    } finally {
      inFlight.current.delete(id);
    }
  }
  return {
    groups: current,
    load,
    items: Object.values(current).flatMap((state) => state.items),
  };
}
