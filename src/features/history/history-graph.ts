/** One row of an ancestry graph from exact Git parent hashes, not dates or
 *  neighboring list positions. Filtering or an unloaded parent leaves a
 *  discontinuity instead of falsely joining unrelated commits. */
export interface HistoryGraphRow {
  lane: number;
  incoming: number[];
  continuing: number[];
  parents: number[];
  hasUnknownParent: boolean;
}

export function historyGraph(
  commits: readonly { hash: string; parents?: readonly string[] }[],
): HistoryGraphRow[] {
  const positions = new Map(
    commits.map((commit, index) => [commit.hash, index]),
  );
  const lanes: (string | null)[] = [];
  const reserve = (hash: string, preferred?: number) => {
    const occupied = lanes.indexOf(hash);
    if (occupied >= 0) return occupied;
    const lane =
      preferred !== undefined && lanes[preferred] === null
        ? preferred
        : lanes.includes(null)
          ? lanes.indexOf(null)
          : lanes.length;
    lanes[lane] = hash;
    return lane;
  };
  return commits.map((commit, index) => {
    const incoming = lanes.flatMap((hash, lane) =>
      hash === null ? [] : [lane],
    );
    const lane = reserve(commit.hash);
    lanes[lane] = null;
    const continuing = incoming.filter((other) => other !== lane);
    const parents: number[] = [];
    let hasUnknownParent = commit.parents === undefined;
    for (const parent of new Set(commit.parents ?? [])) {
      const position = positions.get(parent);
      if (position === undefined || position <= index) {
        hasUnknownParent = true;
        continue;
      }
      parents.push(reserve(parent, parents.length === 0 ? lane : undefined));
    }
    return { lane, incoming, continuing, parents, hasUnknownParent };
  });
}
